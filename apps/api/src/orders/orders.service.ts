import { randomInt } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  DeliveryMode,
  DeliveryStatus,
  FulfillmentMode,
  OrderFillSource,
  OrderStatus,
  Prisma,
  ResaleListingStatus,
  StockMovementKind,
  VendorListingStatus,
  type PaymentMethod,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { SAFE_USER_SELECT } from '../common/safe-user.select.js';
import { ReferencePricesService } from '../reference-prices/reference-prices.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { StorageFeesService } from '../stock/storage-fees.service.js';
import { FedapayService, FEDAPAY_PAID_STATUSES } from '../fedapay/fedapay.service.js';
import type { CreateOrderDto } from './dto/create-order.dto.js';
import type { SubmitPaymentReferenceDto } from './dto/submit-payment-reference.dto.js';

function generateWithdrawalCode(): string {
  return String(randomInt(100000, 1000000));
}

/** Code à 6 chiffres encore inutilisé : deux bons de retrait en attente ne partagent jamais le même code. */
async function uniqueWithdrawalCode(tx: { orderItem: { findFirst: (args: { where: { withdrawalCode: string; withdrawnAt: null } }) => Promise<unknown> } }): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const code = generateWithdrawalCode();
    if (!(await tx.orderItem.findFirst({ where: { withdrawalCode: code, withdrawnAt: null } }))) return code;
  }
  throw new Error('Impossible de générer un bon de retrait unique.');
}

const WITH_PRODUCT = { items: { include: { product: { include: { category: true } } } } } as const;

