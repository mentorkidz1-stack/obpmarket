import { IsBoolean, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';

export class CreateProductDto {
  @IsString()
  name!: string;

  @IsString()
  categoryId!: string;

  /** Unité de référence — RG-02 (ex. "sac 100 kg", "bidon 20 L"). */
  @IsString()
  unitLabel!: string;

  @IsOptional()
  @IsBoolean()
  isPerishable?: boolean;

  @IsOptional()
  @IsBoolean()
  isStockable?: boolean;

  /** Taux de TVA du produit en % : 0 = exonéré ; absent = taux par défaut des réglages. */
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  vatRate?: number;

  /** Texte de présentation du produit, affiché sur sa fiche (1 000 caractères au plus). */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(1000, { message: 'La description ne peut pas dépasser 1 000 caractères.' })
  description?: string | null;
}
