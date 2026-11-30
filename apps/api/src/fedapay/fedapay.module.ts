import { Module } from '@nestjs/common';
import { FedapayService } from './fedapay.service.js';

@Module({
  providers: [FedapayService],
  exports: [FedapayService],
})
export class FedapayModule {}
