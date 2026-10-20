/**
 * Règles des mots de passe. Un mot de passe trop courant (« 123456789 », « password »…) est refusé même s'il est assez
 * long : c'est ce que les attaquants essaient en premier sur une page de connexion publique.
 */
export const CLIENT_MIN_LENGTH = 8;
export const STAFF_MIN_LENGTH = 10;
/** bcrypt ne lit que les 72 premiers octets : au-delà, deux mots de passe différents seraient confondus. */
export const MAX_BYTES = 72;

const COMMON = new Set([
  '123456', '1234567', '12345678', '123456789', '1234567890', '0123456789', '987654321', '9876543210', '0987654321',
  '111111', '11111111', '000000', '00000000', '123123', '123123123', '654321', '112233', '121212', '1q2w3e4r',
  'password', 'password1', 'password123', 'passw0rd', 'motdepasse', 'motdepasse1', 'mot2passe', 'azerty', 'azerty123',
  'azertyuiop', 'qwerty', 'qwerty123', 'qwertyuiop', 'abcdef', 'abcd1234', 'abc12345', 'abc123456', 'admin', 'admin123',
  'administrator', 'welcome', 'bonjour', 'bonjour123', 'iloveyou', 'monmotdepasse', 'obpmarket', 'obpmarket1',
  'obpmarket123', 'obpmarket2026', 'benin', 'cotonou', 'benin123', 'cotonou123',
]);

function isSequence(text: string): boolean {
  if (!/^\d+$/.test(text) || text.length < 4) return false;
  let up = true;
  let down = true;
  for (let i = 1; i < text.length; i++) {
    const d = Number(text[i]) - Number(text[i - 1]);
    if (d !== 1 && !(text[i - 1] === '9' && text[i] === '0')) up = false;
    if (d !== -1 && !(text[i - 1] === '0' && text[i] === '9')) down = false;
  }
  return up || down;
}

/** Renvoie le motif du refus (en français, prêt à afficher), ou null si le mot de passe convient. */
export function passwordProblem(password: string, minLength: number, phone?: string): string | null {
  if (password.length < minLength) return `Le mot de passe doit contenir au moins ${minLength} caractères.`;
  if (Buffer.byteLength(password, 'utf8') > MAX_BYTES) return 'Le mot de passe est trop long (72 caractères au plus).';
  const lower = password.toLowerCase();
  const digits = password.replace(/\D/g, '');
  if (COMMON.has(lower) || isSequence(password) || new Set(lower).size <= 2) {
    return 'Ce mot de passe est trop courant. Choisissez-en un moins facile à deviner (mélangez lettres et chiffres).';
  }
  if (phone && digits.length >= 8 && phone.replace(/\D/g, '').endsWith(digits.slice(-8)) && /^\d+$/.test(password)) {
    return 'Le mot de passe ne doit pas être votre numéro de téléphone.';
  }
  return null;
}
