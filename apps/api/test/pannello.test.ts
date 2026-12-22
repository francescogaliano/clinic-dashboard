/* Il pannello dell'amministratore: si apre a parte, si chiude da solo, si recupera senza passkey. Dati inventati. */
import { beforeEach, describe, expect, it } from 'vitest';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
const CHIAVE = 'emergenza-di-prova-lunga-abbastanza-1234';
beforeEach(() => { b = nuovoBanco(); b.env.AMMINISTRATORI = 'admin@esempio.it'; b.env.CHIAVE_EMERGENZA_PANNELLO = CHIAVE; });
const admin = async () => client(b, (await entraConConsensi(b, 'admin@esempio.it')).cookie);

describe('pannello', () => {
  it('chi non amministra non lo vede nemmeno: 404 ovunque', async () => {
    const c = client(b, (await entraConConsensi(b, 'anna@esempio.it')).cookie);
    for (const r of [await c.get('/api/pannello/stato'), await c.get('/api/pannello/panoramica'), await c.post('/api/pannello/apri', { emergenza: CHIAVE })]) expect(r.status).toBe(404);
  });

  it('chiuso finché non si apre; la chiave d’emergenza lo apre e avvisa per email', async () => {
    const c = await admin();
    expect((await c.get('/api/pannello/panoramica')).status).toBe(401);
    expect(await (await c.get('/api/pannello/stato')).json()).toMatchObject({ aperto: false, codici_rimasti: 0, emergenza_impostata: true });
    expect((await c.post('/api/pannello/apri', { emergenza: 'sbagliata' })).status).toBe(403);
    expect((await c.post('/api/pannello/apri', { emergenza: CHIAVE })).status).toBe(200);
    expect(b.posta.some((m) => m.oggetto.includes('chiave d’emergenza'))).toBe(true);
    const p = await (await c.get('/api/pannello/panoramica')).json() as { uso: { utenti: number }; servizio: { errori_ieri: number } };
    expect(p.uso.utenti).toBe(1);
    expect(p.servizio.errori_ieri).toBe(0);
  });

  it('dieci codici di recupero, una volta sola ciascuno; i vecchi non valgono più', async () => {
    const c = await admin();
    await c.post('/api/pannello/apri', { emergenza: CHIAVE });
    const { codici } = await (await c.post('/api/pannello/codici', {})).json() as { codici: string[] };
    expect(codici).toHaveLength(10);
    expect(codici[0]).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(JSON.stringify(b.sqlite.prepare('SELECT * FROM codici_recupero').all())).not.toContain(codici[0]!.replace(/-/g, ''));
    await c.post('/api/pannello/chiudi', {});
    expect((await c.get('/api/pannello/panoramica')).status).toBe(401);
    expect((await c.post('/api/pannello/apri', { codice: codici[0]!.toLowerCase() })).status).toBe(200);
    await c.post('/api/pannello/chiudi', {});
    expect((await c.post('/api/pannello/apri', { codice: codici[0] })).status).toBe(403);
    expect(await (await c.get('/api/pannello/stato')).json()).toMatchObject({ codici_rimasti: 9 });
  });

  it('dopo 30 minuti senza usarlo si chiude', async () => {
    const c = await admin();
    await c.post('/api/pannello/apri', { emergenza: CHIAVE });
    b.sqlite.prepare('UPDATE pannello_aperture SET ultimo = ?').run(new Date(Date.now() - 31 * 60_000).toISOString());
    expect((await c.get('/api/pannello/panoramica')).status).toBe(401);
  });

  it('cinque tentativi sbagliati in un’ora bastano: poi 429, anche con la chiave giusta', async () => {
    const c = await admin();
    for (let i = 0; i < 5; i++) expect((await c.post('/api/pannello/apri', { codice: 'AAAA-BBBB-CCCC' })).status).toBe(403);
    expect((await c.post('/api/pannello/apri', { emergenza: CHIAVE })).status).toBe(429);
  });

  it('senza chiave d’emergenza impostata, quella strada non esiste', async () => {
    b.env.CHIAVE_EMERGENZA_PANNELLO = undefined;
    const c = await admin();
    expect((await c.post('/api/pannello/apri', { emergenza: '' })).status).toBe(403);
  });
});

