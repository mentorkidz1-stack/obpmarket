import { describe, expect, it } from 'vitest';
import { CLIENT_MIN_LENGTH, STAFF_MIN_LENGTH, passwordProblem } from './password-policy.js';
import { canonicalPhone, phoneVariants } from './phone.js';

describe('passwordProblem', () => {
  it('refuse un mot de passe trop court', () => {
    expect(passwordProblem('abc123', CLIENT_MIN_LENGTH)).toMatch(/au moins 8/);
    expect(passwordProblem('Court-9', STAFF_MIN_LENGTH)).toMatch(/au moins 10/);
  });

  it('refuse les mots de passe trop courants, même assez longs', () => {
    for (const p of ['123456789', '12345678', 'password', 'azerty123', 'qwertyuiop', 'OBPMarket', '11111111', '9876543210', 'aaaaaaaa', 'abababab']) {
      expect(passwordProblem(p, 8), p).toMatch(/trop courant/);
    }
  });

  it('refuse un mot de passe qui est le numéro de téléphone', () => {
    expect(passwordProblem('90504686', 8, '+2290190504686')).toMatch(/numéro de téléphone/);
  });

  it('accepte un mot de passe correct', () => {
    expect(passwordProblem('Marche-2026-Bohicon', 8)).toBeNull();
    expect(passwordProblem('t0mate&igname', 8)).toBeNull();
  });

  it('refuse un mot de passe de plus de 72 octets', () => {
    expect(passwordProblem('a1'.repeat(40), 8)).toMatch(/trop long/);
  });
});

describe('numéros de téléphone', () => {
  it('met un numéro béninois à 8 chiffres sous la forme actuelle à 10 chiffres', () => {
    expect(canonicalPhone('+229 90 50 46 86')).toBe('+2290190504686');
    expect(canonicalPhone('+2290190504686')).toBe('+2290190504686');
    expect(canonicalPhone('229-01-90-50-46-86')).toBe('+2290190504686');
  });

  it('ne modifie pas un numéro d’un autre pays', () => {
    expect(canonicalPhone('+33 6 12 34 56 78')).toBe('+33612345678');
  });

  it('retrouve un compte sous ses deux écritures', () => {
    const v = phoneVariants('+22990504686');
    expect(v).toContain('+2290190504686');
    expect(v).toContain('+22990504686');
    const w = phoneVariants('+2290190504686');
    expect(w).toContain('+22990504686');
    expect(w).toContain('+2290190504686');
  });
});
