import { createHmac, randomBytes } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';

/**
 * Envoi de SMS par Unimatrix (https://www.unimtx.com) : canal principal du code de connexion, WhatsApp venant en secours
 * (ou l'inverse, voir OTP_CHANNELS). Désactivé tant que l'identifiant n'est pas renseigné.
 *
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

  isConfigured(): boolean {
    return !!this.keyId;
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
    return this.call('otp.send', { to: SmsService.normalizePhone(phone), code, ttl: Math.max(1, ttlMinutes) * 60 });
  }

  /** Texte libre : peut être refusé selon le pays tant qu'aucun modèle n'est enregistré chez le fournisseur. */
  sendText(phone: string, text: string): Promise<boolean> {
    const to = SmsService.normalizePhone(phone);
    const sender = process.env.UNIMTX_SIGNATURE;
    return this.call('sms.message.send', sender ? { to, signature: sender, content: text } : { to, text });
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
