/*
 * Entrare con Face ID o impronta (passkey). Il «telefono» e' finto ma le firme
 * sono vere: il server le verifica come farebbe con un iPhone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Io, OpzioniPasskey, PasskeyMia } from '@quadro/shared';
import { ORIGINE, client, entra, nuovoBanco, type Banco } from './aiuti';
import { crea, firma, type Credenziale } from './autenticatore';
import { MAX_SFIDE_IP_ORA, nomeDispositivo } from '../src/passkey';

let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
type C = ReturnType<typeof client>;
type Op = { challenge: string; rp: { id: string }; user: { id: string }; rpId: string };
const conta = (sql: string, ...v: string[]) => (b.sqlite.prepare(sql).get(...v) as { n: number }).n;

async function attiva(c: C, o: Parameters<typeof crea>[2] = {}) {
  const { sfida, opzioni } = OpzioniPasskey.parse(await (await c.post('/api/auth/passkey/registra/opzioni')).json());
  const { cred, risposta } = await crea(opzioni as unknown as Op, ORIGINE, o);
  return { cred, r: await c.post('/api/auth/passkey/registra', { sfida, risposta }) };
}
async function sfidaAccesso() {
  const r = await client(b).post('/api/auth/passkey/accesso/opzioni');
  return OpzioniPasskey.parse(await r.json()) as { sfida: string; opzioni: Op };
}
async function entraConPasskey(cred: Credenziale, o: Parameters<typeof firma>[3] = {}) {
  const { sfida, opzioni } = await sfidaAccesso();
  return client(b).post('/api/auth/passkey/accesso', { sfida, risposta: await firma(cred, opzioni, ORIGINE, o) });
}

describe('passkey: attivare', () => {
  it('si attiva dopo essere entrati con il codice; si salva solo la chiave pubblica; arriva un avviso', async () => {
    const marco = await entra(b, 'marco@esempio.it');
    const c = client(b, marco.cookie);
    const { r } = await attiva(c);
    expect(r.status).toBe(201);
    const p = PasskeyMia.parse(await r.json());
    expect(p).toMatchObject({ nome: 'Dispositivo', ultimo_uso: null, sincronizzata: true });
    expect(PasskeyMia.array().parse(await (await c.get('/api/auth/passkey')).json())).toEqual([p]);
    expect(b.posta.at(-1)).toMatchObject({ a: 'marco@esempio.it', oggetto: expect.stringMatching(/attivato/) });
    // nel database: chiave pubblica e niente altro di segreto; la sfida e' salvata solo come impronta
    const riga = b.sqlite.prepare('SELECT utente_id, trasporti FROM passkey').get() as { utente_id: string; trasporti: string };
    expect(riga).toEqual({ utente_id: marco.io.id, trasporti: 'internal,hybrid' });
    expect(conta("SELECT COUNT(*) AS n FROM sfide_passkey WHERE usata = 1 AND length(sfida_hash) = 64")).toBe(1);
  });

  it('senza essere entrati non si attiva; una sfida di un altro utente non vale; senza Face ID o PIN no', async () => {
    expect((await client(b).post('/api/auth/passkey/registra/opzioni')).status).toBe(401);
    const marco = client(b, (await entra(b, 'marco@esempio.it')).cookie);
    const anna = client(b, (await entra(b, 'anna@esempio.it')).cookie);
    const { sfida, opzioni } = OpzioniPasskey.parse(await (await marco.post('/api/auth/passkey/registra/opzioni')).json());
    const { risposta } = await crea(opzioni as unknown as Op, ORIGINE);
    expect((await anna.post('/api/auth/passkey/registra', { sfida, risposta })).status).toBe(400);
    expect((await attiva(anna, { uv: false })).r.status).toBe(400);
    expect((await attiva(anna, { rpID: 'quadro-finto.it' })).r.status).toBe(400);
    expect(conta('SELECT COUNT(*) AS n FROM passkey')).toBe(0);
  });

  it('i nomi vengono dal dispositivo e non si ripetono; si rinomina e si toglie solo la propria', async () => {
    expect(['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'Mozilla/5.0 (Linux; Android 15)'].map(nomeDispositivo)).toEqual(['iPhone', 'Mac', 'Android']);
    const marco = client(b, (await entra(b, 'marco@esempio.it')).cookie);
    const p1 = PasskeyMia.parse(await (await attiva(marco)).r.json());
    const p2 = PasskeyMia.parse(await (await attiva(marco)).r.json());
    expect([p1.nome, p2.nome]).toEqual(['Dispositivo', 'Dispositivo 2']);
    expect((await marco.patch(`/api/auth/passkey/${p2.id}`, { nome: 'Dispositivo' })).status).toBe(409);
    expect(await (await marco.patch(`/api/auth/passkey/${p2.id}`, { nome: 'iPhone di Marco' })).json()).toMatchObject({ nome: 'iPhone di Marco' });
    const anna = client(b, (await entra(b, 'anna@esempio.it')).cookie);
    expect((await anna.del(`/api/auth/passkey/${p1.id}`)).status).toBe(404);
    expect((await anna.patch(`/api/auth/passkey/${p1.id}`, { nome: 'mia' })).status).toBe(404);
    expect((await marco.del(`/api/auth/passkey/${p1.id}`)).status).toBe(200);
    expect(b.posta.at(-1)!.oggetto).toMatch(/tolto/);
    expect(PasskeyMia.array().parse(await (await marco.get('/api/auth/passkey')).json()).map((p) => p.nome)).toEqual(['iPhone di Marco']);
  });
});

describe('passkey: entrare', () => {
  async function pronto() {
    const marco = await entra(b, 'marco@esempio.it');
    const { cred } = await attiva(client(b, marco.cookie));
    return { marco, cred };
  }

  it('con la firma giusta si entra: sessione nuova, ultimo uso e contatore aggiornati', async () => {
    const { marco, cred } = await pronto();
    const r = await entraConPasskey(cred);
    expect(r.status).toBe(200);
    expect(Io.parse(await r.json())).toEqual(marco.io);
    const cookie = (r.headers.get('Set-Cookie') ?? '').split(';')[0]!;
    expect(cookie).toMatch(/^__Host-quadro=/);
    expect((await client(b, cookie).get('/api/auth/io')).status).toBe(200);
    expect(b.sqlite.prepare('SELECT contatore, ultimo_uso FROM passkey').get()).toEqual({ contatore: 1, ultimo_uso: '2026-12-10T09:00:00.000Z' });
    expect(conta(`SELECT COUNT(*) AS n FROM registro_accessi WHERE dettaglio LIKE '%"come":"passkey"%'`)).toBe(1);
  });

  it('una sfida vale una volta sola e per pochi minuti', async () => {
    const { cred } = await pronto();
    const { sfida, opzioni } = await sfidaAccesso();
    const risposta = await firma(cred, opzioni, ORIGINE);
    expect((await client(b).post('/api/auth/passkey/accesso', { sfida, risposta })).status).toBe(200);
    expect((await client(b).post('/api/auth/passkey/accesso', { sfida, risposta })).status).toBe(400);
    const s2 = await sfidaAccesso();
    vi.setSystemTime(new Date('2026-12-10T09:06:00Z'));
    expect((await client(b).post('/api/auth/passkey/accesso', { sfida: s2.sfida, risposta: await firma(cred, s2.opzioni, ORIGINE) })).status).toBe(400);
  });

  it('niente da fare con: sfida diversa, altro sito, senza Face ID, contatore all\'indietro, utente sbagliato, passkey tolta', async () => {
    const { marco, cred } = await pronto();
    const anna = await entra(b, 'anna@esempio.it');
    // firma una sfida, ne presenta un'altra
    const a = await sfidaAccesso(); const z = await sfidaAccesso();
    expect((await client(b).post('/api/auth/passkey/accesso', { sfida: a.sfida, risposta: await firma(cred, z.opzioni, ORIGINE) })).status).toBe(400);
    // un sito che imita Quadro
    const s = await sfidaAccesso();
    expect((await client(b).post('/api/auth/passkey/accesso', { sfida: s.sfida, risposta: await firma(cred, s.opzioni, 'https://quadro-clinico.example') })).status).toBe(400);
    expect((await entraConPasskey(cred, { uv: false })).status).toBe(400);
    expect((await entraConPasskey(cred, { contatore: 10 })).status).toBe(200);
    expect((await entraConPasskey(cred, { contatore: 5 })).status).toBe(400);                 // copia della chiave?
    expect((await entraConPasskey(cred, { contatore: 20, userId: Buffer.from(anna.io.id).toString('base64url') })).status).toBe(400);   // contatore valido: conta solo l'utente
    const p = PasskeyMia.array().parse(await (await client(b, marco.cookie).get('/api/auth/passkey')).json())[0]!;
    await client(b, marco.cookie).del(`/api/auth/passkey/${p.id}`);
    expect((await entraConPasskey(cred)).status).toBe(400);
    expect(conta("SELECT COUNT(*) AS n FROM sessioni")).toBe(3);                               // 2 codici + 1 passkey riuscita
  });

  it('un account sospeso non entra nemmeno con la passkey', async () => {
    const { marco, cred } = await pronto();
    b.sqlite.prepare("UPDATE utenti SET stato = 'sospeso' WHERE id = ?").run(marco.io.id);
    expect((await entraConPasskey(cred)).status).toBe(400);
  });

  it('le sfide per entrare sono limitate per indirizzo IP', async () => {
    for (let i = 0; i < MAX_SFIDE_IP_ORA; i++) expect((await client(b).post('/api/auth/passkey/accesso/opzioni')).status).toBe(200);
    expect((await client(b).post('/api/auth/passkey/accesso/opzioni')).status).toBe(429);
  });
});
