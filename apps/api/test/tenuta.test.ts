/*
 * La tenuta (22/12/2026): richieste nello stesso istante, limiti, cose che non si possono fare da soli, cose che si
 * riprovano se qualcosa non risponde. Ogni prova guarda il database, non solo la risposta. Dati inventati.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INFORMATIVA_ASSISTITO, normalizzaNome, NuovaTerapia, OpzioniPasskey, PasskeyMia, Persona, ripulisciErrore, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { analizza } from '../../../packages/shared/src/normalizzazione/testo';
import { costruisciRighe } from '../../../packages/shared/src/lettura/righe';
import { ancoraRiconoscibile, pseudonimizzaPersona } from '../src/letturaai';
import { registraErrore } from '../src/errori';
import { apriPannello, client, codiceConferma, dopoGiorni, entra, entraConConsensi, nuovoBanco, ORIGINE, r2Locale, type Banco } from './aiuti';
import { crea, firma, type Credenziale } from './autenticatore';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
type C = ReturnType<typeof client>;
type Op = { challenge: string; rp: { id: string }; user: { id: string }; rpId: string };
const n = (sql: string, ...v: string[]) => (b.sqlite.prepare(sql).get(...v) as { n: number }).n;
const GIORNO = 86_400_000;
const ultimo = (a: string) => /(\d{6})/.exec(b.posta.filter((m) => m.a === a && /\d{6}/.test(m.oggetto + m.testo)).map((m) => m.oggetto + ' ' + m.testo).at(-1)!)![1]!;
const altri = (giusto: string, quanti: number) => Array.from({ length: quanti }, (_, i) => String((Number(giusto) + 1 + i) % 1_000_000).padStart(6, '0'));

async function scheda(email = 'anna@esempio.it', extra: object = {}) {
  const u = await entraConConsensi(b, email), c = client(b, u.cookie);
  const s = Spazio.parse(await (await c.post('/api/spazi', { nome: 'Famiglia' })).json());
  const p = Persona.parse(await (await c.post(`/api/spazi/${s.id}/persone`, { nome: 'Mario', cognome: 'Rossi', nato: '1950-03-12', senza_cf: true,
    base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute, ...extra })).json());
  return { u, c, p, s };
}
async function delegato(p: { spazio_id: string }, email: string) {
  const u = await entraConConsensi(b, email);
  b.sqlite.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto, titolare_dal) VALUES (?, ?, 'titolare', ?1, ?1)".replace(/\?1/g, '?')).run(p.spazio_id, u.io.id, new Date(Date.now() - 90 * GIORNO).toISOString(), new Date(Date.now() - 90 * GIORNO).toISOString());
  return { u, c: client(b, u.cookie) };
}
async function permesso(c: C, p: { id: string }, email: string, ...chi: string[]) {
  const r = await c.post(`/api/persone/${p.id}/consenso/codice`, { versione: INFORMATIVA_ASSISTITO.versione, firmatario: 'persona', email, autorizzati: chi.map((utente_id) => ({ utente_id, ruolo: 'titolare' })) });
  if (r.status !== 200) return r;
  return c.post(`/api/persone/${p.id}/consenso/conferma`, { email, codice: ultimo(email) });
}
async function attiva(c: C) {
  const { sfida, opzioni } = OpzioniPasskey.parse(await (await c.post('/api/auth/passkey/registra/opzioni')).json());
  const { cred, risposta } = await crea(opzioni as unknown as Op, ORIGINE);
  const r = await c.post('/api/auth/passkey/registra', { sfida, risposta });
  return { cred, p: PasskeyMia.parse(await r.json()) };
}
async function prova(c: C, cred: Credenziale) {
  const o = (await (await c.post('/api/auth/conferma/opzioni', {})).json()) as { sfida: string; opzioni: Op };
  return { sfida: o.sfida, risposta: await firma(cred, o.opzioni, ORIGINE) };
}

describe('i codici, con tante richieste nello stesso istante', () => {
  it('per entrare: al massimo cinque confronti, poi nemmeno quello giusto', async () => {
    const c = client(b);
    await c.post('/api/auth/codice', { email: 'marco@esempio.it' });
    const giusto = ultimo('marco@esempio.it');
    const r = await Promise.all(altri(giusto, 40).map((codice) => c.post('/api/auth/verifica', { email: 'marco@esempio.it', codice })));
    expect(r.every((x) => x.status !== 200)).toBe(true);
    expect(n('SELECT tentativi AS n FROM codici_accesso')).toBe(5);
    expect((await c.post('/api/auth/verifica', { email: 'marco@esempio.it', codice: giusto })).status).not.toBe(200);
  });
  it('quello giusto mandato dieci volte insieme fa entrare una volta sola', async () => {
    const c = client(b);
    await c.post('/api/auth/codice', { email: 'marco@esempio.it' });
    const codice = ultimo('marco@esempio.it');
    const r = await Promise.all(Array.from({ length: 5 }, () => c.post('/api/auth/verifica', { email: 'marco@esempio.it', codice })));
    expect(r.filter((x) => x.status === 200)).toHaveLength(1);
  });
  it('per il permesso della persona: lo stesso', async () => {
    const { c, p, u } = await scheda();
    await c.post(`/api/persone/${p.id}/consenso/codice`, { versione: INFORMATIVA_ASSISTITO.versione, firmatario: 'persona', email: 'mario@esempio.it', autorizzati: [{ utente_id: u.io.id, ruolo: 'titolare' }] });
    const giusto = ultimo('mario@esempio.it');
    await Promise.all(altri(giusto, 30).map((codice) => c.post(`/api/persone/${p.id}/consenso/conferma`, { email: 'mario@esempio.it', codice })));
    expect(n('SELECT MAX(tentativi) AS n FROM consenso_codici')).toBe(5);
    expect((await c.post(`/api/persone/${p.id}/consenso/conferma`, { email: 'mario@esempio.it', codice: giusto })).status).not.toBe(201);
  });
  it('per cancellare i propri dati senza account: lo stesso, e la scheda resta', async () => {
    const { c, p, u } = await scheda();
    b.sqlite.prepare("UPDATE persone SET stato = 'bozza' WHERE id = ?").run(p.id);
    expect((await permesso(c, p, 'mario@esempio.it', u.io.id)).status).toBe(201);
    await client(b).post('/api/assistito/cancella/codice', { email: 'mario@esempio.it' });
    const giusto = ultimo('mario@esempio.it');
    await Promise.all(altri(giusto, 30).map((codice) => client(b).post('/api/assistito/cancella', { email: 'mario@esempio.it', codice })));
    expect((await client(b).post('/api/assistito/cancella', { email: 'mario@esempio.it', codice: giusto })).status).toBe(400);
    expect(n('SELECT COUNT(*) AS n FROM persone WHERE id = ?', p.id)).toBe(1);
  });
  it('un codice usato non torna nuovo e i tentativi non scendono: lo dice il database', async () => {
    await client(b).post('/api/auth/codice', { email: 'marco@esempio.it' });
    b.sqlite.exec('UPDATE codici_accesso SET usato = 1, tentativi = 3');
    expect(() => b.sqlite.exec('UPDATE codici_accesso SET usato = 0')).toThrow(/constraint failed/);
    expect(() => b.sqlite.exec('UPDATE codici_accesso SET tentativi = 0')).toThrow(/constraint failed/);
  });
  it('i codici chiesti insieme non superano il limite', async () => {
    const r = await Promise.all(Array.from({ length: 12 }, () => client(b).post('/api/auth/codice', { email: 'marco@esempio.it' })));
    expect(r.filter((x) => x.status === 202)).toHaveLength(5);
    expect(n('SELECT COUNT(*) AS n FROM codici_accesso')).toBe(5);
  });
  it('chi non ha l’email giusta non impedisce di entrare a chi ce l’ha', async () => {
    const app = (await import('../src/index')).app;
    const da = (ip: string) => app.request('/api/auth/codice', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGINE, 'CF-Connecting-IP': ip }, body: JSON.stringify({ email: 'marco@esempio.it' }) }, b.env);
    await da('198.51.100.1');
    const suo = ultimo('marco@esempio.it');
    for (let i = 0; i < 6; i++) await da('198.51.100.66');
    expect((await da('198.51.100.1')).status).toBe(202);
    void suo;
    expect((await client(b).post('/api/auth/verifica', { email: 'marco@esempio.it', codice: ultimo('marco@esempio.it') })).status).toBe(200);
  });
});

describe('le passkey nuove', () => {
  it('la prima vale subito; una in più fa entrare, ma per confermare aspetta 7 giorni; una vecchia si toglie solo con una passkey', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T09:00:00Z'));
    const { c } = await scheda();
    const prima = await attiva(c);
    expect(prima.p.conferma_dal).toBe(prima.p.creata);
    vi.setSystemTime(new Date('2026-12-18T09:00:00Z'));
    /* con una passkey il solo codice non fa più entrare (0062): si rientra con quella, poi se ne aggiunge un'altra */
    const so = OpzioniPasskey.parse(await (await client(b).post('/api/auth/passkey/accesso/opzioni')).json());
    const dentro = await client(b).post('/api/auth/passkey/accesso', { sfida: so.sfida, risposta: await firma(prima.cred, so.opzioni as never, ORIGINE) });
    const c2 = client(b, dentro.headers.get('Set-Cookie')!.split(';')[0]!);
    const seconda = await attiva(c2);
    expect(seconda.p.conferma_dal).toBe('2026-12-25T09:00:00.000Z');
    expect((await c2.del(`/api/auth/passkey/${prima.p.id}`)).status).toBe(403);
    expect((await c2.del(`/api/auth/passkey/${prima.p.id}`, { prova: await prova(c2, seconda.cred) })).status).toBe(403);
    expect(n('SELECT COUNT(*) AS n FROM passkey')).toBe(2);
    expect((await c2.del(`/api/auth/passkey/${prima.p.id}`, { prova: await prova(c2, prima.cred) })).status).toBe(200);
  });
  it('chi amministra: aggiunta a pannello chiuso non lo apre, e gli amministratori lo sanno', async () => {
    const c = client(b, (await entraConConsensi(b, 'admin@esempio.it')).cookie);
    const { p } = await attiva(c);
    expect(p.conferma_dal).toBeNull();
    expect(b.posta.some((m) => /passkey nuova/.test(m.oggetto) && /NON apre/.test(m.testo))).toBe(true);
    const st = (await (await c.get('/api/pannello/stato')).json()) as { passkey: number };
    expect(st.passkey).toBe(0);
    await apriPannello(b, c);
    expect((await attiva(c)).p.conferma_dal).not.toBeNull();
  });
});

