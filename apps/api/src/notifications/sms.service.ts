import { createHmac, randomBytes } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';

/**
 * Envoi de SMS : canal principal du code de connexion, WhatsApp venant en secours (ou l'inverse, voir OTP_CHANNELS).
 * Deux fournisseurs, choisis par SMS_PROVIDER (« budgetsms » ou « unimtx »), sinon le premier dont les identifiants
 * sont renseignés (BudgetSMS d'abord). Désactivé tant qu'aucun n'est configuré.
 *
 * BudgetSMS (https://www.budgetsms.net) :
 *   BUDGETSMS_USERNAME / BUDGETSMS_USERID / BUDGETSMS_HANDLE   identifiants de « Détails de l'API »
 *   BUDGETSMS_SENDERID        expéditeur (11 caractères alphanumériques au plus)         — défaut OBPMarket
 *
 * Unimatrix (https://www.unimtx.com) :
 *   UNIMTX_ACCESS_KEY_ID      identifiant d'accès
 *   UNIMTX_ACCESS_KEY_SECRET  secret : active la signature des requêtes (recommandé)
 *   UNIMTX_SIGNATURE          nom d'expéditeur à faire valider (facultatif) ; sans lui, expéditeur par défaut
 *   UNIMTX_ENDPOINT           adresse de l'API                                           — défaut https://api.unimtx.com
 *   SMS_DAILY_LIMIT           plafond d'envois par jour, pour borner la dépense          — défaut 300
 *
 * Aucun secret n'est journalisé.
 */
