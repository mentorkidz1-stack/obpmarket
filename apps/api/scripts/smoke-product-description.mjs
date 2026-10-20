// Test de la description d'un produit (décision 0023), contre une API locale. Crée un administrateur et un produit de test
// jetables, puis supprime tout.
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const API = process.env.API_URL ?? 'http://localhost:3001';
const prisma = new PrismaClient();
const J = { 'Content-Type': 'application/json' };
const call = async (method, path, token, body) => {
  const r = await fetch(`${API}${path}`, { method, headers: token ? { ...J, Authorization: `Bearer ${token}` } : J, body: body ? JSON.stringify(body) : undefined });
  return [r.status, await r.json().catch(() => null)];
};
let failures = 0;
const ok = (label, got, want) => {
  if (got !== want) failures++;
  console.log(`${got === want ? 'OK ' : 'KO '} ${label} → ${got}${got === want ? '' : ` (attendu ${want})`}`);
};

const EMAIL = 'smoke-description@obpmarket.test';
const PASSWORD = randomBytes(12).toString('base64url');
let adminId = null;
let productId = null;
try {
  adminId = (
    await prisma.user.upsert({
      where: { email: EMAIL },
      create: { email: EMAIL, phone: '+22901009902', fullName: 'Test jetable', role: 'ADMIN', passwordHash: await bcrypt.hash(PASSWORD, 10) },
      update: { role: 'ADMIN', disabled: false, passwordHash: await bcrypt.hash(PASSWORD, 10) },
    })
  ).id;
  const admin = (await call('POST', '/auth/staff-login', null, { email: EMAIL, password: PASSWORD }))[1]?.accessToken;
  if (!admin) throw new Error('Connexion du compte de test impossible.');
  const category = (await call('GET', '/categories'))[1]?.[0] ?? (await prisma.category.findFirst());
  if (!category) throw new Error('aucune catégorie');

  console.log('--- Création');
  const TEXT = '  Soja en grains, trié et séché.\nIdéal pour la farine.  ';
  let r = await call('POST', '/products', admin, { name: 'Produit test description', categoryId: category.id, unitLabel: 'kg', description: TEXT });
  ok('création avec une description', r[0], 201);
  productId = r[1]?.id;
  ok('description enregistrée sans espaces autour, retour à la ligne conservé', r[1]?.description, TEXT.trim());
  ok('visible publiquement sur la fiche', (await call('GET', `/products/${productId}`))[1]?.description, TEXT.trim());
  ok('visible dans la liste publique', (await call('GET', '/products'))[1]?.find((p) => p.id === productId)?.description, TEXT.trim());

  console.log('--- Limites');
  ok('1 001 caractères refusés', (await call('PATCH', `/products/${productId}`, admin, { description: 'a'.repeat(1001) }))[0], 400);
  ok('1 000 caractères acceptés', (await call('PATCH', `/products/${productId}`, admin, { description: 'a'.repeat(1000) }))[0], 200);

  console.log('--- Modification');
  r = await call('PATCH', `/products/${productId}`, admin, { description: 'Nouvelle description.' });
  ok('modification', r[1]?.description, 'Nouvelle description.');
  r = await call('PATCH', `/products/${productId}`, admin, { name: 'Produit test description 2' });
  ok('une modification sans description la conserve', r[1]?.description, 'Nouvelle description.');
  r = await call('PATCH', `/products/${productId}`, admin, { description: '   ' });
  ok('une description vide l’efface', r[1]?.description, null);
  r = await call('PATCH', `/products/${productId}`, admin, { description: 'Encore une.' });
  r = await call('PATCH', `/products/${productId}`, admin, { description: null });
  ok('null l’efface aussi', r[1]?.description, null);

  console.log('--- Droits');
  ok('modification sans connexion refusée', (await call('PATCH', `/products/${productId}`, null, { description: 'x' }))[0], 401);
} finally {
  if (productId) await prisma.product.delete({ where: { id: productId } }).catch((e) => console.log('Produit de test conservé :', e.code));
  if (adminId) await prisma.user.delete({ where: { id: adminId } }).catch((e) => console.log('Administrateur de test conservé :', e.code));
  await prisma.$disconnect();
}
console.log(failures === 0 ? '\nTous les contrôles passent.' : `\n${failures} contrôle(s) en échec.`);
process.exit(failures === 0 ? 0 : 1);
