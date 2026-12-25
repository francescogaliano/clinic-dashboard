/*
 * Il consenso della persona assistita (doc 19, blocco 1; 0035): la scheda nasce in bozza, i dati sanitari
 * entrano solo dopo un consenso con la sua prova; il codice va alla persona e mai a un familiare; nelle email
 * mai il nome della persona.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INFORMATIVA_ASSISTITO, INFORMATIVA_PER_SE, Persona, VERSIONI_DOCUMENTI, testoInformativa, testoPerSe } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });
afterEach(() => vi.unstubAllGlobals());

const V = INFORMATIVA_ASSISTITO.versione;
const PNG = 'data:image/png;base64,' + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array.from({ length: 40 }, (_, i) => i)));
const JPEG = (n: number) => 'data:image/jpeg;base64,' + btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, ...Array.from({ length: 40 }, (_, i) => (i * n) % 256)));
const PDF = (n: number) => 'data:application/pdf;base64,' + btoa(`%PDF-1.4\n% prova ${n}\n%%EOF`);

async function prepara(email = 'anna@esempio.it') {
  const u = await entraConConsensi(b, email);
  const c = client(b, u.cookie);
  const r = await c.post('/api/persone', { nome: 'Mario', cognome: 'Rossi', nato: '1940-05-01', senza_cf: true, base_giuridica: 'consenso_interessato',
    versione_documento: VERSIONI_DOCUMENTI.dati_salute, bozza: true });
  const p = Persona.parse(await r.json());
  return { c, u, p };
}
const conteggio = (sql: string, ...v: string[]) => (b.sqlite.prepare(sql).get(...v) as { n: number }).n;
const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, '0')).join('');

describe('scheda in bozza', () => {
  it('si scrive solo l’anagrafica: ogni dato sanitario è rifiutato', async () => {
    const { c, p } = await prepara();
    expect(p.stato).toBe('bozza');
    const P = `/api/persone/${p.id}`;
    for (const [percorso, corpo] of [
      [`${P}/eventi`, { tipo: 'visita', data: '2026-12-01', tit: 'Visita' }],
      [`${P}/farmaci`, { nome: 'Ramipril' }],
      [`${P}/agenda`, { tipo: 'visita', tit: 'Controllo', data: '2027-01-10' }],
      [`${P}/condizioni`, { nome: 'Pressione alta', area: 'cardio' }],
      [`${P}/misure`, { misure: [] }],
      [`${P}/medici`, { nome: 'Dott. Prova' }],
      [`${P}/presidi`, { nome: 'Occhiali' }],
    ] as [string, unknown][]) {
      const r = await c.post(percorso, corpo);
      expect([percorso, r.status]).toEqual([percorso, 403]);
    }
    expect((await c.carica(`${P}/documenti?nome=x.pdf`, new TextEncoder().encode('%PDF-1.4 x'))).status).toBe(403);
    /* anagrafica sì, allergie e sintesi no */
    expect((await c.patch(`${P}/profilo`, { indirizzo: 'Via Roma 1', mdb_nome: 'Dott. Bianchi' })).status).toBe(200);
    expect((await c.patch(`${P}/profilo`, { allergie: 'penicillina' })).status).toBe(403);
    expect(conteggio('SELECT COUNT(*) AS n FROM eventi WHERE persona_id = ?', p.id)).toBe(0);
  });
});

