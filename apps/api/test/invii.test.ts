/* 0045: se la rete cade dopo che il server ha salvato, riprovare non scrive due volte. Il telefono e il server veri, con una rete che perde. */
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { app } from '../src/index';
import { pulizia } from '../src/conservazione';
import { creaInvii, protetta } from '../../web/src/invio';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });
afterEach(() => vi.unstubAllGlobals());
const EV = { data: '2026-06-10', tipo: 'nota', tit: 'Giramenti' };

async function prepara(email = 'anna@esempio.it') {
  const u = await entraConConsensi(b, email), c = client(b, u.cookie);
  const s = Spazio.parse(await (await c.post('/api/spazi', { nome: 'F' })).json());
  const p = Persona.parse(await (await c.post(`/api/spazi/${s.id}/persone`, { nome: 'Giulio', cognome: 'B', nato: '1950-03-12', senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute })).json());
  const manda = async (percorso: string, init: RequestInit) => app.request(`https://esempio.it${percorso}`, { ...init, headers: { ...(init.headers as Record<string, string>), Cookie: u.cookie, Origin: 'https://esempio.it' } }, b.env);
  const conta = (t = 'eventi') => (b.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
  return { u, c, P: `/api/persone/${p.id}`, manda, conta };
}
const init = (corpo: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
const subito = async () => undefined;

describe('la rete cade dopo che il server ha salvato', () => {
  it('riprova da solo con la stessa chiave: una riga sola, e torna l’id giusto', async () => {
    const { P, manda, conta } = await prepara(); let giri = 0;
    const invia = creaInvii(async (p, i) => { const r = await manda(p, i); if (giri++ === 0) throw new TypeError('Failed to fetch'); return r; }, subito);
    const r = await invia(`${P}/eventi`, init(EV), JSON.stringify(EV));
    const corpo = await r.json() as { id: string; ripetuta: boolean };
    expect([giri, r.status, corpo.ripetuta, conta()]).toEqual([2, 200, true, 1]);
    expect(corpo.id).toBe((b.sqlite.prepare('SELECT id FROM eventi').get() as { id: string }).id);
  });
  it('la rete resta giù: avvisa, e quando si ripreme Salva non entra due volte', async () => {
    const { P, manda, conta } = await prepara(); let giu = true;
    const invia = creaInvii(async (p, i) => { const r = await manda(p, i); if (giu) throw new TypeError('Failed to fetch'); return r; }, subito);
    await expect(invia(`${P}/eventi`, init(EV), 'x')).rejects.toThrow(TypeError);
    giu = false;
    expect((await invia(`${P}/eventi`, init(EV), 'x')).status).toBe(200);
    expect(conta()).toBe(1);
  });
  it('anche un file caricato', async () => {
    const { c, P, manda, conta } = await prepara(); let giri = 0;
    const e = await (await c.post(`${P}/eventi`, EV)).json() as { id: string };
    const invia = creaInvii(async (p, i) => { const r = await manda(p, i); expect(r.ok).toBe(true); if (giri++ === 0) throw new TypeError('x'); return r; }, subito);
    const r = await invia(`/api/eventi/${e.id}/allegati`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Descrizione': encodeURIComponent(JSON.stringify({ nome: 'a.pdf' })) }, body: new TextEncoder().encode('%PDF-1.4\n%%EOF\n') }, 'f');
    expect([giri, ((await r.json()) as { id: string }).id, conta('allegati')]).toEqual([2, (b.sqlite.prepare('SELECT id FROM allegati').get() as { id: string }).id, 1]);
  });
});

describe('ciò che non deve bloccare', () => {
  it('due cose uguali volute sono due: la chiave vive solo finché non si sa com’è finita', async () => {
    const { P, manda, conta } = await prepara(), invia = creaInvii(manda, subito);
    for (let i = 0; i < 2; i++) expect((await invia(`${P}/eventi`, init(EV), 'x')).status).toBe(201);
    expect(conta()).toBe(2);
  });
  it('un invio rimasto in sospeso non si confonde con uno uguale fatto dopo aver cambiato altro', async () => {
    const { P, manda, conta } = await prepara(); let giu = true, t = 1000;
    const invia = creaInvii(async (p, i) => { const r = await manda(p, i); if (giu) throw new TypeError('x'); return r; }, subito, () => (t += 10));
    await expect(invia(`${P}/eventi`, init(EV), 'x')).rejects.toThrow(); giu = false;
    await invia(`${P}/eventi`, init({ ...EV, tit: 'Altro' }), 'y');
    expect((await invia(`${P}/eventi`, init(EV), 'x')).status).toBe(201);
    expect(conta()).toBe(3);
  });
  it('un rifiuto non consuma la chiave: corretto, passa', async () => {
    const { P, manda, conta } = await prepara(), h = { 'Content-Type': 'application/json', 'X-Invio': 'chiave-di-prova-0001' };
    expect((await manda(`${P}/eventi`, { method: 'POST', headers: h, body: JSON.stringify({ ...EV, data: 'boh' }) })).status).toBe(400);
    expect(conta('invii')).toBe(0);
    expect((await manda(`${P}/eventi`, { method: 'POST', headers: h, body: JSON.stringify(EV) })).status).toBe(201);
  });
});

describe('la chiave sul server', () => {
  const h = { 'Content-Type': 'application/json', 'X-Invio': 'chiave-di-prova-0002' };
  const post = (corpo: unknown): RequestInit => ({ method: 'POST', headers: h, body: JSON.stringify(corpo) });
  it('il primo è ancora in corso: 409, e il telefono aspetta; se è fermo da un minuto si riparte', async () => {
    const { u, P, manda, conta } = await prepara();
    expect((await manda(`${P}/eventi`, post(EV))).status).toBe(201);
    b.sqlite.prepare("UPDATE invii SET stato = 'in_corso', esito_id = ''").run();
    const r = await manda(`${P}/eventi`, post(EV));
    expect([r.status, r.headers.get('X-Invio'), conta()]).toEqual([409, 'in-corso', 1]);
    b.sqlite.prepare("UPDATE invii SET creato = '2020-01-01T00:00:00.000Z'").run();
    expect((await manda(`${P}/eventi`, post(EV))).status).toBe(201);
    expect((b.sqlite.prepare('SELECT utente_id, stato FROM invii').all()).map((x) => ({ ...x }))).toEqual([{ utente_id: u.io.id, stato: 'fatto' }]);
  });
  it('vale solo per chi l’ha usata e per quell’indirizzo', async () => {
    const A = await prepara('anna@esempio.it'), B = await prepara('bruno@esempio.it');
    const id = ((await (await A.manda(`${A.P}/eventi`, post(EV))).json()) as { id: string }).id;
    expect((await B.manda(`${A.P}/eventi`, post(EV))).status).toBe(404);          // un estraneo non scopre l'id
    expect((await B.manda(`${B.P}/eventi`, post(EV))).status).toBe(201);
    expect((await A.manda(`${A.P}/agenda`, post({ tit: 'Visita', tipo: 'visita' }))).status).toBe(201);
    expect(await (await A.manda(`${A.P}/eventi`, post(EV))).json()).toEqual({ id, ripetuta: true });
  });
  it('non resta: dopo un giorno si cancella, e non contiene niente di scritto dall’utente', async () => {
    const { P, manda, conta } = await prepara();
    await manda(`${P}/eventi`, post(EV));
    expect(JSON.stringify(b.sqlite.prepare('SELECT * FROM invii').all())).not.toContain('Giramenti');
    await pulizia(b.env); expect(conta('invii')).toBe(1);
    await pulizia(b.env, Date.now() + 2 * 86_400_000); expect(conta('invii')).toBe(0);
  });
  it('le strade protette sono quelle che creano; accesso, permessi e racconto della visita no', () => {
    for (const x of ['/api/persone/p_1/eventi', '/api/persone/p_1/medici', '/api/eventi/ev_1/allegati', '/api/agenda/ag_1/fatto', '/api/allegati/al_1/versione', '/api/farmaci/f_1/dosi']) expect([x, protetta(x, 'POST')]).toEqual([x, true]);
    for (const x of ['/api/auth/codice', '/api/persone/p_1/consenso/firma', '/api/persone/p_1/visite', '/api/spazi/s_1/persone', '/api/persone/p_1/aree', '/api/persone/p_1/importa']) expect([x, protetta(x, 'POST')]).toEqual([x, false]);
    expect(protetta('/api/persone/p_1/eventi', 'PATCH')).toBe(false);
  });
});
