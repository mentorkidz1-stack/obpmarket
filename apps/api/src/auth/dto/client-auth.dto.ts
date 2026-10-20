import { IsString, Length, Matches } from 'class-validator';

const PHONE = /^\+?[0-9 .\-]{8,20}$/;
const PHONE_MESSAGE = 'Numéro de téléphone invalide.';

export class RegisterDto {
  @IsString() @Matches(PHONE, { message: PHONE_MESSAGE }) phone!: string;
  @IsString() @Length(2, 80, { message: 'Le nom doit contenir entre 2 et 80 caractères.' }) fullName!: string;
  /** Les règles détaillées (longueur, mots de passe trop courants) sont appliquées par le service. */
  @IsString() @Length(1, 200) password!: string;
}

export class LoginDto {
  @IsString() @Matches(PHONE, { message: PHONE_MESSAGE }) phone!: string;
  @IsString() @Length(1, 200) password!: string;
}

export class ResetPasswordDto {
  @IsString() @Matches(PHONE, { message: PHONE_MESSAGE }) phone!: string;
  @IsString() @Matches(/^[0-9]{6}$/, { message: 'Le code comporte 6 chiffres.' }) code!: string;
  @IsString() @Length(1, 200) newPassword!: string;
}

export class VerifyPhoneDto {
  @IsString() @Matches(/^[0-9]{6}$/, { message: 'Le code comporte 6 chiffres.' }) code!: string;
}