describe('1 · codice alla persona', () => {
  it('va alla sua email, mai a un familiare; confermato, la scheda è attiva e resta la prova', async () => {
    const { c, u, p } = await prepara();
    const base = { versione: V, autorizzati: [{ utente_id: u.io.id, ruolo: 'titolare' }], firmatario: 'persona' };
    expect((await c.post(`/api/persone/${p.id}/consenso/codice`, { ...base, email: 'anna@esempio.it' })).status).toBe(400);
    expect((await c.post(`/api/persone/${p.id}/consenso/codice`, { ...base, email: 'mario@esempio.it', versione: 'vecchia' })).status).toBe(400);
    expect((await c.post(`/api/persone/${p.id}/consenso/codice`, { ...base, email: 'mario@esempio.it', autorizzati: [{ utente_id: 'u_altro', ruolo: 'titolare' }] })).status).toBe(400);
    const r = await c.post(`/api/persone/${p.id}/consenso/codice`, { ...base, email: 'Mario@Esempio.it' });
    expect(r.status).toBe(200);
    const mail = b.posta.at(-1)!;
    expect(mail.a).toBe('mario@esempio.it');
    expect(`${mail.oggetto} ${mail.testo}`).not.toMatch(/Mario|Rossi/);
    const codice = /(\d{6})/.exec(mail.testo)![1]!;
    /* niente email in chiaro nel database */
    expect(conteggio("SELECT COUNT(*) AS n FROM consenso_codici WHERE dati LIKE '%mario@%' OR destinatario_hmac LIKE '%mario%'")).toBe(0);
    const sbagliato = codice === '000000' ? '111111' : '000000';
    expect((await c.post(`/api/persone/${p.id}/consenso/conferma`, { email: 'mario@esempio.it', codice: sbagliato })).status).toBe(400);
    expect((await c.post(`/api/persone/${p.id}/consenso/conferma`, { email: 'altro@esempio.it', codice })).status).toBe(400);
    const ok = await c.post(`/api/persone/${p.id}/consenso/conferma`, { email: 'mario@esempio.it', codice });
    expect(ok.status).toBe(201);
    const k = b.sqlite.prepare("SELECT * FROM consensi WHERE persona_id = ? AND prova <> ''").get(p.id) as Record<string, string>;
    expect(k).toMatchObject({ prova: 'otp_email', firmatario: 'persona', tipo: 'dati_salute', versione_documento: V, utente_id: u.io.id, revocato: null });
    expect(k.testo_sha256).toBe(await sha256(testoInformativa(false)));
    expect(k.destinatario_hmac).toHaveLength(64);
    expect(JSON.parse(k.autorizzati!)).toEqual([{ utente_id: u.io.id, ruolo: 'titolare' }]);
    expect(conteggio("SELECT COUNT(*) AS n FROM persone WHERE id = ? AND stato = 'attiva' AND consenso_id = ?", p.id, k.id!)).toBe(1);
    /* la ricevuta: alla persona, senza nome né dati sanitari */
    const ric = b.posta.at(-1)!;
    expect(ric.a).toBe('mario@esempio.it');
    expect(ric.testo).toContain(V);
    expect(`${ric.oggetto} ${ric.testo}`).not.toMatch(/Mario|Rossi/);
    /* il codice non si riusa */
    expect((await c.post(`/api/persone/${p.id}/consenso/conferma`, { email: 'mario@esempio.it', codice })).status).toBe(400);
    /* ora i dati sanitari entrano */
    expect((await c.post(`/api/persone/${p.id}/farmaci`, { nome: 'Ramipril' })).status).toBe(201);
    const g = (await (await c.get(`/api/persone/${p.id}/consenso`)).json()) as { stato: string; da_completare: boolean; prove: unknown[] };
    expect(g).toMatchObject({ stato: 'attiva', da_completare: false });
    expect(g.prove).toHaveLength(1);
  });

  it('la propria scheda: una spunta, nessuna email, e gli stessi diritti di prima (0067)', async () => {
    const u = await entraConConsensi(b, 'anna@esempio.it');
    const c = client(b, u.cookie);
    const p = Persona.parse(await (await c.post('/api/persone', { nome: 'Anna', cognome: 'Verdi', nato: '1980-01-01', senza_cf: true, relazione: 'io',
      base_giuridica: 'se_stesso', versione_documento: VERSIONI_DOCUMENTI.dati_salute, bozza: true })).json());
    /* finché non c'è la spunta: bozza, e nessun consenso registrato al posto suo */
    expect(conteggio("SELECT COUNT(*) AS n FROM persone WHERE id = ? AND stato = 'bozza' AND consenso_id IS NULL", p.id)).toBe(1);
    expect((await c.post(`/api/persone/${p.id}/farmaci`, { nome: 'Ramipril' })).status).toBe(403);
    const base = { versione: INFORMATIVA_PER_SE.versione, autorizzati: [{ utente_id: u.io.id, ruolo: 'titolare' }] }, via = `/api/persone/${p.id}/consenso/mio`, posta = b.posta.length;
    expect((await c.post(via, base)).status).toBe(400);
    expect((await c.post(via, { ...base, acconsento: false })).status).toBe(400);
    expect((await c.post(via, { ...base, acconsento: true, versione: V })).status).toBe(400);
    const r = await c.post(via, { ...base, acconsento: true });
    expect(r.status).toBe(201);
    const k = await r.json() as { id: string };
    expect(b.posta.length).toBe(posta);
    expect({ ...b.sqlite.prepare('SELECT prova, firmatario, identita, versione_documento, testo_sha256 AS sha FROM consensi WHERE id = ?').get(k.id) as object }).toEqual({ prova: 'account', firmatario: 'se_stesso', identita: 1, versione_documento: INFORMATIVA_PER_SE.versione, sha: await sha256(testoPerSe()) });
    expect((await c.post(via, { ...base, acconsento: true })).status).toBe(409);
    expect((await c.post(`/api/persone/${p.id}/consenso/${k.id}/documento`, { pdf: PDF(1) })).status).toBe(201);
    expect((await c.post(`/api/persone/${p.id}/farmaci`, { nome: 'Ramipril' })).status).toBe(201);
    expect(await (await c.get(`/api/persone/${p.id}/consenso`)).json()).toMatchObject({ stato: 'attiva', da_completare: false });
    /* può ancora cancellare tutto dalla pagina pubblica, con la sua email */
    expect((await client(b).post('/api/assistito/cancella/codice', { email: 'anna@esempio.it' })).status).toBe(200);
    expect(b.posta.length).toBe(posta + 1);
  });

  it('con la spunta non si attiva la scheda di un altro (0067)', async () => {
    const { c, u, p } = await prepara();
    b.sqlite.prepare("UPDATE parentele SET relazione = 'io' WHERE persona_id = ?").run(p.id);
    expect((await c.post(`/api/persone/${p.id}/consenso/mio`, { versione: V, acconsento: true, autorizzati: [{ utente_id: u.io.id, ruolo: 'titolare' }] })).status).toBe(403);
    expect(conteggio("SELECT COUNT(*) AS n FROM persone WHERE id = ? AND stato = 'bozza'", p.id)).toBe(1);
    expect(() => b.sqlite.prepare("INSERT INTO consensi (id, utente_id, persona_id, tipo, versione_documento, dato, prova, firmatario) VALUES ('kx', ?, ?, 'dati_salute', 'x', '2026-12-26', 'account', 'se_stesso')").run(u.io.id, p.id)).toThrow(/constraint failed/);
  });
});

