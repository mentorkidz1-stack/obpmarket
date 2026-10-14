/**
 * Essai réel d'envoi de SMS (BudgetSMS ou Unimatrix), sans démarrer l'API.
 *
 *   node scripts/test-sms.mjs +229XXXXXXXXXX [+229YYYYYYYYYY ...]      envoie un SMS d'essai à chaque numéro
 *
 * Fournisseur : BudgetSMS si BUDGETSMS_USERNAME / BUDGETSMS_USERID / BUDGETSMS_HANDLE sont renseignés, sinon Unimatrix
 * (UNIMTX_ACCESS_KEY_ID, et UNIMTX_ACCESS_KEY_SECRET si le compte est en mode HMAC), depuis apps/api/.env ou
 * l'environnement. Chaque envoi est facturé : testez 3 numéros (MTN, Moov, Celtiis), pas plus. Rien n'est écrit en base.
 */
import 'dotenv/config';
import { createHmac, randomBytes } from 'node:crypto';

const budget = {
  username: process.env.BUDGETSMS_USERNAME,
  userid: process.env.BUDGETSMS_USERID,
  handle: process.env.BUDGETSMS_HANDLE,
  senderid: process.env.BUDGETSMS_SENDERID || 'OBPMarket',
};
const useBudget = !!(budget.username && budget.userid && budget.handle);
const keyId = process.env.UNIMTX_ACCESS_KEY_ID;
const secret = process.env.UNIMTX_ACCESS_KEY_SECRET ?? '';
const endpoint = process.env.UNIMTX_ENDPOINT || 'https://api.unimtx.com';
const phones = process.argv.slice(2);

if (!useBudget && !keyId) {
  console.error('Aucun fournisseur configuré : renseignez BUDGETSMS_* ou UNIMTX_ACCESS_KEY_ID (apps/api/.env ou environnement).');
  process.exit(1);
}
if (phones.length === 0 || phones.length > 5) {
  console.error('Donnez entre 1 et 5 numéros au format international, par exemple +2290197377118.');
  process.exit(1);
}

function unimtxQuery(action) {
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
console.log(`Fournisseur : ${useBudget ? `BudgetSMS (expéditeur « ${budget.senderid} »)` : 'Unimatrix'}\n`);
for (const raw of phones) {
  const digits = raw.replace(/\D/g, '');
  // Numéros béninois : 10 chiffres depuis fin 2024 (préfixe 01) ; un ancien numéro à 8 chiffres est complété.
  const to = /^229[2-9]\d{7}$/.test(digits) ? `+22901${digits.slice(3)}` : `+${digits}`;
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const started = Date.now();
  try {
    let ok;
    let detail;
    if (useBudget) {
      const params = new URLSearchParams({
        ...budget,
        msg: `OBP Market: votre code est ${code}. Valable 5 min. Ne le partagez avec personne.`,
        to: to.slice(1),
        price: '1',
      });
      const res = await fetch(`https://api.budgetsms.net/sendsms/?${params}`, { signal: AbortSignal.timeout(15_000) });
      const text = (await res.text()).trim();
      ok = res.ok && /^OK\b/i.test(text);
      detail = `HTTP ${res.status}, réponse « ${text.replace(budget.handle, '***')} »`;
    } else {
      // Même appel que l'API : code de connexion par le modèle intégré d'Unimatrix (le texte libre est refusé vers le Bénin).
      const res = await fetch(`${endpoint}?${unimtxQuery('otp.send')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json;charset=utf-8', Accept: 'application/json' },
        body: JSON.stringify({ to, code, ttl: 300 }),
        signal: AbortSignal.timeout(15_000),
      });
      const json = await res.json().catch(() => null);
      ok = res.ok && String(json?.code) === '0';
      detail = `HTTP ${res.status}, code ${json?.code ?? '?'} ${json?.message ?? ''}`;
    }
    if (!ok) failures++;
    console.log(`${ok ? 'OK ' : 'KO '} ${to} → ${detail} (${Date.now() - started} ms)`);
    if (ok) console.log(`   code envoyé : ${code} — vérifiez la réception sur le téléphone`);
  } catch (e) {
    failures++;
    console.log(`KO  ${to} → ${e instanceof Error ? e.message : e}`);
  }
}
console.log(failures === 0 ? '\nTous les envois ont été acceptés par le fournisseur (reste à constater la réception).' : `\n${failures} envoi(s) refusé(s).`);
process.exit(failures === 0 ? 0 : 1);