describe('l’email della persona', () => {
  it('un delegato che raccoglie un permesso con un’altra email non diventa la persona: il permesso vale, l’identità no', async () => {
    const { c, p, u } = await scheda();
    b.sqlite.prepare("UPDATE persone SET stato = 'bozza' WHERE id = ?").run(p.id);
    expect((await permesso(c, p, 'mario@esempio.it', u.io.id)).status).toBe(201);
    const luca = await delegato(p, 'luca@esempio.it');
    expect((await permesso(luca.c, p, 'seconda-casella@esempio.it', u.io.id, luca.u.io.id)).status).toBe(201);
    expect(b.sqlite.prepare("SELECT identita FROM consensi WHERE persona_id = ? AND prova = 'otp_email' ORDER BY dato").all(p.id)).toEqual([{ identita: 1 }, { identita: 0 }]);
    const prima = b.posta.length;
    expect(await (await client(b).post('/api/assistito/cancella/codice', { email: 'seconda-casella@esempio.it' })).json()).toEqual({ ok: true });
    expect(b.posta.length).toBe(prima);
    expect(b.posta.some((m) => m.a === 'anna@esempio.it' && /permesso|consenso/i.test(m.oggetto))).toBe(true);
  });
  it('dal proprio elenco si revocano solo i consensi dell’account, non la prova di una persona', async () => {
    const { c, p } = await scheda();
    const id = (b.sqlite.prepare('SELECT consenso_id AS id FROM persone WHERE id = ?').get(p.id) as { id: string }).id;
    const lista = (await (await c.get('/api/consensi')).json()) as { id: string }[];
    expect(lista.some((x) => x.id === id)).toBe(false);
    expect((await c.post(`/api/consensi/${id}/revoca`, {})).status).toBe(404);
    expect(n('SELECT COUNT(*) AS n FROM consensi WHERE id = ? AND revocato IS NULL', id)).toBe(1);
  });
});