describe('pannello: utenti e service desk', () => {
  it('utenti: email mascherate nell’elenco, intere nel dettaglio; mai le schede; ogni apertura nel registro', async () => {
    const c = await admin();
    await entraConConsensi(b, 'marco.rossi@esempio.it');
    await c.post('/api/pannello/apri', { emergenza: CHIAVE });
    const l = await (await c.get('/api/pannello/utenti')).json() as { conti: Record<string, number>; utenti: { id: string; email: string; schede: number }[] };
    expect(l.conti.tutti).toBe(2);
    /* ogni filtro, con e senza ricerca: risponde, e dà quanti dice il conto */
    b.sqlite.exec("UPDATE utenti SET stato = 'sospeso' WHERE email = 'marco.rossi@esempio.it'");
    for (const [f, quanti] of [['tutti', 2], ['attivi', 1], ['fermi', 0], ['sospesi', 1]] as const) for (const q of ['', 'marco']) {
      const r = await c.get(`/api/pannello/utenti?filtro=${f}&q=${q}`);
      expect([f, q, r.status]).toEqual([f, q, 200]);
      const x = await r.json() as typeof l;
      if (!q) { expect([f, x.utenti.length]).toEqual([f, quanti]); expect(x.conti[f]).toBe(quanti); }
    }
    b.sqlite.exec("UPDATE utenti SET stato = 'attivo'");
    const marco = l.utenti.find((u) => u.email.startsWith('marco'))!;
    expect(marco.email).toBe('marco.ro@…');
    const det = await (await c.get(`/api/pannello/utenti/${marco.id}`)).json() as Record<string, unknown>;
    expect(det).toMatchObject({ email: 'marco.rossi@esempio.it', sei_tu: false });
    expect(JSON.stringify(det)).not.toMatch(/persona|nome_persona|eventi/);
    expect(b.sqlite.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE risorsa = ? AND azione = 'lettura'").get(`utenti/${marco.id}`)).toEqual({ n: 1 });
  });

  it('sospendere chiude le sessioni e impedisce di entrare; non si sospende se stessi', async () => {
    const c = await admin();
    const m = await entraConConsensi(b, 'marco@esempio.it');
    const cm = client(b, m.cookie);
    expect((await cm.get('/api/auth/io')).status).toBe(200);
    await c.post('/api/pannello/apri', { emergenza: CHIAVE });
    const io = await (await c.get('/api/auth/io')).json() as { id: string };
    expect((await c.post(`/api/pannello/utenti/${io.id}/stato`, { stato: 'sospeso' })).status).toBe(400);
    const id = (b.sqlite.prepare("SELECT id FROM utenti WHERE email = 'marco@esempio.it'").get() as { id: string }).id;
    expect((await c.post(`/api/pannello/utenti/${id}/stato`, { stato: 'sospeso' })).status).toBe(200);
    expect((await cm.get('/api/auth/io')).status).toBe(401);
  });

  it('service desk: l’utente segnala, l’amministratore riceve un avviso senza il testo, risponde e chiude', async () => {
    const c = await admin();
    const u = client(b, (await entraConConsensi(b, 'laura@esempio.it')).cookie);
    expect((await u.post('/api/segnalazioni', { tipo: 'problema', testo: 'Non riesco a caricare il PDF', dove: '#/documenti?x=1', dispositivo: 'iPhone' })).status).toBe(201);
    expect((await u.post('/api/segnalazioni', { tipo: 'diritti', testo: 'Vorrei cancellare il mio account' })).status).toBe(201);
    const avviso = b.posta.find((m) => m.oggetto.includes('un problema dal service desk'))!;
    expect(avviso.testo).not.toContain('PDF');
    expect((await u.get('/api/pannello/segnalazioni')).status).toBe(404);
    await c.post('/api/pannello/apri', { emergenza: CHIAVE });
    const l = await (await c.get('/api/pannello/segnalazioni')).json() as { id: string; tipo: string; scadenza: string | null; dove: string }[];
    expect(l.map((x) => x.tipo)).toEqual(['diritti', 'problema']);
    expect(l[0]!.scadenza).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(l[1]!.dove).toBe('#/documenti');
    const r = await (await c.patch(`/api/pannello/segnalazioni/${l[1]!.id}`, { risposta: 'Prova a ricaricare la pagina', invia: true })).json() as { stato: string };
    expect(r.stato).toBe('in_attesa');
    expect(b.posta.some((m) => m.a === 'laura@esempio.it' && m.testo.includes('Prova a ricaricare'))).toBe(true);
    expect((await (await c.patch(`/api/pannello/segnalazioni/${l[1]!.id}`, { stato: 'chiusa' })).json() as { chiusa: string | null }).chiusa).not.toBeNull();
  });

  it('il database rifiuta una richiesta sui diritti senza scadenza e una chiusa senza data', () => {
    const prova = (sql: string) => { try { b.sqlite.prepare(sql).run(); return 'ok'; } catch (e) { return String(e); } };
    expect(prova("INSERT INTO segnalazioni (id, creato, email, fonte, tipo, testo) VALUES ('s1', 'x', 'a@b.it', 'app', 'diritti', 'testo')")).toMatch(/constraint failed/i);
    expect(prova("INSERT INTO segnalazioni (id, creato, email, fonte, tipo, testo, stato) VALUES ('s2', 'x', 'a@b.it', 'app', 'idea', 'testo', 'chiusa')")).toMatch(/constraint failed/i);
  });
});
