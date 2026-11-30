import { Injectable, Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Client HTTP pour FedaPay (docs/decisions/0024-fedapay.md), sans SDK.
 * Le client paie sur la page hébergée par FedaPay : aucune donnée Mobile Money ou carte ne passe par notre serveur.
 */

/** « live » en production réelle ; tout le reste = bac à sable. */
const LIVE = process.env.FEDAPAY_ENV === 'live';
const API_BASE = (process.env.FEDAPAY_API_BASE ?? (LIVE ? 'https://api.fedapay.com' : 'https://sandbox-api.fedapay.com')).replace(/\/$/, '');
const SECRET_KEY = process.env.FEDAPAY_SECRET_KEY ?? '';
/** Clé de signature des webhooks (wh_…), propre à chaque adresse de webhook déclarée chez FedaPay. */
const WEBHOOK_SECRET = process.env.FEDAPAY_WEBHOOK_SECRET ?? '';
/** Anti-rejeu : même tolérance que le SDK officiel (5 minutes). */
const SIGNATURE_TOLERANCE_SECONDS = 300;

/** Statuts FedaPay qui signifient « argent reçu ». declined/canceled ne sont pas définitifs : le client peut réessayer. */
export const FEDAPAY_PAID_STATUSES = new Set(['approved', 'transferred']);

export interface FedapayTransaction {
  id: number;
  reference?: string;
  amount: number;
  status: string;
  custom_metadata?: Record<string, unknown> | null;
}

/** Selon les versions, FedaPay renvoie l'objet seul ou enveloppé (« v1/transaction ») : on accepte les deux. */
function unwrapTransaction(body: unknown): FedapayTransaction {
  const b = body as Record<string, unknown>;
  const t = (b?.['v1/transaction'] ?? b?.transaction ?? b) as FedapayTransaction;
  if (!t || typeof t.id !== 'number' && typeof t.id !== 'string') throw new Error('Réponse FedaPay inattendue.');
  return { ...t, id: Number(t.id) };
}

/** Lit l'en-tête « t=1700000000,s=abcdef… ». */
export function parseSignatureHeader(header: string | undefined): { t?: string; s?: string } {
  const out: { t?: string; s?: string } = {};
  for (const part of (header ?? '').split(',')) {
    const [k, v] = part.split('=', 2).map((x) => x?.trim());
    if (k === 't') out.t = v;
    if (k === 's' && !out.s) out.s = v;
  }
  return out;
}

export function verifyFedapaySignature(rawBody: Buffer, header: string | undefined, secret: string, nowSeconds = Date.now() / 1000): boolean {
  // Sans secret configuré, n'importe qui pourrait signer : on refuse tout.
  if (!secret) return false;
  const { t, s } = parseSignatureHeader(header);
  if (!t || !s || !/^\d+$/.test(t)) return false;
  if (Math.abs(nowSeconds - Number(t)) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody.toString('utf8')}`).digest('hex');
  if (expected.length !== s.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(s));
}

/**
 * Cherche l'identifiant de transaction dans un webhook, quelle que soit sa forme exacte
 * (entity.id, object_id, data.id…). Le contenu du webhook ne sert QUE à savoir quoi relire :
 * le statut et le montant font foi uniquement relus chez FedaPay.
 */
export function transactionIdFromEvent(event: unknown): number | null {
  const e = event as Record<string, any>;
  const name = String(e?.name ?? e?.type ?? '');
  if (name && !name.startsWith('transaction.')) return null;
  const candidates = [e?.entity?.id, e?.object_id, e?.data?.id, e?.data?.object?.id, e?.transaction?.id];
  for (const c of candidates) {
    const n = Number(c);
    if (Number.isInteger(n) && n > 0) return n;
  }
  return null;
}

@Injectable()
export class FedapayService {
  private readonly logger = new Logger(FedapayService.name);

  get configured() {
    return Boolean(SECRET_KEY);
  }

  private async call(path: string, init?: RequestInit): Promise<unknown> {
    if (!SECRET_KEY) throw new Error('FedaPay n’est pas configuré (FEDAPAY_SECRET_KEY).');
    const res = await fetch(`${API_BASE}/v1${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${SECRET_KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    if (!res.ok) {
      this.logger.error(`FedaPay ${init?.method ?? 'GET'} ${path} → ${res.status} : ${text.slice(0, 500)}`);
      throw new Error(`FedaPay a refusé la demande (${res.status}).`);
    }
    return text ? JSON.parse(text) : {};
  }

  /** Crée la transaction puis renvoie l'adresse de la page de paiement FedaPay. */
  async createPayment(params: { amount: number; orderId: string; description: string; callbackUrl: string }) {
    const tx = unwrapTransaction(
      await this.call('/transactions', {
        method: 'POST',
        body: JSON.stringify({
          description: params.description,
          amount: Math.round(params.amount),
          currency: { iso: 'XOF' },
          callback_url: params.callbackUrl,
          custom_metadata: { order_id: params.orderId },
        }),
      }),
    );
    const token = (await this.call(`/transactions/${tx.id}/token`, { method: 'POST' })) as { token?: string; url?: string };
    if (!token.url) throw new Error('FedaPay n’a pas renvoyé de lien de paiement.');
    return { transactionId: tx.id, url: token.url };
  }

  async getTransaction(id: number): Promise<FedapayTransaction> {
    return unwrapTransaction(await this.call(`/transactions/${id}`));
  }

  verifyWebhook(rawBody: Buffer, header: string | undefined) {
    return verifyFedapaySignature(rawBody, header, WEBHOOK_SECRET);
  }
}