/// REV-07 : commission d'OBP sur les reventes entre clients, à confirmer avec la
/// direction (cahier des charges §11, point 15) — 5 % par défaut en attendant.
const RESALE_COMMISSION_RATE = Number(process.env.RESALE_COMMISSION_RATE ?? 0.05);
/// VEN-12 : commission d'OBP sur les ventes des vendeurs partenaires, également à confirmer.
const VENDOR_COMMISSION_RATE = Number(process.env.VENDOR_COMMISSION_RATE ?? 0.08);
const WEB_BASE_URL = process.env.WEB_BASE_URL ?? 'http://localhost:3000';

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly referencePrices: ReferencePricesService,
    private readonly fedapay: FedapayService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly storageFees: StorageFeesService,
  ) {}

  /**
   * Verrouille le prix courant (CMD-03) et réserve le stock (CMD-07) dans une
   * transaction : soit toute la commande passe, soit rien n'est décrémenté.
   *
   * Le stock est réservé tout de suite (revente, vendeurs, puis stock OBP), mais le
   * vendeur n'est crédité qu'à la confirmation du paiement (OrdersService.confirmPayment) :
   * chaque ligne consommée est tracée dans un OrderFill, réglé ou libéré ensuite selon
   * l'issue du paiement — docs/decisions/0007-paiement-momo-manuel.md.
   */
  async create(clientId: string, dto: CreateOrderDto) {
    // Réglages lus avant la transaction : prix = moyenne des marchés + majoration, TVA par produit.
    const settings = await this.settings.get();
    return this.prisma.$transaction(async (tx) => {
      let totalAmount = 0;
      let vatTotal = 0;
      const itemsData: {
        productId: string;
        quantity: number;
        unitPrice: number;
        vatRate: number;
        fulfillment: FulfillmentMode;
        fills: {
          source: OrderFillSource;
          sourceId: string | null;
          sellerId: string | null;
          quantity: number;
          unitPrice: number;
        }[];
      }[] = [];

      for (const line of dto.items) {
        const product = await tx.product.findUnique({ where: { id: line.productId } });
        if (!product) throw new NotFoundException(`Produit ${line.productId} introuvable.`);

        const fulfillment = line.fulfillment ?? FulfillmentMode.RETRAIT;
        if (fulfillment === FulfillmentMode.DEPOT && (!product.isStockable || product.isPerishable)) {
          throw new BadRequestException(
            `${product.name} ne peut pas être laissé en dépôt : seuls les produits stockables non périssables le permettent (RG-06).`,
          );
        }

        const reference = await this.referencePrices.latestForProduct(product.id);
        if (!reference) {
          throw new BadRequestException(`${product.name} n'a pas encore de prix publié.`);
        }

        // REV-05 : priorité FIFO aux annonces de revente des autres clients avant le
        // stock propre d'OBP. RG-05 : vendues au prix de référence en vigueur, ici.
        const listings = await tx.resaleListing.findMany({
          where: { productId: product.id, status: ResaleListingStatus.EN_VENTE, sellerId: { not: clientId } },
          orderBy: { createdAt: 'asc' },
        });

        // Achat depuis la vitrine d'un vendeur : son annonce est servie en premier (au même prix de référence).
        let preferred: { listingId: string; sellerUserId: string; qty: number; remainingAfter: number } | null = null;
        if (line.vendorListingId) {
          const chosen = await tx.vendorListing.findFirst({
            where: {
              id: line.vendorListingId,
              productId: product.id,
              status: VendorListingStatus.EN_VENTE,
              receivedQuantity: { gt: 0 },
              vendor: { status: 'ACTIF', userId: { not: clientId } },
            },
            include: { vendor: { select: { userId: true } } },
          });
          if (chosen) {
            const qty = Math.min(line.quantity, chosen.receivedQuantity);
            preferred = { listingId: chosen.id, sellerUserId: chosen.vendor.userId, qty, remainingAfter: chosen.receivedQuantity - qty };
          }
        }

        let remaining = line.quantity - (preferred?.qty ?? 0);
        const fills: { listingId: string; sellerId: string; qty: number; listingQty: number }[] = [];
        for (const listing of listings) {
          if (remaining <= 0) break;
          const qty = Math.min(remaining, listing.quantity);
          fills.push({ listingId: listing.id, sellerId: listing.sellerId, qty, listingQty: listing.quantity });
          remaining -= qty;
        }

        // VEN-11 : ensuite les annonces vendeurs déjà reçues au magasin, FIFO également.
        const vendorListings =
          remaining > 0
            ? await tx.vendorListing.findMany({
                // Les annonces d'un vendeur suspendu ne se vendent plus.
                where: {
                  productId: product.id,
                  status: VendorListingStatus.EN_VENTE,
                  receivedQuantity: { gt: 0 },
                  vendor: { status: 'ACTIF' },
                  ...(preferred ? { id: { not: preferred.listingId } } : {}),
                },
                include: { vendor: { select: { userId: true } } },
                orderBy: { createdAt: 'asc' },
              })
            : [];

        const vendorFills: { listingId: string; sellerUserId: string; qty: number; remainingAfter: number }[] = preferred ? [preferred] : [];
        for (const listing of vendorListings) {
          if (remaining <= 0) break;
          const qty = Math.min(remaining, listing.receivedQuantity);
          vendorFills.push({ listingId: listing.id, sellerUserId: listing.vendor.userId, qty, remainingAfter: listing.receivedQuantity - qty });
          remaining -= qty;
        }

        if (remaining > product.stockQuantity) {
          const totalAvailable =
            listings.reduce((s, l) => s + l.quantity, 0) +
            vendorListings.reduce((s, l) => s + l.receivedQuantity, 0) +
            product.stockQuantity;
          throw new BadRequestException(
            `Stock insuffisant pour ${product.name} : ${totalAvailable} disponible(s) (revente et annonces vendeurs comprises), ${line.quantity} demandé(s).`,
          );
        }

        const lineFills: {
          source: OrderFillSource;
          sourceId: string | null;
          sellerId: string | null;
          quantity: number;
          unitPrice: number;
        }[] = [];

        // Réservation immédiate : le stock ne peut pas être vendu deux fois pendant la
        // vérification du paiement. Le crédit vendeur, lui, attend la confirmation.
        for (const fill of fills) {
          const newQty = fill.listingQty - fill.qty;
          await tx.resaleListing.update({
            where: { id: fill.listingId },
            data: { quantity: newQty, status: newQty === 0 ? ResaleListingStatus.VENDU : ResaleListingStatus.EN_VENTE },
          });
          await tx.stockHolding.update({
            where: { ownerId_productId: { ownerId: fill.sellerId, productId: product.id } },
            data: { quantity: { decrement: fill.qty } },
          });
          lineFills.push({
            source: OrderFillSource.REVENTE,
            sourceId: fill.listingId,
            sellerId: fill.sellerId,
            quantity: fill.qty,
            unitPrice: reference.value,
          });
        }

        for (const fill of vendorFills) {
          await tx.vendorListing.update({
            where: { id: fill.listingId },
            data: {
              receivedQuantity: fill.remainingAfter,
              status: fill.remainingAfter === 0 ? VendorListingStatus.EPUISEE : VendorListingStatus.EN_VENTE,
            },
          });
          lineFills.push({
            source: OrderFillSource.VENDEUR,
            sourceId: fill.listingId,
            sellerId: fill.sellerUserId,
            quantity: fill.qty,
            unitPrice: reference.value,
          });
        }

        if (remaining > 0) {
          await tx.product.update({
            where: { id: product.id },
            data: { stockQuantity: { decrement: remaining } },
          });
          lineFills.push({
            source: OrderFillSource.STOCK_OBP,
            sourceId: null,
            sellerId: null,
            quantity: remaining,
            unitPrice: reference.value,
          });
        }

        // Le client paie le prix affiché (hors taxe) ; les fills gardent le prix moyen des marchés, base du crédit vendeur.
        const sellPrice = this.settings.sellingPrice(reference.value, settings);
        const vatRate = this.settings.vatRateFor(product.vatRate, settings);
        totalAmount += sellPrice * line.quantity;
        vatTotal += (sellPrice * line.quantity * vatRate) / 100;
        itemsData.push({
          productId: product.id,
          quantity: line.quantity,
          unitPrice: sellPrice,
          vatRate,
          fulfillment,
          fills: lineFills,
        });
      }

      const delivery = await this.resolveDelivery(tx, clientId, dto, itemsData.some((i) => i.fulfillment === FulfillmentMode.RETRAIT));

      return tx.order.create({
        data: {
          clientId,
          // Total à payer = produits HT + TVA + livraison (les frais de livraison sont affichés toutes taxes comprises).
          totalAmount: totalAmount + Math.round(vatTotal) + delivery.fee,
          vatAmount: Math.round(vatTotal),
          deliveryMode: delivery.mode,
          deliveryFee: delivery.fee,
          deliveryZoneName: delivery.zoneName,
          deliveryAddress: delivery.address,
          deliveryPhone: delivery.phone,
          deliveryNote: delivery.note,
          depotId: delivery.depotId,
          items: {
            create: itemsData.map((item) => ({
              productId: item.productId,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              vatRate: item.vatRate,
              fulfillment: item.fulfillment,
              fills: { create: item.fills },
            })),
          },
        },
        include: WITH_PRODUCT,
      });
    });
  }

  /**
   * Valide le mode de remise choisi : retrait au dépôt (éventuellement un dépôt précis) ou livraison à domicile
   * dans une zone active, dont les frais sont figés ici. La livraison ne concerne que les produits « retrait ».
   */
  private async resolveDelivery(tx: Prisma.TransactionClient, clientId: string, dto: CreateOrderDto, hasPickupItems: boolean) {
    const mode = dto.deliveryMode ?? DeliveryMode.RETRAIT;

    if (mode === DeliveryMode.RETRAIT) {
      if (dto.depotId) {
        const depot = await tx.depot.findUnique({ where: { id: dto.depotId } });
        if (!depot || !depot.active) throw new BadRequestException("Ce dépôt n'est pas disponible pour le retrait.");
      }
      return { mode, fee: 0, zoneName: null, address: null, phone: null, note: null, depotId: dto.depotId ?? null };
    }

    if (!hasPickupItems) {
      throw new BadRequestException('La livraison ne concerne que les produits à retirer : les produits laissés en dépôt restent chez OBP.');
    }
    if (!dto.deliveryZoneId) throw new BadRequestException('Choisissez votre zone de livraison.');
    if (!dto.deliveryAddress?.trim()) throw new BadRequestException("Indiquez l'adresse de livraison.");

    const zone = await tx.deliveryZone.findUnique({ where: { id: dto.deliveryZoneId } });
    if (!zone || !zone.active) throw new BadRequestException("Cette zone de livraison n'est plus disponible.");
    const client = await tx.user.findUniqueOrThrow({ where: { id: clientId }, select: { phone: true } });

    return {
      mode,
      fee: zone.fee,
      zoneName: zone.name,
      address: dto.deliveryAddress.trim(),
      phone: dto.deliveryPhone?.trim() || client.phone,
      note: dto.deliveryNote?.trim() || null,
      depotId: zone.depotId ?? dto.depotId ?? null,
    };
  }

  /**
   * Le client indique l'opérateur et la référence reçue par SMS après avoir envoyé
   * lui-même l'argent au numéro marchand affiché — aucune API n'est appelée ici, c'est
   * une simple déclaration en attente de vérification humaine (docs/decisions/0007).
   */
  async submitPaymentReference(clientId: string, orderId: string, dto: SubmitPaymentReferenceDto) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Commande introuvable.');
    if (order.clientId !== clientId) throw new ForbiddenException('Cette commande ne vous appartient pas.');
    if (order.status !== OrderStatus.EN_ATTENTE_PAIEMENT) {
      throw new BadRequestException('Cette commande a déjà une référence de paiement ou a été traitée.');
    }

    return this.prisma.order.update({
      where: { id: orderId },
      data: {
        status: OrderStatus.EN_VERIFICATION,
        paymentProvider: 'MANUEL',
        paymentMethod: dto.paymentMethod as PaymentMethod,
        paymentReference: dto.paymentReference,
        paymentSubmittedAt: new Date(),
      },
      include: WITH_PRODUCT,
    });
  }

  /**
   * Crée une transaction FedaPay (docs/decisions/0024-fedapay.md) et renvoie l'adresse de la page de paiement
   * hébergée. La commande reste EN_ATTENTE_PAIEMENT jusqu'à la confirmation (webhook ou vérification au retour).
   */
  async createOnlinePayment(clientId: string, orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Commande introuvable.');
    if (order.clientId !== clientId) throw new ForbiddenException('Cette commande ne vous appartient pas.');
    if (order.status !== OrderStatus.EN_ATTENTE_PAIEMENT) {
      throw new BadRequestException('Cette commande a déjà été traitée.');
    }
    if (!this.fedapay.configured) {
      throw new BadRequestException('Le paiement en ligne est momentanément indisponible. Utilisez le paiement Mobile Money manuel.');
    }

    let payment: { transactionId: number; url: string };
    try {
      payment = await this.fedapay.createPayment({
        amount: order.totalAmount,
        orderId: order.id,
        description: `Commande OBP Market #${order.id.slice(0, 8)}`,
        callbackUrl: `${WEB_BASE_URL}/commandes/${order.id}?paiement=succes`,
      });
    } catch (err) {
      this.logger.error(`Paiement FedaPay impossible pour ${order.id} : ${(err as Error).message}`);
      throw new BadRequestException('Le paiement en ligne est momentanément indisponible. Réessayez dans un instant ou utilisez le paiement Mobile Money manuel.');
    }

    await this.prisma.order.update({
      where: { id: orderId },
      data: { paymentProvider: 'FEDAPAY', fedapayTransactionId: payment.transactionId },
    });

    return { url: payment.url };
  }

  /**
   * Filet de sécurité si le webhook n'est pas (encore) arrivé : relit la transaction chez FedaPay.
   * Appelé par la page de la commande au retour du client.
   */
  async reconcileOnlinePayment(clientId: string, orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Commande introuvable.');
    if (order.clientId !== clientId) throw new ForbiddenException('Cette commande ne vous appartient pas.');

    if (order.paymentProvider === 'FEDAPAY' && order.fedapayTransactionId && order.status === OrderStatus.EN_ATTENTE_PAIEMENT) {
      await this.syncFedapayTransaction(order.fedapayTransactionId).catch((err: Error) =>
        this.logger.warn(`Vérification FedaPay ${order.fedapayTransactionId} : ${err.message}`),
      );
    }

    return this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: WITH_PRODUCT });
  }

  /**
   * Relit une transaction chez FedaPay (seule source qui fait foi) et confirme la commande liée si elle est payée
   * et que le montant est le bon. Idempotent : FedaPay renvoie un même webhook jusqu'à 9 fois.
   * Un refus ou une annulation ne ferme pas la commande : chez FedaPay ces statuts ne sont pas définitifs et
   * le client peut réessayer.
   */
  async syncFedapayTransaction(transactionId: number) {
    const tx = await this.fedapay.getTransaction(transactionId);
    const orderId = typeof tx.custom_metadata?.order_id === 'string' ? tx.custom_metadata.order_id : null;
    if (!orderId) return;

    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order || order.status !== OrderStatus.EN_ATTENTE_PAIEMENT) return;
    if (!FEDAPAY_PAID_STATUSES.has(tx.status)) return;

    if (Math.round(tx.amount) < Math.round(order.totalAmount)) {
      this.logger.error(`FedaPay ${tx.id} : ${tx.amount} F payés pour une commande de ${order.totalAmount} F (${order.id}). Non confirmée.`);
      await this.audit.log(null, 'Paiement FedaPay incomplet', `Commande ${order.id.slice(0, 8)}`, `${tx.amount} F reçus sur ${Math.round(order.totalAmount)} F (transaction ${tx.id})`);
      return;
    }

    if (order.paymentProvider !== 'FEDAPAY' || order.fedapayTransactionId !== tx.id) {
      await this.prisma.order.update({ where: { id: order.id }, data: { paymentProvider: 'FEDAPAY', fedapayTransactionId: tx.id } });
    }
    try {
      await this.confirmPayment(null, order.id);
    } catch (err) {
      // Déjà confirmée entre-temps (webhook et retour du client simultanés) : rien à faire.
      if (!(err instanceof ConflictException)) throw err;
    }
  }

  /** File d'attente du back-office — paiements déclarés par les clients à vérifier manuellement. */
  findPendingPayments() {
    return this.prisma.order.findMany({
      where: { status: OrderStatus.EN_VERIFICATION },
      include: { ...WITH_PRODUCT, client: { select: SAFE_USER_SELECT } },
      orderBy: { paymentSubmittedAt: 'asc' },
    });
  }

  /**
   * Le paiement est confirmé — soit automatiquement via FedaPay (actorId nul),
   * soit par un gestionnaire qui a retrouvé le dépôt manuel sur son compte Mobile Money.
   * C'est ici, et seulement ici, que les vendeurs (revente/vendeurs partenaires) sont
   * crédités et que le bon de retrait / dépôt est généré — jamais avant, pour ne pas
   * payer un vendeur sur une commande jamais réglée par le client.
   */
  async confirmPayment(actorId: string | null, orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: { include: { fills: true, product: true } } },
    });
    if (!order) throw new NotFoundException('Commande introuvable.');
    if (order.status !== OrderStatus.EN_VERIFICATION && order.status !== OrderStatus.EN_ATTENTE_PAIEMENT) {
      throw new BadRequestException("Cette commande n'est pas en attente de paiement.");
    }

    // Vendeurs à prévenir une fois la transaction réussie.
    const sellerNotices: { sellerId: string; text: string }[] = [];

    const delivered = order.deliveryMode === DeliveryMode.LIVRAISON;

    // Frais de stockage à retenir sur chaque revente : les unités vendues sont prises dans les lots les plus anciens.
    const storageFeeByFill = new Map<string, number>();
    const allocated = new Map<string, number>();
    for (const item of order.items) {
      for (const fill of item.fills) {
        if (fill.settledAt || fill.source !== OrderFillSource.REVENTE || !fill.sellerId) continue;
        const key = `${fill.sellerId}|${item.productId}`;
        const skip = allocated.get(key) ?? 0;
        storageFeeByFill.set(fill.id, await this.storageFees.feeForSale(fill.sellerId, item.productId, fill.quantity, skip));
        allocated.set(key, skip + fill.quantity);
      }
    }

    await this.prisma.$transaction(async (tx) => {
      // Réservation atomique de la commande : si deux confirmations arrivent en même temps (webhook répété, retour du
      // client, clic d'un gestionnaire), une seule passe ici — sinon les vendeurs seraient crédités deux fois.
      const claimed = await tx.order.updateMany({
        where: { id: orderId, status: { in: [OrderStatus.EN_VERIFICATION, OrderStatus.EN_ATTENTE_PAIEMENT] } },
        data: {
          status: OrderStatus.PAYEE,
          paidAt: new Date(),
          confirmedById: actorId,
          ...(delivered ? { deliveryStatus: DeliveryStatus.A_PREPARER } : {}),
        },
      });
      if (claimed.count === 0) throw new ConflictException('Cette commande a déjà été traitée.');

      // En livraison, un seul code couvre toute la commande : le client le donne au livreur à la remise.
      const sharedCode = delivered ? await uniqueWithdrawalCode(tx) : null;

      for (const item of order.items) {
        for (const fill of item.fills) {
          if (fill.settledAt) continue;

          if (fill.sellerId && (fill.source === OrderFillSource.REVENTE || fill.source === OrderFillSource.VENDEUR)) {
            const rate = fill.source === OrderFillSource.REVENTE ? RESALE_COMMISSION_RATE : VENDOR_COMMISSION_RATE;
            const net = Math.max(0, fill.unitPrice * fill.quantity * (1 - rate) - (storageFeeByFill.get(fill.id) ?? 0));
            sellerNotices.push({
              sellerId: fill.sellerId,
              text: `${fill.quantity} ${item.product.unitLabel} de ${item.product.name} vendu(s) : ${Math.round(net).toLocaleString('fr-FR')} F crédités sur votre portefeuille.`,
            });
          }

          if (fill.source === OrderFillSource.REVENTE && fill.sellerId) {
            const gross = fill.unitPrice * fill.quantity;
            const commission = gross * RESALE_COMMISSION_RATE;
            const storageFee = storageFeeByFill.get(fill.id) ?? 0;
            await tx.walletTransaction.create({
              data: {
                ownerId: fill.sellerId,
                amount: Math.max(0, gross - commission - storageFee),
                reason:
                  `Vente · ${item.product.name} · ${fill.quantity} ${item.product.unitLabel} (commission ${(RESALE_COMMISSION_RATE * 100).toFixed(0)} %` +
                  (storageFee > 0 ? `, frais de stockage ${storageFee.toLocaleString('fr-FR')} F` : '') +
                  ')',
              },
            });
            await tx.stockMovement.create({
              data: {
                ownerId: fill.sellerId,
                productId: item.productId,
                kind: StockMovementKind.REVENTE,
                quantity: fill.quantity,
                unitValue: fill.unitPrice,
              },
            });
          } else if (fill.source === OrderFillSource.VENDEUR && fill.sellerId) {
            const gross = fill.unitPrice * fill.quantity;
            const commission = gross * VENDOR_COMMISSION_RATE;
            await tx.walletTransaction.create({
              data: {
                ownerId: fill.sellerId,
                amount: gross - commission,
                reason: `Vente vendeur · ${item.product.name} · ${fill.quantity} ${item.product.unitLabel} (commission ${(VENDOR_COMMISSION_RATE * 100).toFixed(0)} %)`,
              },
            });
          }

          await tx.orderFill.update({ where: { id: fill.id }, data: { settledAt: new Date() } });
        }

        if (item.fulfillment === FulfillmentMode.DEPOT) {
          // Dépôt : le produit reste chez OBP, à ce client (DEP-01 à DEP-03).
          const existing = await tx.stockHolding.findUnique({
            where: { ownerId_productId: { ownerId: order.clientId, productId: item.productId } },
          });
          const newQuantity = (existing?.quantity ?? 0) + item.quantity;
          const newAvgCost = existing
            ? (existing.avgUnitCost * existing.quantity + item.unitPrice * item.quantity) / newQuantity
            : item.unitPrice;

          await tx.stockHolding.upsert({
            where: { ownerId_productId: { ownerId: order.clientId, productId: item.productId } },
            create: { ownerId: order.clientId, productId: item.productId, quantity: item.quantity, avgUnitCost: item.unitPrice },
            update: { quantity: newQuantity, avgUnitCost: newAvgCost },
          });

          await tx.stockMovement.create({
            data: {
              ownerId: order.clientId,
              productId: item.productId,
              kind: StockMovementKind.DEPOT,
              quantity: item.quantity,
              unitValue: item.unitPrice,
            },
          });
        } else {
          await tx.orderItem.update({
            where: { id: item.id },
            data: { withdrawalCode: sharedCode ?? (await uniqueWithdrawalCode(tx)) },
          });
        }
      }
    });

    await this.audit.log(await this.actorFor(actorId), 'Paiement confirmé', `Commande ${orderId.slice(0, 8)}`, `${Math.round(order.totalAmount).toLocaleString('fr-FR')} F${actorId ? '' : ' (automatique, passerelle)'}`);
    await this.notifications.notify(order.clientId, {
      title: 'Paiement confirmé',
      body: delivered
        ? 'Votre commande est payée. OBP prépare la livraison à votre adresse : gardez votre code de livraison pour le livreur.'
        : 'Votre commande est payée. Retrouvez vos bons de retrait ou vos produits en dépôt.',
      href: `/commandes/${orderId}`,
    });
    for (const n of sellerNotices) {
      await this.notifications.notify(n.sellerId, { title: 'Vous avez fait une vente', body: n.text, href: '/portefeuille' });
    }

    return this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: WITH_PRODUCT });
  }

  /**
   * Le gestionnaire n'a pas retrouvé le dépôt (référence invalide, montant erroné…) :
   * la commande est annulée et tout le stock réservé est immédiatement remis en vente.
   */
  async rejectPayment(actorId: string | null, orderId: string, reason?: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: { include: { fills: true } } },
    });
    if (!order) throw new NotFoundException('Commande introuvable.');
    if (order.status !== OrderStatus.EN_VERIFICATION && order.status !== OrderStatus.EN_ATTENTE_PAIEMENT) {
      throw new BadRequestException('Cette commande a déjà été réglée ou annulée.');
    }

    await this.prisma.$transaction(async (tx) => {
      // Même réservation atomique que confirmPayment : un refus et une confirmation simultanés ne passent pas tous les deux.
      const claimed = await tx.order.updateMany({
        where: { id: orderId, status: { in: [OrderStatus.EN_VERIFICATION, OrderStatus.EN_ATTENTE_PAIEMENT] } },
        data: { status: OrderStatus.ANNULEE, confirmedById: actorId, rejectionReason: reason ?? null },
      });
      if (claimed.count === 0) throw new ConflictException('Cette commande a déjà été réglée ou annulée.');

      for (const item of order.items) {
        for (const fill of item.fills) {
          if (fill.releasedAt || fill.settledAt) continue;

          if (fill.source === OrderFillSource.REVENTE && fill.sourceId && fill.sellerId) {
            await tx.resaleListing.update({
              where: { id: fill.sourceId },
              data: { quantity: { increment: fill.quantity }, status: ResaleListingStatus.EN_VENTE },
            });
            await tx.stockHolding.update({
              where: { ownerId_productId: { ownerId: fill.sellerId, productId: item.productId } },
              data: { quantity: { increment: fill.quantity } },
            });
          } else if (fill.source === OrderFillSource.VENDEUR && fill.sourceId) {
            await tx.vendorListing.update({
              where: { id: fill.sourceId },
              data: { receivedQuantity: { increment: fill.quantity }, status: VendorListingStatus.EN_VENTE },
            });
          } else if (fill.source === OrderFillSource.STOCK_OBP) {
            await tx.product.update({
              where: { id: item.productId },
              data: { stockQuantity: { increment: fill.quantity } },
            });
          }

          await tx.orderFill.update({ where: { id: fill.id }, data: { releasedAt: new Date() } });
        }
      }
    });

    await this.audit.log(await this.actorFor(actorId), 'Paiement rejeté', `Commande ${orderId.slice(0, 8)}`, reason ?? undefined);
    await this.notifications.notify(order.clientId, {
      title: 'Paiement non retrouvé',
      body: reason ? `Votre commande a été annulée : ${reason}` : "Votre commande a été annulée car le paiement n'a pas pu être vérifié. Contactez-nous si vous avez payé.",
      href: `/commandes/${orderId}`,
    });

    return this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: WITH_PRODUCT });
  }

  /** Auteur d'une action pour le journal : le gestionnaire connecté, ou « Système » pour la confirmation automatique. */
  private async actorFor(actorId: string | null) {
    if (!actorId) return null;
    const user = await this.prisma.user.findUnique({ where: { id: actorId }, select: { fullName: true } });
    return { userId: actorId, userName: user?.fullName ?? 'Inconnu' };
  }

  // ---- Back-office : suivi des commandes et retrait au magasin ----

  /** Liste des commandes pour le personnel, filtrable par statut et par recherche (n° de commande, nom ou téléphone du client). */
  async findAllForAdmin(params: { status?: OrderStatus; q?: string; take?: number; skip?: number }) {
    const q = params.q?.trim();
    return this.prisma.order.findMany({
      where: {
        status: params.status,
        ...(q
          ? { OR: [{ id: { contains: q, mode: 'insensitive' } }, { client: { phone: { contains: q } } }, { client: { fullName: { contains: q, mode: 'insensitive' } } }] }
          : {}),
      },
      include: { client: { select: SAFE_USER_SELECT }, items: { include: { product: { select: { id: true, name: true, unitLabel: true } } } } },
      orderBy: { createdAt: 'desc' },
      take: Math.min(params.take ?? 100, 300),
      skip: params.skip ?? 0,
    });
  }

  async findOneForAdmin(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        client: { select: SAFE_USER_SELECT },
        confirmedBy: { select: SAFE_USER_SELECT },
        items: { include: { product: { include: { category: true } }, fills: true } },
      },
    });
    if (!order) throw new NotFoundException('Commande introuvable.');
    return order;
  }

  private async withdrawableItems(code: string) {
    return this.prisma.orderItem.findMany({
      where: { withdrawalCode: code.trim(), withdrawnAt: null, order: { status: OrderStatus.PAYEE, deliveryMode: DeliveryMode.RETRAIT } },
      include: { product: { select: { name: true, unitLabel: true } }, order: { select: { id: true, paidAt: true, client: { select: SAFE_USER_SELECT } } } },
    });
  }

  /** Vérifie un bon de retrait présenté au magasin, sans le consommer. */
  async previewWithdrawal(code: string) {
    const items = await this.withdrawableItems(code);
    if (items.length === 0) {
      const delivery = await this.prisma.orderItem.findFirst({ where: { withdrawalCode: code.trim(), withdrawnAt: null, order: { deliveryMode: DeliveryMode.LIVRAISON } } });
      if (delivery) throw new BadRequestException("Ce code est celui d'une livraison à domicile : confirmez-la depuis la page « Livraisons ».");
      throw new NotFoundException('Bon de retrait invalide, déjà utilisé, ou commande non payée.');
    }
    return Promise.all(
      items.map(async (i) => ({
        itemId: i.id,
        orderId: i.order.id,
        client: i.order.client,
        product: i.product.name,
        unitLabel: i.product.unitLabel,
        quantity: i.quantity,
        // Frais de stockage à encaisser avant la remise si la conservation gratuite est dépassée.
        storage: i.order.paidAt ? await this.storageFees.forPickup(i.order.paidAt, i.unitPrice, i.quantity) : null,
      })),
    );
  }

  /** Remet la marchandise au client : le bon est consommé, et la commande passe « Retirée » quand tout est remis. */
  async withdraw(code: string, actor: { userId?: string | null; userName?: string | null }) {
    const items = await this.withdrawableItems(code);
    if (items.length === 0) throw new NotFoundException('Bon de retrait invalide, déjà utilisé, ou commande non payée.');
    if (items.length > 1) throw new BadRequestException('Ce code correspond à plusieurs bons : ouvrez la commande concernée pour les remettre un par un.');

    const item = items[0];
    const orderId = item.order.id;

    await this.prisma.$transaction(async (tx) => {
      await tx.orderItem.update({ where: { id: item.id }, data: { withdrawnAt: new Date() } });
      const remaining = await tx.orderItem.count({ where: { orderId, withdrawalCode: { not: null }, withdrawnAt: null } });
      if (remaining === 0) await tx.order.update({ where: { id: orderId }, data: { status: OrderStatus.RETIREE } });
    });

    await this.audit.log(actor, 'Retrait au magasin', `Commande ${orderId.slice(0, 8)}`, `${item.quantity} × ${item.product.name} remis à ${item.order.client.fullName}`);
    await this.notifications.notify(item.order.client.id, {
      title: 'Retrait effectué',
      body: `${item.quantity} ${item.product.unitLabel} de ${item.product.name} remis au magasin. Merci de votre confiance.`,
      href: `/commandes/${orderId}`,
    });
    return { orderId, product: item.product.name, quantity: item.quantity, client: item.order.client.fullName };
  }

  // ---- Back-office : livraisons à domicile ----

  /** Commandes à livrer (`done` faux) ou déjà livrées (`done` vrai), les plus anciennement payées d'abord. */
  findDeliveries(done: boolean) {
    return this.prisma.order.findMany({
      where: done
        ? { deliveryMode: DeliveryMode.LIVRAISON, deliveryStatus: DeliveryStatus.LIVREE }
        : { deliveryMode: DeliveryMode.LIVRAISON, status: OrderStatus.PAYEE },
      include: {
        client: { select: SAFE_USER_SELECT },
        depot: { select: { id: true, name: true, city: true } },
        items: { include: { product: { select: { id: true, name: true, unitLabel: true } } } },
      },
      orderBy: done ? { deliveredAt: 'desc' } : { paidAt: 'asc' },
      take: 200,
    });
  }

  private async findDeliveryOrder(id: string) {
    const order = await this.prisma.order.findUnique({ where: { id }, include: { items: true } });
    if (!order || order.deliveryMode !== DeliveryMode.LIVRAISON) throw new NotFoundException('Livraison introuvable.');
    if (order.status !== OrderStatus.PAYEE) throw new BadRequestException("Cette commande n'est pas à livrer (non payée, annulée ou déjà livrée).");
    return order;
  }

  /** Fait avancer la livraison : à préparer → préparée → en route (jamais en arrière). */
  async setDeliveryStatus(id: string, next: DeliveryStatus, actor: { userId?: string | null; userName?: string | null }) {
    const order = await this.findDeliveryOrder(id);
    const allowed: Record<string, DeliveryStatus[]> = {
      [DeliveryStatus.A_PREPARER]: [DeliveryStatus.PREPAREE, DeliveryStatus.EN_ROUTE],
      [DeliveryStatus.PREPAREE]: [DeliveryStatus.EN_ROUTE],
    };
    if (!order.deliveryStatus || !allowed[order.deliveryStatus]?.includes(next)) {
      throw new BadRequestException('Cette étape ne peut pas être enregistrée à partir du statut actuel de la livraison.');
    }

    const claimed = await this.prisma.order.updateMany({ where: { id, deliveryStatus: order.deliveryStatus }, data: { deliveryStatus: next } });
    if (claimed.count === 0) throw new BadRequestException('La livraison vient d\'être mise à jour par quelqu\'un d\'autre : rechargez la page.');

    const label = next === DeliveryStatus.PREPAREE ? 'préparée' : 'en route';
    await this.audit.log(actor, 'Livraison mise à jour', `Commande ${id.slice(0, 8)}`, label);
    await this.notifications.notify(order.clientId, {
      title: next === DeliveryStatus.PREPAREE ? 'Commande préparée' : 'Votre commande est en route',
      body:
        next === DeliveryStatus.PREPAREE
          ? 'Votre commande est prête et va partir en livraison.'
          : 'Le livreur est en route. Gardez votre code de livraison : donnez-le à la réception.',
      href: `/commandes/${id}`,
    });
    return this.prisma.order.findUniqueOrThrow({ where: { id }, include: { items: { include: { product: { select: { id: true, name: true, unitLabel: true } } } } } });
  }

  /**
   * Remise au client. Le code à 6 chiffres reçu par le client prouve la livraison ; seul un administrateur peut
   * confirmer sans code (cas exceptionnel, consigné au journal).
   */
  async confirmDelivery(id: string, code: string | undefined, isAdmin: boolean, actor: { userId?: string | null; userName?: string | null }) {
    const order = await this.findDeliveryOrder(id);
    if (order.deliveryStatus !== DeliveryStatus.EN_ROUTE) {
      throw new BadRequestException("Marquez d'abord la commande « en route » avant de confirmer la remise.");
    }
    const expected = order.items.find((i) => i.withdrawalCode)?.withdrawalCode ?? null;
    const given = code?.trim();
    if (given ? given !== expected : !isAdmin) {
      throw new BadRequestException(given ? 'Code de livraison incorrect.' : 'Demandez au client son code de livraison à 6 chiffres.');
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.orderItem.updateMany({ where: { orderId: id, withdrawalCode: { not: null }, withdrawnAt: null }, data: { withdrawnAt: now } });
      await tx.order.update({ where: { id }, data: { status: OrderStatus.RETIREE, deliveryStatus: DeliveryStatus.LIVREE, deliveredAt: now } });
    });

    await this.audit.log(actor, 'Livraison confirmée', `Commande ${id.slice(0, 8)}`, given ? 'code client vérifié' : 'sans code (administrateur)');
    await this.notifications.notify(order.clientId, {
      title: 'Commande livrée',
      body: 'Votre commande a été livrée. Merci de votre confiance !',
      href: `/commandes/${id}`,
    });
    return { orderId: id, deliveredAt: now };
  }

  /**
   * Ajoute aux produits payés « à retirer » mais pas encore retirés la fin de la conservation gratuite et les frais
   * de stockage dus à ce jour, pour que le client sache jusqu'à quand venir les chercher.
   */
  private async withStorage<T extends { status: OrderStatus; paidAt: Date | null; deliveryMode: DeliveryMode; items: Array<{ withdrawalCode: string | null; withdrawnAt: Date | null; unitPrice: number; quantity: number }> }>(order: T): Promise<T> {
    if (order.status !== OrderStatus.PAYEE || !order.paidAt || order.deliveryMode !== DeliveryMode.RETRAIT) return order;
    const paidAt = order.paidAt;
    const items = await Promise.all(
      order.items.map(async (i) => (i.withdrawalCode && !i.withdrawnAt ? { ...i, storage: await this.storageFees.forPickup(paidAt, i.unitPrice, i.quantity) } : i)),
    );
    return { ...order, items };
  }

  async findMine(clientId: string) {
    const orders = await this.prisma.order.findMany({
      where: { clientId },
      include: WITH_PRODUCT,
      orderBy: { createdAt: 'desc' },
    });
    return Promise.all(orders.map((o) => this.withStorage(o)));
  }

  async findOneForClient(clientId: string, id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: WITH_PRODUCT,
    });
    if (!order) throw new NotFoundException('Commande introuvable.');
    if (order.clientId !== clientId) throw new ForbiddenException('Cette commande ne vous appartient pas.');
    return this.withStorage(order);
  }
}
