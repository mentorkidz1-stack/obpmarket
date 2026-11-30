import { Module } from '@nestjs/common';
import { OrdersService } from './orders.service.js';
import { OrdersController } from './orders.controller.js';
import { FedapayWebhookController } from './fedapay-webhook.controller.js';
import { ReferencePricesModule } from '../reference-prices/reference-prices.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { FedapayModule } from '../fedapay/fedapay.module.js';
import { StockModule } from '../stock/stock.module.js';

@Module({
  imports: [ReferencePricesModule, AuthModule, FedapayModule, StockModule],
  controllers: [OrdersController, FedapayWebhookController],
  providers: [OrdersService],
})
export class OrdersModule {}
