-- Description libre d'un produit (decision 0023) : ajout d'une colonne, sans toucher aux donnees existantes.
ALTER TABLE "Product" ADD COLUMN "description" TEXT;