describe('2 · firma col dito e 3 · modulo', () => {
  it('firma: serve la conferma che la persona era presente; restano firma e documento fra i documenti', async () => {
    const { c, u, p } = await prepara();
    const base = { versione: V, autorizzati: [{ utente_id: u.io.id, ruolo: 'titolare' }], firma: PNG, documento: JPEG(3) };
    expect((await c.post(`/api/persone/${p.id}/consenso/firma`, base)).status).toBe(400);
    expect((await c.post(`/api/persone/${p.id}/consenso/firma`, { ...base, firma: JPEG(5), controlli: { persona_presente: true } })).status).toBe(400); // la firma è un PNG
    const r = await c.post(`/api/persone/${p.id}/consenso/firma`, { ...base, controlli: { persona_presente: true, nome_letto: 'trovato' } });
    expect(r.status).toBe(201);
    const k = b.sqlite.prepare("SELECT * FROM consensi WHERE persona_id = ? AND prova = 'firma_grafica'").get(p.id) as Record<string, string>;
    const al = JSON.parse(k.allegati!) as string[];
    expect(al).toHaveLength(2);
    const righe = b.sqlite.prepare(`SELECT tipo_doc, chiave FROM allegati WHERE id IN (${al.map(() => '?').join(',')}) ORDER BY tipo_doc`).all(...al) as { tipo_doc: string; chiave: string }[];
    expect(righe.map((x) => x.tipo_doc)).toEqual(['consenso', 'documento_identita']);
    for (const x of righe) expect(await b.env.FILES.get(x.chiave)).not.toBeNull();
    /* i file di prova non si tolgono dai documenti */
    expect((await c.del(`/api/allegati/${al[0]}`)).status).toBe(409);
    expect(JSON.parse(k.controlli!)).toEqual({ persona_presente: true, nome_letto: 'trovato' });
    expect(conteggio("SELECT COUNT(*) AS n FROM persone WHERE id = ? AND stato = 'attiva'", p.id)).toBe(1);
    /* il PDF leggibile si aggiunge una volta sola */
    expect((await c.post(`/api/persone/${p.id}/consenso/${k.id}/documento`, { pdf: PDF(1) })).status).toBe(201);
    expect((await c.post(`/api/persone/${p.id}/consenso/${k.id}/documento`, { pdf: PDF(2) })).status).toBe(409);
    /* 17/12/2026: le prove (compreso il PDF) non stanno fra i documenti, non si cambiano e non si sostituiscono; si leggono ancora */
    const tutte = (b.sqlite.prepare("SELECT id FROM allegati WHERE persona_id = ? AND tipo_doc IN ('consenso', 'documento_identita')").all(p.id) as { id: string }[]).map((x) => x.id);
    expect(tutte).toHaveLength(3);
    expect(await (await c.get(`/api/persone/${p.id}/documenti`)).json()).toEqual([]);
    for (const id of tutte) {
      expect((await c.del(`/api/allegati/${id}`)).status).toBe(409);
      expect((await c.patch(`/api/allegati/${id}`, { etichetta: 'Altro' })).status).toBe(409);
      expect((await c.get(`/api/allegati/${id}`)).status).toBe(200);
    }
    /* un consenso informato caricato da chi assiste (per un intervento) è un documento come gli altri */
    const suo = (await (await c.carica(`/api/persone/${p.id}/documenti?nome=informato.pdf&tipo_doc=consenso&etichetta=Consenso+informato`, new TextEncoder().encode('%PDF-1.7\n%%EOF\n'))).json()) as { id: string };
    expect(((await (await c.get(`/api/persone/${p.id}/documenti`)).json()) as { id: string }[]).map((x) => x.id)).toEqual([suo.id]);
    expect((await c.del(`/api/allegati/${suo.id}`)).status).toBe(200);
  });

  it('modulo B: servono estremi e provvedimento; lo stesso file non vale per un’altra persona', async () => {
    const { c, u, p } = await prepara();
    const base = { versione: V, autorizzati: [{ utente_id: u.io.id, ruolo: 'titolare' }], modello: 'B', modulo: PDF(7), controlli: { firmato: true } };
    expect((await c.post(`/api/persone/${p.id}/consenso/modulo`, base)).status).toBe(400);
    expect((await c.post(`/api/persone/${p.id}/consenso/modulo`, { ...base, controlli: {}, estremi: 'Trib. Milano n. 123/2025', provvedimento: PDF(8) })).status).toBe(400);
    const r = await c.post(`/api/persone/${p.id}/consenso/modulo`, { ...base, estremi: 'Trib. Milano n. 123/2025', provvedimento: PDF(8) });
    expect(r.status).toBe(201);
    const k = b.sqlite.prepare("SELECT * FROM consensi WHERE persona_id = ? AND prova = 'modulo_caricato'").get(p.id) as Record<string, string>;
    expect(k).toMatchObject({ firmatario: 'rappresentante', tipo: 'rappresentanza', note: 'Trib. Milano n. 123/2025' });
    expect(k.documento_sha256).toHaveLength(64);
    /* un'altra persona, stesso modulo: rifiutato */
    const q = Persona.parse(await (await c.post('/api/persone', { nome: 'Luigi', cognome: 'Rossi', nato: '1941-05-01', senza_cf: true, base_giuridica: 'consenso_interessato',
      versione_documento: VERSIONI_DOCUMENTI.dati_salute, spazio_id: p.spazio_id, bozza: true })).json());
    expect((await c.post(`/api/persone/${q.id}/consenso/modulo`, { ...base, modello: 'A', modulo: PDF(7) })).status).toBe(400);
  });

  it('chi aiuta senza essere responsabile non raccoglie consensi', async () => {
    const { c, u, p } = await prepara();
    const luca = await entraConConsensi(b, 'luca@esempio.it');
    b.sqlite.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto) VALUES (?, ?, 'caregiver', ?)").run(p.spazio_id, luca.io.id, new Date().toISOString());
    const l = client(b, luca.cookie);
    expect((await l.post(`/api/persone/${p.id}/consenso/modulo`, { versione: V, autorizzati: [{ utente_id: luca.io.id, ruolo: 'caregiver' }], modello: 'A', modulo: PDF(9), controlli: { firmato: true } })).status).toBe(403);
    expect(u.io.id).toBeTruthy();
    void c;
  });

  it('il consenso dimostrativo non esiste in produzione', async () => {
    const { c, p } = await prepara();
    (b.env as { AMBIENTE: string }).AMBIENTE = 'prod';
    expect((await c.post(`/api/persone/${p.id}/consenso/dimostrativo`)).status).toBe(404);
  });
});