@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);
  private day = '';
  private sentToday = 0;

  private get keyId() {
    return process.env.UNIMTX_ACCESS_KEY_ID ?? '';
  }
  private get secret() {
    return process.env.UNIMTX_ACCESS_KEY_SECRET ?? '';
  }
  private get endpoint() {
    return process.env.UNIMTX_ENDPOINT || 'https://api.unimtx.com';
  }
  private get dailyLimit() {
    const n = Number(process.env.SMS_DAILY_LIMIT ?? 300);
    return Number.isFinite(n) && n > 0 ? n : 300;
  }

  private get budget() {
    return {
      username: process.env.BUDGETSMS_USERNAME ?? '',
      userid: process.env.BUDGETSMS_USERID ?? '',
      handle: process.env.BUDGETSMS_HANDLE ?? '',
      senderid: process.env.BUDGETSMS_SENDERID || 'OBPMarket',
    };
  }

  /** Fournisseur actif : celui demandé par SMS_PROVIDER s'il est configuré, sinon le premier configuré. */
  private get provider(): 'budgetsms' | 'unimtx' | null {
    const b = this.budget;
    const hasBudget = !!(b.username && b.userid && b.handle);
    const hasUnimtx = !!this.keyId;
    const wanted = (process.env.SMS_PROVIDER ?? '').toLowerCase();
    if (wanted === 'unimtx' && hasUnimtx) return 'unimtx';
    if (wanted === 'budgetsms' && hasBudget) return 'budgetsms';
    if (hasBudget) return 'budgetsms';
    return hasUnimtx ? 'unimtx' : null;
  }

  isConfigured(): boolean {
    return this.provider !== null;
  }

  /**
   * Numéro au format E.164 attendu par le fournisseur. Depuis fin 2024, les numéros béninois ont 10 chiffres
   * (préfixe « 01 ») : un numéro saisi à l'ancienne, sur 8 chiffres (« +229 90 50 46 86 »), est complété.
   */
  static normalizePhone(phone: string): string {
    const digits = phone.replace(/\D/g, '');
    if (/^229[2-9]\d{7}$/.test(digits)) return `+22901${digits.slice(3)}`;
    return `+${digits}`;
  }

  /**
   * Paramètres de la requête : action et identifiant ; avec un secret, ajoute l'algorithme, l'horodatage, un nonce
   * et la signature HMAC-SHA256 (base64) de l'ensemble trié et encodé, comme dans le SDK officiel.
   */
  static buildQuery(action: string, keyId: string, secret: string, now = Date.now(), nonce = randomBytes(8).toString('hex')) {
    const query: Record<string, string> = { action, accessKeyId: keyId };
    if (secret) {
      query.algorithm = 'hmac-sha256';
      query.timestamp = String(now);
      query.nonce = nonce;
      const toSign = Object.keys(query)
        .sort()
        .map((k) => `${k}=${encodeURIComponent(query[k])}`)
        .join('&');
      query.signature = createHmac('sha256', secret).update(toSign).digest('base64');
    }
    return query;
  }

  /** Texte libre (hors code de connexion) : sans accent, un seul segment de 160 caractères, donc un seul SMS facturé. */
  static otpText(code: string, ttlMinutes: number): string {
    return `OBP Market: votre code est ${code}. Valable ${ttlMinutes} min. Ne le partagez avec personne.`;
  }

  /** Respecte le plafond du jour (compteur en mémoire, remis à zéro chaque jour). */
  private allow(): boolean {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.sentToday = 0;
    }
    if (this.sentToday >= this.dailyLimit) {
      this.logger.warn(`SMS : plafond du jour atteint (${this.dailyLimit}), envoi refusé.`);
      return false;
    }
    this.sentToday += 1;
    return true;
  }

  /**
   * Code de connexion : API « otp.send » d'Unimatrix, avec notre propre code. Vers le Bénin, le texte libre est refusé
   * (« SmsTemplateNotExists ») ; le modèle de code intégré, lui, est accepté sans enregistrement préalable.
   */
  sendOtp(phone: string, code: string, ttlMinutes: number): Promise<boolean> {
    if (this.provider === 'budgetsms') return this.callBudget(phone, SmsService.otpText(code, ttlMinutes));
    return this.call('otp.send', { to: SmsService.normalizePhone(phone), code, ttl: Math.max(1, ttlMinutes) * 60 });
  }

  /** Texte libre : peut être refusé selon le pays tant qu'aucun modèle n'est enregistré chez le fournisseur. */
  sendText(phone: string, text: string): Promise<boolean> {
    if (this.provider === 'budgetsms') return this.callBudget(phone, text);
    const to = SmsService.normalizePhone(phone);
    const sender = process.env.UNIMTX_SIGNATURE;
    return this.call('sms.message.send', sender ? { to, signature: sender, content: text } : { to, text });
  }

  /** BudgetSMS : appel GET ; la réponse est « OK <identifiant> » ou « ERR <code> » (liste des codes dans leur documentation). */
  private async callBudget(phone: string, text: string): Promise<boolean> {
    if (this.provider !== 'budgetsms' || !this.allow()) return false;
    const b = this.budget;
    try {
      const params = new URLSearchParams({
        username: b.username,
        userid: b.userid,
        handle: b.handle,
        msg: text,
        senderid: b.senderid,
        // Format attendu : numéro international sans « + » ni « 00 ».
        to: SmsService.normalizePhone(phone).slice(1),
        price: '1',
      });
      const res = await fetch(`${process.env.BUDGETSMS_ENDPOINT || 'https://api.budgetsms.net/sendsms/'}?${params.toString()}`, {
        method: 'GET',
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await res.text().catch(() => '')).trim();
      if (!res.ok || !/^OK\b/i.test(body)) {
        this.logger.warn(`SMS : envoi refusé par BudgetSMS (HTTP ${res.status}) ${body.slice(0, 120)}`);
        return false;
      }
      return true;
    } catch (err) {
      this.logger.warn(`SMS : envoi impossible (${err instanceof Error ? err.message : err})`);
      return false;
    }
  }

  private async call(action: string, body: Record<string, unknown>): Promise<boolean> {
    if (!this.isConfigured() || !this.allow()) return false;
    try {
      const query = new URLSearchParams(SmsService.buildQuery(action, this.keyId, this.secret));
      const res = await fetch(`${this.endpoint}?${query.toString()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json;charset=utf-8', Accept: 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await res.json().catch(() => null)) as { code?: string | number; message?: string } | null;
      if (!res.ok || String(json?.code) !== '0') {
        this.logger.warn(`SMS : envoi refusé (HTTP ${res.status}, code ${json?.code ?? '?'}) ${String(json?.message ?? '').slice(0, 200)}`);
        return false;
      }
      return true;
    } catch (err) {
      this.logger.warn(`SMS : envoi impossible (${err instanceof Error ? err.message : err})`);
      return false;
    }
  }
}
