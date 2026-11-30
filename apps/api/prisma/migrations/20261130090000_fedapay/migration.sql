-- Passerelle de paiement FedaPay (docs/decisions/0024-fedapay.md)
ALTER TYPE "PaymentProvider" ADD VALUE 'FEDAPAY';

ALTER TABLE "Order" ADD COLUMN "fedapayTransactionId" INTEGER;
CREATE UNIQUE INDEX "Order_fedapayTransactionId_key" ON "Order"("fedapayTransactionId");
