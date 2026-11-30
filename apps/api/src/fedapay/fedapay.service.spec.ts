import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseSignatureHeader, transactionIdFromEvent, verifyFedapaySignature } from './fedapay.service.js';

const SECRET = 'wh_sandbox_test';
const body = Buffer.from(JSON.stringify({ name: 'transaction.approved', entity: { id: 42 } }));
const sign = (t: number, payload = body, secret = SECRET) =>
  `t=${t},s=${createHmac('sha256', secret).update(`${t}.${payload.toString('utf8')}`).digest('hex')}`;

describe('FedaPay — signature des webhooks', () => {
  const now = 1_800_000_000;

  it('accepte une signature valide et récente', () => {
    expect(verifyFedapaySignature(body, sign(now), SECRET, now)).toBe(true);
  });

  it('refuse sans secret configuré, même avec une signature « vide »', () => {
    expect(verifyFedapaySignature(body, sign(now, body, ''), '', now)).toBe(false);
  });

  it('refuse un corps modifié, un mauvais secret, un en-tête absent', () => {
    expect(verifyFedapaySignature(Buffer.from('{"name":"transaction.approved","entity":{"id":43}}'), sign(now), SECRET, now)).toBe(false);
    expect(verifyFedapaySignature(body, sign(now, body, 'wh_autre'), SECRET, now)).toBe(false);
    expect(verifyFedapaySignature(body, undefined, SECRET, now)).toBe(false);
  });

  it('refuse un webhook rejoué plus de 5 minutes après', () => {
    expect(verifyFedapaySignature(body, sign(now - 301), SECRET, now)).toBe(false);
  });

  it('lit l’en-tête t=…,s=…', () => {
    expect(parseSignatureHeader('t=12, s=ab')).toEqual({ t: '12', s: 'ab' });
  });
});

describe('FedaPay — identifiant de transaction dans un webhook', () => {
  it('le trouve quelle que soit la forme du message', () => {
    expect(transactionIdFromEvent({ name: 'transaction.approved', entity: { id: 42 } })).toBe(42);
    expect(transactionIdFromEvent({ type: 'transaction.approved', object_id: '7' })).toBe(7);
  });

  it('ignore les événements qui ne concernent pas une transaction', () => {
    expect(transactionIdFromEvent({ name: 'customer.created', entity: { id: 5 } })).toBeNull();
    expect(transactionIdFromEvent({ name: 'transaction.approved' })).toBeNull();
  });
});