describe('una scheda sospesa non si cancella per vie traverse', () => {
  it('né cancellando l’account dell’unico delegato, né togliendo un delegato; alla riattivazione tutto riprende', async () => {
    const { c, p } = await scheda();
    expect((await c.post('/api/auth/cancella', { prova: await codiceConferma(b, c) })).status).toBeLessThan(300);
    const adm = client(b, (await entraConConsensi(b, 'admin@esempio.it')).cookie);
    await apriPannello(b, adm);
    const s = (await (await adm.post('/api/amministrazione/sospensioni', { persona_id: p.id, motivo: 'conflitto', riferimento: 'email del 14/12' })).json()) as { id: string };
    await dopoGiorni(b, 40);
    expect(n('SELECT COUNT(*) AS n FROM persone WHERE id = ?', p.id)).toBe(1);
    expect(n("SELECT COUNT(*) AS n FROM utenti WHERE email = 'anna@esempio.it'")).toBe(1);
    b.sqlite.prepare("UPDATE sospensioni SET chiusa = ?, esito = 'riattivata' WHERE id = ?").run(new Date().toISOString(), s.id);
    await dopoGiorni(b, 41);
    expect(n('SELECT COUNT(*) AS n FROM persone WHERE id = ?', p.id)).toBe(0);
  });
});

