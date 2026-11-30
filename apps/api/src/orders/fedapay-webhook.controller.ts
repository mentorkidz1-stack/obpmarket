import { BadRequestException, Controller, HttpCode, Post, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { FedapayService, transactionIdFromEvent } from '../fedapay/fedapay.service.js';
import { OrdersService } from './orders.service.js';

/**
 * Reçoit les webhooks signés FedaPay (docs/decisions/0024-fedapay.md). Route publique par nature :
 * l'authenticité vient de la signature HMAC (en-tête X-FEDAPAY-SIGNATURE), et le statut de la transaction
 * est de toute façon relu chez FedaPay avant toute action.
 */
@Controller('webhooks/fedapay')
export class FedapayWebhookController {
  constructor(
    private readonly fedapay: FedapayService,
    private readonly orders: OrdersService,
  ) {}

  @Post()
  @HttpCode(200)
  async handle(@Req() req: RawBodyRequest<Request>) {
    const rawBody = req.rawBody;
    const header = req.get('x-fedapay-signature');
    if (!rawBody || !this.fedapay.verifyWebhook(rawBody, header)) {
      throw new BadRequestException('Signature invalide.');
    }
    const transactionId = transactionIdFromEvent(JSON.parse(rawBody.toString('utf8')));
    if (transactionId) await this.orders.syncFedapayTransaction(transactionId);
    return { received: true };
  }
}
