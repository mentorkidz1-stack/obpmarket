// Test de bout en bout de la connexion par numéro + mot de passe (décision 0022), contre une API locale.
// Crée un administrateur de test jetable et deux comptes clients de test, puis supprime tout (aucun mot de passe réel requis).
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const API = process.env.API_URL ?? 'http://localhost:3001';
const PHONE = '+22990007771';
const PHONE_OLD_FORMAT = '+22990007772'; // écrit à l'ancienne (8 chiffres) puis retrouvé sous sa forme à 10 chiffres
const PASSWORD = 'Marche-Test-2026';
const J = { 'Content-Type': 'application/json' };
const prisma = new PrismaClient();
const call = async (method, path, token, body, headers = {}) => {
  const r = await fetch(`${API}${path}`, { method, headers: { ...J, ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return [r.status, await r.json().catch(() => null)];
};
let failures = 0;
const ok = (label, got, want) => {
  if (got !== want) failures++;
  console.log(`${got === want ? 'OK ' : 'KO '} ${label} → ${got}${got === want ? '' : ` (attendu ${want})`}`);
};
const ids = [];
const ADMIN_EMAIL = 'smoke-client-auth@obpmarket.test';
const ADMIN_PASSWORD = randomBytes(12).toString('base64url');
let adminId = null;

try {
  const adminUser = await prisma.user.upsert({
    where: { email: ADMIN_EMAIL },
    create: { email: ADMIN_EMAIL, phone: '+22901009901', fullName: 'Test jetable', role: 'ADMIN', passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 10) },
    update: { role: 'ADMIN', disabled: false, passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 10) },
  });
  adminId = adminUser.id;
  const admin = (await call('POST', '/auth/staff-login', null, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }))[1]?.accessToken;
  if (!admin) throw new Error('Connexion du compte de test impossible.');

  console.log('--- Options');
  const opts = (await call('GET', '/auth/options'))[1];
  ok('connexion par mot de passe proposée', opts?.passwordLogin, true);

  console.log('--- Inscription');
  ok('mot de passe trop court refusé', (await call('POST', '/auth/register', null, { phone: PHONE, fullName: 'Test Mot de passe', password: 'Ab1' }))[0], 400);
  ok('mot de passe trop courant refusé', (await call('POST', '/auth/register', null, { phone: PHONE, fullName: 'Test Mot de passe', password: '123456789' }))[0], 400);
  ok('numéro invalide refusé', (await call('POST', '/auth/register', null, { phone: 'abc', fullName: 'Test', password: PASSWORD }))[0], 400);
  let r = await call('POST', '/auth/register', null, { phone: PHONE, fullName: 'Test Mot de passe', password: PASSWORD });
  ok('création du compte', r[0], 201);
  const token = r[1]?.accessToken;
  const userId = r[1]?.user?.id;
  ids.push(userId);
  ok('le hash n’est jamais renvoyé', 'passwordHash' in (r[1]?.user ?? {}), false);
  ok('numéro non vérifié à la création', r[1]?.user?.phoneVerifiedAt ?? null, null);
  ok('même numéro refusé', (await call('POST', '/auth/register', null, { phone: PHONE, fullName: 'Autre', password: PASSWORD }))[0], 409);
  ok('jeton valable', (await call('GET', '/auth/me', token))[1]?.id, userId);

  console.log('--- Connexion');
  r = await call('POST', '/auth/login', null, { phone: PHONE, password: PASSWORD });
  ok('connexion correcte', r[0], 201);
  ok('connexion avec des espaces dans le numéro', (await call('POST', '/auth/login', null, { phone: '+229 90 00 77 71', password: PASSWORD }))[0], 201);
  const wrong = await call('POST', '/auth/login', null, { phone: PHONE, password: 'mauvais-mot-de-passe' });
  const unknown = await call('POST', '/auth/login', null, { phone: '+22990009990', password: 'mauvais-mot-de-passe' });
  ok('mauvais mot de passe', wrong[0], 401);
  ok('numéro inconnu : même réponse', unknown[0], 401);
  ok('message identique (pas de fuite sur l’existence du compte)', wrong[1]?.message === unknown[1]?.message, true);
  ok('un compte du personnel ne passe pas par ici', (await call('POST', '/auth/login', null, { phone: '+22901000010', password: PASSWORD }))[0], 401);

  console.log('--- Ancien format de numéro');
  r = await call('POST', '/auth/register', null, { phone: PHONE_OLD_FORMAT, fullName: 'Test Ancien Format', password: PASSWORD });
  ok('inscription avec un numéro à 8 chiffres', r[0], 201);
  ids.push(r[1]?.user?.id);
  ok('enregistré sous la forme à 10 chiffres', r[1]?.user?.phone, '+22901' + PHONE_OLD_FORMAT.slice(4));
  ok('connexion avec l’écriture à 8 chiffres', (await call('POST', '/auth/login', null, { phone: PHONE_OLD_FORMAT, password: PASSWORD }))[0], 201);
  ok('connexion avec l’écriture à 10 chiffres', (await call('POST', '/auth/login', null, { phone: '+22901' + PHONE_OLD_FORMAT.slice(4), password: PASSWORD }))[0], 201);
  ok('pas de doublon sous l’autre écriture', (await call('POST', '/auth/register', null, { phone: '+22901' + PHONE_OLD_FORMAT.slice(4), fullName: 'Doublon', password: PASSWORD }))[0], 409);

  console.log('--- Changer son mot de passe');
  ok('ancien mot de passe faux', (await call('POST', '/auth/change-password', token, { currentPassword: 'faux-faux-faux', newPassword: 'Nouveau-2026-Mdp' }))[0], 401);
  ok('nouveau mot de passe trop courant', (await call('POST', '/auth/change-password', token, { currentPassword: PASSWORD, newPassword: 'password123' }))[0], 400);
  ok('changement correct', (await call('POST', '/auth/change-password', token, { currentPassword: PASSWORD, newPassword: 'Nouveau-2026-Mdp' }))[0], 201);
  ok('ancien mot de passe refusé après le changement', (await call('POST', '/auth/login', null, { phone: PHONE, password: PASSWORD }))[0], 401);
  ok('nouveau mot de passe accepté', (await call('POST', '/auth/login', null, { phone: PHONE, password: 'Nouveau-2026-Mdp' }))[0], 201);

  console.log('--- Retrait : numéro à vérifier');
  await prisma.walletTransaction.create({ data: { ownerId: userId, amount: 5000, reason: 'Crédit de test' } });
  ok('retrait refusé tant que le numéro n’est pas vérifié', (await call('POST', '/wallet/withdraw', token, { amount: 2000, method: 'MTN_MOMO', phone: PHONE }))[0], 403);

  console.log('--- Administration');
  const staffToken = admin;
  ok('un client ne peut pas réinitialiser un mot de passe', (await call('POST', `/admin/customers/${userId}/reset-password`, token))[0], 403);
  ok('un client ne peut pas vérifier un numéro', (await call('POST', `/admin/customers/${userId}/verify-phone`, token))[0], 403);
  const list = (await call('GET', '/admin/customers?q=90007771', staffToken))[1] ?? [];
  const row = list.find((c) => c.id === userId);
  ok('la liste des clients indique le mot de passe et la vérification', row?.hasPassword === true && row?.phoneVerifiedAt === null, true);
  ok('le hash n’apparaît pas dans la liste', row && 'passwordHash' in row, false);
  ok('vérification du numéro par l’administrateur', (await call('POST', `/admin/customers/${userId}/verify-phone`, staffToken))[0], 201);
  ok('retrait accepté une fois le numéro vérifié', (await call('POST', '/wallet/withdraw', token, { amount: 2000, method: 'MTN_MOMO', phone: PHONE }))[0], 201);
  r = await call('POST', `/admin/customers/${userId}/reset-password`, staffToken);
  ok('mot de passe provisoire généré', r[0] === 201 && typeof r[1]?.temporaryPassword === 'string' && r[1].temporaryPassword.length >= 8, true);
  ok('connexion avec le mot de passe provisoire', (await call('POST', '/auth/login', null, { phone: PHONE, password: r[1]?.temporaryPassword }))[0], 201);
  ok('l’ancien mot de passe ne marche plus', (await call('POST', '/auth/login', null, { phone: PHONE, password: 'Nouveau-2026-Mdp' }))[0], 401);

  console.log('--- Compte désactivé');
  await prisma.user.update({ where: { id: userId }, data: { disabled: true } });
  ok('un compte désactivé ne se connecte plus', (await call('POST', '/auth/login', null, { phone: PHONE, password: r[1]?.temporaryPassword }))[0], 401);

  console.log('--- Limite des essais');
  let blocked = 0;
  for (let i = 0; i < 8; i++) if ((await call('POST', '/auth/login', null, { phone: '+22990007773', password: `faux-mot-de-passe-${i}` }))[0] === 429) blocked++;
  ok('blocage après des essais répétés', blocked > 0, true);
} finally {
  for (const id of ids.filter(Boolean)) {
    await prisma.payoutRequest.deleteMany({ where: { ownerId: id } });
    await prisma.walletTransaction.deleteMany({ where: { ownerId: id } });
    await prisma.notification.deleteMany({ where: { userId: id } });
    await prisma.user.delete({ where: { id } }).catch((e) => console.log('Compte de test conservé :', e.code));
  }
  if (adminId) await prisma.user.delete({ where: { id: adminId } }).catch((e) => console.log('Administrateur de test conservé :', e.code));
  await prisma.$disconnect();
}
console.log(failures === 0 ? '\nTous les contrôles passent.' : `\n${failures} contrôle(s) en échec.`);
process.exit(failures === 0 ? 0 : 1);