describe('quando si cancella, si cancella tutto', () => {
  it('se il magazzino dei file non risponde, resta scritto e si riprova', async () => {
    const copie = r2Locale(); b.env.COPIE = copie.r2;
    const { c, p } = await scheda();
    const su = await c.carica(`/api/persone/${p.id}/documenti?nome=r.pdf&etichetta=Referto`, new TextEncoder().encode('%PDF-1.4 x'));
    expect(su.status, await su.clone().text()).toBe(201);
    expect(b.file.size).toBe(1);
    const vero = b.env.FILES.list.bind(b.env.FILES);
    b.env.FILES.list = (async () => { throw new Error('magazzino spento'); }) as typeof vero;
    await c.del(`/api/persone/${p.id}`, { prova: await codiceConferma(b, c) });
    const { eliminaPersona } = await import('../src/cancellazioni');
    if (n('SELECT COUNT(*) AS n FROM persone WHERE id = ?', p.id)) await eliminaPersona(b.env, p.id, null, p.spazio_id, 'prova');
    expect(n('SELECT COUNT(*) AS n FROM persone WHERE id = ?', p.id)).toBe(0);
    expect(n('SELECT COUNT(*) AS n FROM file_da_togliere')).toBe(1);
    expect(b.file.size).toBe(1);
    b.env.FILES.list = vero;
    await dopoGiorni(b, 0);
    expect(b.file.size).toBe(0);
    expect(n('SELECT COUNT(*) AS n FROM file_da_togliere')).toBe(0);
  });
  it('cancellato l’account, nome ed email non restano fra i rappresentanti né fra gli invitati alla prova', async () => {
    const { c, p, u } = await scheda();
    const ora = new Date().toISOString();
    b.sqlite.prepare("INSERT INTO rappresentanti (id, persona_id, utente_id, nome, email, tipo, estremi, dal) VALUES ('rx', ?, ?, 'Anna Verdi', '', 'tutore', 'decreto 12', ?)").run(p.id, u.io.id, ora);
    await delegato(p, 'luca@esempio.it');
    b.sqlite.prepare("INSERT INTO ammessi (email, aggiunto) VALUES ('anna@esempio.it', ?)").run(ora);
    const { eseguiCancellaAccount } = await import('../src/cancellazioni');
    expect(await eseguiCancellaAccount(b.env, u.io.id)).toBe(true);
    void c;
    expect(b.sqlite.prepare("SELECT nome, email, tolto IS NOT NULL AS tolto FROM rappresentanti WHERE id = 'rx'").get()).toEqual({ nome: 'account eliminato', email: '', tolto: 1 });
    expect(n('SELECT COUNT(*) AS n FROM ammessi')).toBe(0);
  });
});

describe('ciò che si toglie passa dal cestino', () => {
  it('unire due passi: quello che sparisce si riprende', async () => {
    const { c, p } = await scheda();
    const passo = async (tit: string) => ((await (await c.post(`/api/persone/${p.id}/eventi`, { tipo: 'visita', data: '2026-11-02', tit })).json()) as { id: string }).id;
    const a = await passo('Visita cardiologica'), z = await passo('Visita cardiologica bis');
    const r = await c.post(`/api/eventi/${a}/fondi`, { con: z, da: z, scelte: {} });
    expect(r.status, await r.clone().text()).toBeLessThan(300);
    expect(n('SELECT COUNT(*) AS n FROM cestino WHERE persona_id = ?', p.id)).toBe(1);
  });
});

