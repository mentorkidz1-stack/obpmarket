/**
 * Sauvegarde de secours : exporte toutes les tables de la base (DATABASE_URL de apps/api/.env) dans un dossier daté,
 * un fichier JSON par table, sans aucun outil à installer. Lecture seule : rien n'est modifié en base.
 *
 *   node scripts/backup-json.mjs            écrit dans backups/AAAA-MM-JJ_HHMM/
 *   node scripts/backup-json.mjs --keep 14  garde les 14 sauvegardes les plus récentes (défaut 14)
 *
 * Ce n'est PAS une sauvegarde de production : elle ne remplace pas pg_dump ni les sauvegardes automatiques de
 * l'hébergeur. Elle protège contre une perte accidentelle pendant la phase de test. Les fichiers contiennent des données
 * personnelles : le dossier backups/ est ignoré par git et ne doit jamais être publié.
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Prisma, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const keepIdx = process.argv.indexOf('--keep');
const keep = keepIdx > -1 ? Math.max(1, Number(process.argv[keepIdx + 1]) || 14) : 14;

const root = resolve(process.cwd(), 'backups');
const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '');
const dir = join(root, stamp);
mkdirSync(dir, { recursive: true });

/** Les montants (Decimal) et les dates sont convertis en texte, les BigInt aussi : le JSON reste fidèle et relisible. */
const replacer = (_k, v) => (typeof v === 'bigint' ? v.toString() : v);

async function withRetry(fn, label) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt === 5) throw e;
      console.log(`  ${label} : essai ${attempt} échoué (${e.code ?? e.message}), nouvelle tentative…`);
      await new Promise((r) => setTimeout(r, 4000));
    }
  }
}

const models = Prisma.dmmf.datamodel.models.map((m) => m.name);
const summary = {};
let failed = 0;
for (const name of models) {
  const accessor = name.charAt(0).toLowerCase() + name.slice(1);
  try {
    const rows = await withRetry(() => prisma[accessor].findMany(), name);
    writeFileSync(join(dir, `${name}.json`), JSON.stringify(rows, replacer, 2), 'utf8');
    summary[name] = rows.length;
    console.log(`OK  ${name.padEnd(28)} ${String(rows.length).padStart(6)} ligne(s)`);
  } catch (e) {
    failed++;
    console.log(`KO  ${name.padEnd(28)} ${e.code ?? e.message}`);
  }
}
writeFileSync(join(dir, '_resume.json'), JSON.stringify({ date: new Date().toISOString(), tables: summary, echecs: failed }, null, 2), 'utf8');
await prisma.$disconnect();

// Rotation : on ne garde que les `keep` sauvegardes les plus récentes.
const old = readdirSync(root)
  .map((n) => ({ n, p: join(root, n) }))
  .filter((x) => statSync(x.p).isDirectory())
  .sort((a, b) => b.n.localeCompare(a.n))
  .slice(keep);
for (const o of old) rmSync(o.p, { recursive: true, force: true });

const total = Object.values(summary).reduce((a, b) => a + b, 0);
console.log(`\nSauvegarde : ${dir}\n${models.length - failed}/${models.length} tables, ${total} lignes${old.length ? `, ${old.length} ancienne(s) supprimée(s)` : ''}.`);
process.exit(failed === 0 ? 0 : 1);
