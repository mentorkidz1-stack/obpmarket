/**
 * Essai réel d'envoi de SMS par Unimatrix, sans démarrer l'API.
 *
 *   node scripts/test-sms.mjs +229XXXXXXXXXX [+229YYYYYYYYYY ...]      envoie un SMS d'essai à chaque numéro
 *
 * Utilise UNIMTX_ACCESS_KEY_ID / UNIMTX_ACCESS_KEY_SECRET (et UNIMTX_SIGNATURE) de apps/api/.env ou de
 * l'environnement. Chaque envoi est facturé : testez 3 numéros (MTN, Moov, Celtiis), pas plus. Rien n'est écrit en base.
 */
import 'dotenv/config';
import { createHmac, randomBytes } from 'node:crypto';

const keyId = process.env.UNIMTX_ACCESS_KEY_ID;
const secret = process.env.UNIMTX_ACCESS_KEY_SECRET ?? '';
const endpoint = process.env.UNIMTX_ENDPOINT || 'https://api.unimtx.com';
const sender = process.env.UNIMTX_SIGNATURE;
const phones = process.argv.slice(2);

if (!keyId) {
  console.error('UNIMTX_ACCESS_KEY_ID manquant : renseignez-le dans apps/api/.env.');
  process.exit(1);
}
if (phones.length === 0 || phones.length > 5) {
  console.error('Donnez entre 1 et 5 numéros au format international, par exemple +2290197377118.');
  process.exit(1);
}

function query(action) {
  const q = { action, accessKeyId: keyId };
  if (secret) {
    q.algorithm = 'hmac-sha256';
    q.timestamp = String(Date.now());
    q.nonce = randomBytes(8).toString('hex');
    const toSign = Object.keys(q)
      .sort()
      .map((k) => `${k}=${encodeURIComponent(q[k])}`)
      .join('&');
    q.signature = createHmac('sha256', secret).update(toSign).digest('base64');
  }
  return new URLSearchParams(q).toString();
}

let failures = 0;
for (const raw of phones) {
  const to = `+${raw.replace(/\D/g, '')}`;
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const text = `OBP Market: votre code est ${code}. Valable 5 min. Ne le partagez avec personne.`;
  const body = sender ? { to, signature: sender, content: text } : { to, text };
  const started = Date.now();
  try {
    const res = await fetch(`${endpoint}?${query('sms.message.send')}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json;charset=utf-8', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const json = await res.json().catch(() => null);
    const ok = res.ok && String(json?.code) === '0';
    if (!ok) failures++;
    const info = json?.data ? ` · ${json.data.messageCount ?? '?'} SMS · ${json.data.totalAmount ?? '?'} ${json.data.currency ?? ''}` : '';
    console.log(`${ok ? 'OK ' : 'KO '} ${to} → HTTP ${res.status}, code ${json?.code ?? '?'} ${json?.message ?? ''}${info} (${Date.now() - started} ms)`);
    if (ok) console.log(`   code envoyé : ${code} — vérifiez la réception sur le téléphone`);
  } catch (e) {
    failures++;
    console.log(`KO  ${to} → ${e instanceof Error ? e.message : e}`);
  }
}
console.log(failures === 0 ? '\nTous les envois ont été acceptés par Unimatrix (reste à constater la réception).' : `\n${failures} envoi(s) refusé(s).`);
process.exit(failures === 0 ? 0 : 1);
