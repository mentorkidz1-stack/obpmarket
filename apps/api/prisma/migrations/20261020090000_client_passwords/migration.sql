-- Connexion par mot de passe pour les clients et les agents (decision 0022) : date de verification du numero.
ALTER TABLE "User" ADD COLUMN "phoneVerifiedAt" TIMESTAMP(3);

-- Les comptes clients et agents existants se sont connectes par code : leur numero est deja considere comme verifie.
UPDATE "User" SET "phoneVerifiedAt" = "createdAt" WHERE "role" IN ('CLIENT', 'AGENT') AND "phoneVerifiedAt" IS NULL;