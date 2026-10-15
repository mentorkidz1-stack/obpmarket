import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SmsService } from './sms.service.js';

describe('SmsService', () => {
  const env = { ...process.env };
  beforeEach(() => {
    delete process.env.UNIMTX_ACCESS_KEY_ID;
    delete process.env.UNIMTX_ACCESS_KEY_SECRET;
    delete process.env.UNIMTX_SIGNATURE;
    delete process.env.SMS_DAILY_LIMIT;
    delete process.env.SMS_PROVIDER;
    delete process.env.BUDGETSMS_USERNAME;
    delete process.env.BUDGETSMS_USERID;
    delete process.env.BUDGETSMS_HANDLE;
    delete process.env.BUDGETSMS_SENDERID;
  });
  afterEach(() => {
    process.env = { ...env };
    vi.unstubAllGlobals();
  });

  it('est désactivé sans identifiant et n\'appelle rien', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const sms = new SmsService();
    expect(sms.isConfigured()).toBe(false);
    expect(await sms.sendOtp('+22997377118', '123456', 5)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('normalise le numéro au format E.164', () => {
    expect(SmsService.normalizePhone('229 01 97 37 71 18')).toBe('+2290197377118');
    expect(SmsService.normalizePhone('+22997377118')).toBe('+2290197377118');
  });

  it('complète un ancien numéro béninois à 8 chiffres avec le préfixe 01', () => {
    expect(SmsService.normalizePhone('+229 90 50 46 86')).toBe('+2290190504686');
    expect(SmsService.normalizePhone('+2290190504686')).toBe('+2290190504686');
    // Un numéro d'un autre pays n'est pas modifié.
    expect(SmsService.normalizePhone('+33612345678')).toBe('+33612345678');
  });

  it('signe la requête comme le SDK officiel (clés triées, valeurs encodées, HMAC-SHA256 en base64)', () => {
    const q = SmsService.buildQuery('sms.message.send', 'kid', 'secret', 1700000000000, 'abc123');
    const toSign = 'accessKeyId=kid&action=sms.message.send&algorithm=hmac-sha256&nonce=abc123&timestamp=1700000000000';
    expect(q.signature).toBe(createHmac('sha256', 'secret').update(toSign).digest('base64'));
    expect(q.algorithm).toBe('hmac-sha256');
  });

  it('sans secret, n\'ajoute aucune signature', () => {
    expect(SmsService.buildQuery('sms.message.send', 'kid', '')).toEqual({ action: 'sms.message.send', accessKeyId: 'kid' });
  });

  it('envoie le code en un seul segment (pas d\'accent, moins de 160 caractères)', () => {
    const text = SmsService.otpText('482913', 5);
    expect(text).toContain('482913');
    expect(text.length).toBeLessThanOrEqual(160);
    expect(/^[\x20-\x7e]+$/.test(text)).toBe(true);
  });

  it('envoie un SMS et lit la réponse', async () => {
    process.env.UNIMTX_ACCESS_KEY_ID = 'kid';
    process.env.UNIMTX_ACCESS_KEY_SECRET = 'secret';
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ code: '0', message: 'Success', data: {} }) });
    vi.stubGlobal('fetch', fetchMock);

    expect(await new SmsService().sendOtp('+229 01 97 37 71 18', '482913', 5)).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('https://api.unimtx.com?');
    expect(url).toContain('action=otp.send');
    expect(url).toContain('accessKeyId=kid');
    expect(url).not.toContain('secret');
    const body = JSON.parse(init.body);
    expect(body).toEqual({ to: '+2290197377118', code: '482913', ttl: 300 });
  });

  it('utilise le modèle approuvé et l\'expéditeur validé quand ils sont configurés', async () => {
    process.env.UNIMTX_ACCESS_KEY_ID = 'kid';
    process.env.UNIMTX_SIGNATURE = 'OBPMarket';
    process.env.UNIMTX_TEMPLATE_ID = 'obp_otp';
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ code: '0' }) });
    vi.stubGlobal('fetch', fetchMock);

    expect(await new SmsService().sendOtp('+229 90 50 46 86', '482913', 5)).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toContain('action=sms.message.send');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      to: '+2290190504686',
      signature: 'OBPMarket',
      templateId: 'obp_otp',
      templateData: { code: '482913' },
    });
    delete process.env.UNIMTX_TEMPLATE_ID;
  });

  it('envoie le texte libre par sms.message.send', async () => {
    process.env.UNIMTX_ACCESS_KEY_ID = 'kid';
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ code: '0' }) });
    vi.stubGlobal('fetch', fetchMock);
    await new SmsService().sendText('+22997377118', 'Bonjour');
    expect(fetchMock.mock.calls[0][0]).toContain('action=sms.message.send');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ to: '+2290197377118', text: 'Bonjour' });
  });

  it('utilise le nom d\'expéditeur quand il est défini', async () => {
    process.env.UNIMTX_ACCESS_KEY_ID = 'kid';
    process.env.UNIMTX_SIGNATURE = 'OBPMarket';
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ code: 0 }) });
    vi.stubGlobal('fetch', fetchMock);
    await new SmsService().sendText('+22997377118', 'Bonjour');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ signature: 'OBPMarket', content: 'Bonjour' });
  });

  it('renvoie false (sans erreur) quand le fournisseur refuse', async () => {
    process.env.UNIMTX_ACCESS_KEY_ID = 'kid';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 400, json: async () => ({ code: '100', message: 'Insufficient balance' }) }));
    expect(await new SmsService().sendText('+22997377118', 'x')).toBe(false);
  });

  it('renvoie false quand la réponse n\'a pas le code 0 même en HTTP 200', async () => {
    process.env.UNIMTX_ACCESS_KEY_ID = 'kid';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ code: '104', message: 'Invalid' }) }));
    expect(await new SmsService().sendText('+22997377118', 'x')).toBe(false);
  });

  it('respecte le plafond d\'envois du jour', async () => {
    process.env.UNIMTX_ACCESS_KEY_ID = 'kid';
    process.env.SMS_DAILY_LIMIT = '2';
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ code: '0' }) });
    vi.stubGlobal('fetch', fetchMock);
    const sms = new SmsService();
    expect(await sms.sendText('+22997377118', 'a')).toBe(true);
    expect(await sms.sendText('+22997377118', 'b')).toBe(true);
    expect(await sms.sendText('+22997377118', 'c')).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  describe('BudgetSMS', () => {
    beforeEach(() => {
      process.env.BUDGETSMS_USERNAME = 'obp';
      process.env.BUDGETSMS_USERID = '123';
      process.env.BUDGETSMS_HANDLE = 'secrethandle';
    });

    it('est utilisé dès que ses identifiants sont renseignés', async () => {
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => 'OK 99887766' });
      vi.stubGlobal('fetch', fetchMock);
      const sms = new SmsService();
      expect(sms.isConfigured()).toBe(true);
      expect(await sms.sendOtp('+229 90 50 46 86', '482913', 5)).toBe(true);

      const url = new URL(fetchMock.mock.calls[0][0]);
      expect(url.origin + url.pathname).toBe('https://api.budgetsms.net/sendsms/');
      expect(url.searchParams.get('username')).toBe('obp');
      expect(url.searchParams.get('userid')).toBe('123');
      expect(url.searchParams.get('handle')).toBe('secrethandle');
      expect(url.searchParams.get('senderid')).toBe('OBPMarket');
      // Numéro international sans « + », complété du préfixe 01 pour un ancien numéro à 8 chiffres.
      expect(url.searchParams.get('to')).toBe('2290190504686');
      expect(url.searchParams.get('msg')).toContain('482913');
      expect(url.searchParams.get('msg')!.length).toBeLessThanOrEqual(160);
    });

    it('renvoie false sur une réponse « ERR »', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => 'ERR 2001' }));
      expect(await new SmsService().sendOtp('+2290190504686', '123456', 5)).toBe(false);
    });

    it('SMS_PROVIDER=unimtx impose Unimatrix quand les deux sont configurés', async () => {
      process.env.UNIMTX_ACCESS_KEY_ID = 'kid';
      process.env.SMS_PROVIDER = 'unimtx';
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ code: '0' }) });
      vi.stubGlobal('fetch', fetchMock);
      await new SmsService().sendOtp('+2290190504686', '123456', 5);
      expect(fetchMock.mock.calls[0][0]).toContain('api.unimtx.com');
    });
  });

  describe('passerelle HTTP générique', () => {
    afterEach(() => {
      for (const k of ['SMS_HTTP_URL', 'SMS_HTTP_METHOD', 'SMS_HTTP_BODY', 'SMS_HTTP_CONTENT_TYPE', 'SMS_HTTP_HEADERS', 'SMS_HTTP_SUCCESS', 'SMS_SENDER']) {
        delete process.env[k];
      }
    });

    it('remplit l\'adresse d\'un appel GET en encodant les valeurs', async () => {
      process.env.SMS_HTTP_URL = 'https://sms.example.bj/send?user=obp&to={to_digits}&from={sender}&text={text}';
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => 'OK' });
      vi.stubGlobal('fetch', fetchMock);

      expect(await new SmsService().sendOtp('+229 90 50 46 86', '482913', 5)).toBe(true);
      const url = new URL(fetchMock.mock.calls[0][0]);
      expect(url.searchParams.get('to')).toBe('2290190504686');
      expect(url.searchParams.get('from')).toBe('OBPMarket');
      expect(url.searchParams.get('text')).toContain('482913');
      expect(fetchMock.mock.calls[0][1].method).toBe('GET');
    });

    it('envoie un POST JSON avec en-têtes et vérifie la réponse attendue', async () => {
      process.env.SMS_HTTP_URL = 'https://sms.example.bj/api/messages';
      process.env.SMS_HTTP_METHOD = 'POST';
      process.env.SMS_HTTP_BODY = '{"to":"{to}","sender":"{sender}","message":"{text}"}';
      process.env.SMS_HTTP_HEADERS = '{"Authorization":"Bearer abc"}';
      process.env.SMS_HTTP_SUCCESS = '"status":\\s*"sent"';
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => '{"status": "sent"}' });
      vi.stubGlobal('fetch', fetchMock);

      expect(await new SmsService().sendText('+2290190504686', 'Bonjour "client"')).toBe(true);
      const init = fetchMock.mock.calls[0][1];
      expect(init.headers.Authorization).toBe('Bearer abc');
      expect(init.headers['Content-Type']).toBe('application/json');
      expect(JSON.parse(init.body)).toEqual({ to: '+2290190504686', sender: 'OBPMarket', message: 'Bonjour "client"' });
    });

    it('refuse quand la réponse ne contient pas le succès attendu', async () => {
      process.env.SMS_HTTP_URL = 'https://sms.example.bj/send?to={to}';
      process.env.SMS_HTTP_SUCCESS = '^OK';
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => 'ERROR 12 invalid sender' }));
      expect(await new SmsService().sendText('+2290190504686', 'x')).toBe(false);
    });
  });

  it('ne plante pas sur une erreur réseau', async () => {
    process.env.UNIMTX_ACCESS_KEY_ID = 'kid';
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('timeout')));
    expect(await new SmsService().sendText('+22997377118', 'x')).toBe(false);
  });
});
