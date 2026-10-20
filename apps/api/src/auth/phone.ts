/**
 * Numéros de téléphone. Depuis fin 2024, un numéro béninois s'écrit sur 10 chiffres (préfixe « 01 ») ; beaucoup de gens
 * écrivent encore l'ancien format à 8 chiffres. Les comptes créés avant ce changement sont enregistrés comme ils ont été
 * saisis : on sait donc retrouver un compte sous ses deux écritures, et on enregistre les nouveaux sous la forme actuelle.
 */

/** Forme enregistrée pour un nouveau compte : « +22901XXXXXXXX » pour le Bénin, « +chiffres » ailleurs. */
export function canonicalPhone(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (/^229[2-9]\d{7}$/.test(digits)) return `+22901${digits.slice(3)}`;
  return `+${digits}`;
}

/** Toutes les écritures sous lesquelles un compte de ce numéro peut exister. */
export function phoneVariants(input: string): string[] {
  const digits = input.replace(/\D/g, '');
  const variants = new Set<string>([canonicalPhone(input), `+${digits}`, input.trim()]);
  if (/^22901[2-9]\d{7}$/.test(digits)) variants.add(`+229${digits.slice(5)}`);
  if (/^229[2-9]\d{7}$/.test(digits)) variants.add(`+22901${digits.slice(3)}`);
  return [...variants].filter((v) => v.length > 1);
}