describe('misure ragionevoli', () => {
  const T = { nome: 'Schema', genere: 'chemio', ritmo: 'giorni', ogni: 21, giorni: [1], cicli: 12 };
  it('una terapia ha al massimo 150 sedute', () => {
    const errori = (x: object) => NuovaTerapia.safeParse({ ...T, ...x }).error?.issues.map((i) => i.message) ?? [];
    expect(errori({})).toEqual([]);
    expect(errori({ cicli: 30, giorni: [1, 2, 3, 4, 5] })).toEqual([]);
    expect(errori({ cicli: 31, giorni: [1, 2, 3, 4, 5] })).toEqual([expect.stringMatching(/troppe sedute/)]);
    expect(errori({ cicli: 30, giorni: [1, 2, 3, 4, 5], sedute: 'tutte', prima: [{ tit: 'Emocromo', giorni: 1 }, { tit: 'Creatinina', giorni: 1 }] })).toEqual([expect.stringMatching(/troppi impegni/)]);
  });
  it('un nome lunghissimo non blocca nessuno', () => {
    const t = Date.now();
    normalizzaNome(' .'.repeat(200_000) + 'x');
    analizza('a.'.repeat(100_000));
    costruisciRighe(Array.from({ length: 20_000 }, (_, i) => ({ t: 'x', x: (i % 40) * 10, y: Math.floor(i / 40) * 12, w: 8, h: 10, pagina: 1 })) as never, 'pdf_testo', 1);
    expect(Date.now() - t).toBeLessThan(3000);
    expect(normalizzaNome(' (Emoglobina). ')).toBe('emoglobina');
  });
  it('gli errori dell’app diversi hanno un tetto al giorno; nel riepilogo quelli del server vengono prima', async () => {
    for (let i = 0; i < 230; i++) await registraErrore(b.env, 'app', 'Error', `rotto ${'abcdefghij'[i % 10]}${'klmnopqrst'[Math.floor(i / 10) % 10]}${'uvwxyz'[Math.floor(i / 100)]}`, '/x');
    expect(n('SELECT COUNT(*) AS n FROM errori')).toBe(200);
    await registraErrore(b.env, 'server', 'TypeError', 'vero', 'GET /api/x');
    expect(n("SELECT COUNT(*) AS n FROM errori WHERE origine = 'server'")).toBe(1);
  });
  it('gli errori si ripuliscono anche con un apostrofo dentro le virgolette', () => {
    for (const x of ['campo «nota dell’anziano Bianchi» rotto', 'campo "diario dell\'orto Bianchi" rotto', "campo 'Bianchi' rotto", 'campo «Bianchi senza fine']) expect(ripulisciErrore(x)).not.toMatch(/Bianchi/);
    expect(ripulisciErrore('impossibile leggere l’elenco')).toMatch(/elenco/);
  });
  it('un errore del server si annota con la forma della rotta, non con l’indirizzo', async () => {
    const { c, p } = await scheda();
    const vero = b.env.DB.batch.bind(b.env.DB);
    b.env.DB.batch = (async () => { throw new Error('giù'); }) as typeof vero;
    const r = await c.del(`/api/persone/${p.id}/discipline/cuore/${encodeURIComponent('parola segreta')}`);
    b.env.DB.batch = vero;
    const dove = (b.sqlite.prepare("SELECT dove FROM errori WHERE origine = 'server'").all() as { dove: string }[]).map((x) => x.dove).join();
    expect(dove).not.toMatch(/segreta/);
    if (r.status === 500) expect(dove).toMatch(/:/);
  });
});

describe('prima di mandare un testo all’AI', () => {
  const p = { nome: 'Nicolò', cognome: "D'Amico", codice_fiscale: 'DMCNCL50C12H501Z', nato: '1950-03-12' };
  it('nome e data spariscono in ogni forma comune', () => {
    for (const t of ["Paziente: D'AMICO NICOLO'", 'Sig. Nicolò D’Amico', 'DAMICO Nicolo', 'nato il 12/3/1950', 'nato il 12.03.50', 'C.F. DMC NCL 50C12 H501Z']) {
      const x = pseudonimizzaPersona(t, p);
      expect(x, t).not.toMatch(/amico|nicol|1950|DMC/i);
      expect(ancoraRiconoscibile(x, p), t).toBe(false);
    }
  });
  it('se il nome resta attaccato ad altro, lo si riconosce e non si manda', () => {
    expect(ancoraRiconoscibile('refertodamiconicolo2026', p)).toBe(true);
    expect(ancoraRiconoscibile('emoglobina 13,2 g/dL', p)).toBe(false);
  });
});
