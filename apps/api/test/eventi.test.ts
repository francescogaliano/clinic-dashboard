import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { AREE_BASE, Allegato, Evento, InvitoCreato, MAX_BYTE_ALLEGATO, Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, dopoGiorni, entra, entraConConsensi, nuovoBanco, type Banco, type Utente } from './aiuti';

/* senza codice fiscale: una data diversa per ogni persona, cosi' non sono doppioni */
let nNascita = 0;
const unaData = () => `19${String(20 + (++nNascita % 70))}-03-12`;
let b: Banco;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T09:00:00Z'));
  b = nuovoBanco();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/* ------------------------------------------------------------ preparazione */
async function personaDi(u: Utente, nomeSpazio = 'Famiglia Bianchi'): Promise<{ spazio: Spazio; persona: Persona }> {
  const c = client(b, u.cookie);
  const spazio = Spazio.parse(await (await c.post('/api/spazi', { nome: nomeSpazio })).json());
  const persona = Persona.parse(await (await c.post(`/api/spazi/${spazio.id}/persone`, {
    nome: 'Giulio', cognome: 'Bianchi', nato: unaData(), senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute,
  })).json());
  return { spazio, persona };
}
async function nuovoEvento(u: Utente, personaId: string, extra: Record<string, unknown> = {}): Promise<Evento> {
  const r = await client(b, u.cookie).post(`/api/persone/${personaId}/eventi`, { data: '2026-11-20', tipo: 'visita', tit: 'Visita cardiologica', aree: ['cardio'], ...extra });
  expect(r.status).toBe(201);
  return Evento.parse(await r.json());
}
async function invita(tit: Utente, spazio: Spazio, email: string, ruolo: 'caregiver' | 'lettore'): Promise<Utente> {
  const { link } = InvitoCreato.parse(await (await client(b, tit.cookie).post(`/api/spazi/${spazio.id}/inviti`, { email, ruolo })).json());
  const u = await entraConConsensi(b, email);
  expect((await client(b, u.cookie).post('/api/inviti/accetta', { token: link.split('#')[1] })).status).toBe(200);
  return u;
}

/* file d'esempio, inventati: contano solo i primi byte */
const PDF = new TextEncoder().encode('%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);
const ESEGUIBILE = new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0]); // «MZ»: un .exe di Windows
async function sha(b: Uint8Array) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/* ===================================================================== aree */
describe('aree di partenza', () => {
  it('ogni nuova persona nasce con le 14 aree', async () => {
    const { persona } = await personaDi(await entraConConsensi(b, 'anna@esempio.it'));
    const n = b.sqlite.prepare('SELECT COUNT(*) AS n FROM aree WHERE persona_id = ?').get(persona.id) as { n: number };
    expect(n.n).toBe(AREE_BASE.length);
  });

  it('la migrazione 0004 da le stesse aree alle persone gia esistenti', () => {
    const dir = new URL('../../../db/migrations/', import.meta.url);
    const file = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON;');
    for (const f of file.filter((f) => f < '0004')) db.exec(readFileSync(new URL(f, dir), 'utf8'));
    db.exec(`INSERT INTO utenti VALUES ('u','a@esempio.it','','attivo','t',NULL);
             INSERT INTO spazi VALUES ('s','S','t','u');
             INSERT INTO persone (id, spazio_id, nome, creato, modificato) VALUES ('p','s','X','t','t');`);
    db.exec(readFileSync(new URL(file.find((f) => f.startsWith('0004'))!, dir), 'utf8'));
    const aree = db.prepare('SELECT id, nome, colore, gruppo FROM aree WHERE persona_id = ? ORDER BY ordine').all('p').map((r) => ({ ...r }));
    expect(aree).toEqual(AREE_BASE.map((a) => ({ ...a })));
  });
});

/* =================================================================== eventi */
describe('eventi', () => {
  it('si crea e si rilegge, con le sue aree, e la lettura finisce nel registro', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { persona } = await personaDi(anna);
    const ev = await nuovoEvento(anna, persona.id, { aree: ['cardio', 'generale'], testo: 'Pressione nella norma.' });
    const lista = Evento.array().parse(await (await client(b, anna.cookie).get(`/api/persone/${persona.id}/eventi`)).json());
    expect(lista).toEqual([ev]);
    expect(ev.aree).toEqual(['cardio', 'generale']);
    const voce = b.sqlite.prepare("SELECT risorsa FROM registro_accessi WHERE azione = 'lettura' ORDER BY quando DESC LIMIT 1").get();
    expect(voce).toEqual({ risorsa: `persone/${persona.id}/eventi` });
  });

  it('un evento e\' gia\' successo: nel futuro no, ne\' creandolo ne\' cambiandogli la data (il giorno e\' quello italiano)', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { persona } = await personaDi(anna);
    const c = client(b, anna.cookie);
    const r = await c.post(`/api/persone/${persona.id}/eventi`, { data: '2027-01-29', tipo: 'visita', tit: 'Controllo' });
    expect(r.status).toBe(400);
    expect(((await r.json()) as { errore: string }).errore).toMatch(/futuro/);
    expect((await c.post(`/api/persone/${persona.id}/eventi`, { data: '2026-12-11', tipo: 'visita', tit: 'Domani' })).status).toBe(400);
    expect((await c.post(`/api/persone/${persona.id}/eventi`, { data: '2026-12-10', tipo: 'visita', tit: 'Oggi' })).status).toBe(201);
    const ev = await nuovoEvento(anna, persona.id, {});
    expect((await c.patch(`/api/eventi/${ev.id}`, { data: '2027-01-29' })).status).toBe(400);
    expect(Evento.parse(await (await c.get(`/api/eventi/${ev.id}`)).json()).data).toBe(ev.data);
  });

  it('un referto lungo si conserva per intero', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { persona } = await personaDi(anna);
    const lungo = 'Esame obiettivo: '.padEnd(150_000, 'x');
    const ev = await nuovoEvento(anna, persona.id, { testo: lungo });
    const letto = Evento.parse(await (await client(b, anna.cookie).get(`/api/eventi/${ev.id}`)).json());
    expect(letto.testo).toBe(lungo);
  });

  it('una modifica parziale cambia solo i campi indicati (il referto non si cancella)', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { persona } = await personaDi(anna);
    const ev = await nuovoEvento(anna, persona.id, { testo: 'Referto completo', dove: 'Ospedale', aree: ['cardio'] });
    const r = await client(b, anna.cookie).patch(`/api/eventi/${ev.id}`, { tit: 'Visita di controllo' });
    expect(r.status).toBe(200);
    const m = Evento.parse(await r.json());
    expect(m).toEqual({ ...ev, tit: 'Visita di controllo' });
  });

  it('le aree si possono sostituire, ma solo con aree della persona', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { persona } = await personaDi(anna);
    const ev = await nuovoEvento(anna, persona.id);
    const c = client(b, anna.cookie);
    expect(Evento.parse(await (await c.patch(`/api/eventi/${ev.id}`, { aree: ['neuro'] })).json()).aree).toEqual(['neuro']);
    expect((await c.patch(`/api/eventi/${ev.id}`, { aree: ['inventata'] })).status).toBe(400);
    expect((await c.post(`/api/persone/${persona.id}/eventi`, { data: '2026-11-21', tipo: 'nota', aree: ['inventata'] })).status).toBe(400);
  });

  it("non si collega un evento ai dati di un'altra persona", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { persona: giulio } = await personaDi(anna, 'Famiglia 1');
    const { persona: altra } = await personaDi(anna, 'Famiglia 2');
    const evGiulio = await nuovoEvento(anna, giulio.id);
    const evAltra = await nuovoEvento(anna, altra.id);
    const c = client(b, anna.cookie);
    expect((await c.post(`/api/persone/${giulio.id}/eventi`, { data: '2026-11-22', tipo: 'esame', origine_id: evAltra.id })).status).toBe(400);
    expect((await c.patch(`/api/eventi/${evGiulio.id}`, { origine_id: evAltra.id })).status).toBe(400);
    expect((await c.post(`/api/eventi/${evGiulio.id}/collegamenti`, { altro: evAltra.id })).status).toBe(400);
    expect((await c.patch(`/api/eventi/${evGiulio.id}`, { origine_id: evGiulio.id })).status).toBe(400);
  });

  it('origine e collegamenti fra eventi della stessa persona', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { persona } = await personaDi(anna);
    const visita = await nuovoEvento(anna, persona.id);
    const esame = await nuovoEvento(anna, persona.id, { tipo: 'esame', tit: 'ECG', origine_id: visita.id });
    const altro = await nuovoEvento(anna, persona.id, { tipo: 'nota', tit: 'Nota' });
    const c = client(b, anna.cookie);
    expect(esame.origine_id).toBe(visita.id);
    expect((await c.post(`/api/eventi/${esame.id}/collegamenti`, { altro: altro.id })).status).toBe(201);
    expect((await c.post(`/api/eventi/${altro.id}/collegamenti`, { altro: esame.id })).status).toBe(201); // stessa coppia: nessun doppione
    const letto = Evento.parse(await (await c.get(`/api/eventi/${altro.id}`)).json());
    expect(letto.collegati).toEqual([esame.id]);
    expect((await c.del(`/api/eventi/${esame.id}/collegamenti/${altro.id}`)).status).toBe(200);
  });

  it('dati non validi: 400', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { persona } = await personaDi(anna);
    const c = client(b, anna.cookie);
    for (const corpo of [{ data: '20/11/2026', tipo: 'visita' }, { data: '2026-11-20', tipo: 'diagnosi' }, { data: '2026-11-20', tipo: 'visita', ora: '25' }, {}]) {
      expect((await c.post(`/api/persone/${persona.id}/eventi`, corpo)).status).toBe(400);
    }
  });
});

/* ================================================================= permessi */
describe('permessi sugli eventi', () => {
  it('un lettore legge ma non scrive, non carica e non cancella', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { spazio, persona } = await personaDi(anna);
    const ev = await nuovoEvento(anna, persona.id);
    const lettore = await invita(anna, spazio, 'medico@esempio.it', 'lettore');
    const c = client(b, lettore.cookie);
    expect((await c.get(`/api/persone/${persona.id}/eventi`)).status).toBe(200);
    expect((await c.post(`/api/persone/${persona.id}/eventi`, { data: '2026-11-21', tipo: 'nota' })).status).toBe(403);
    expect((await c.patch(`/api/eventi/${ev.id}`, { tit: 'x' })).status).toBe(403);
    expect((await c.del(`/api/eventi/${ev.id}`)).status).toBe(403);
    expect((await c.carica(`/api/eventi/${ev.id}/allegati?nome=a.pdf`, PDF)).status).toBe(403);
  });

  it('un caregiver scrive', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { spazio, persona } = await personaDi(anna);
    const cg = await invita(anna, spazio, 'fratello@esempio.it', 'caregiver');
    await nuovoEvento(cg, persona.id);
  });

  it('chi non e membro non vede, non scrive, non scarica: sempre 404', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const estraneo = await entraConConsensi(b, 'estraneo@esempio.it');
    const { persona } = await personaDi(anna);
    const ev = await nuovoEvento(anna, persona.id);
    const al = Allegato.parse(await (await client(b, anna.cookie).carica(`/api/eventi/${ev.id}/allegati?nome=r.pdf`, PDF)).json());
    const c = client(b, estraneo.cookie);
    expect((await c.get(`/api/persone/${persona.id}/eventi`)).status).toBe(404);
    expect((await c.get(`/api/eventi/${ev.id}`)).status).toBe(404);
    expect((await c.patch(`/api/eventi/${ev.id}`, { tit: 'x' })).status).toBe(404);
    expect((await c.del(`/api/eventi/${ev.id}`)).status).toBe(404);
    expect((await c.get(`/api/allegati/${al.id}`)).status).toBe(404);
    expect((await c.del(`/api/allegati/${al.id}`)).status).toBe(404);
    expect((await c.carica(`/api/eventi/${ev.id}/allegati?nome=a.pdf`, PDF)).status).toBe(404);
  });

  it('senza accesso: 401', async () => {
    const c = client(b);
    expect((await c.get('/api/persone/p_x/eventi')).status).toBe(401);
    expect((await c.get('/api/eventi/ev_x')).status).toBe(401);
    expect((await c.get('/api/allegati/al_x')).status).toBe(401);
  });
});

/* ================================================================= allegati */
describe('allegati', () => {
  it("si carica un PDF: chiave logica, impronta, e si riscarica identico", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { persona } = await personaDi(anna);
    const ev = await nuovoEvento(anna, persona.id);
    const c = client(b, anna.cookie);
    const r = await c.carica(`/api/eventi/${ev.id}/allegati?nome=${encodeURIComponent('Referto ECG.pdf')}&etichetta=ECG`, PDF);
    expect(r.status).toBe(201);
    const al = Allegato.parse(await r.json());
    expect(al).toMatchObject({ nome_file: 'Referto ECG.pdf', etichetta: 'ECG', mime: 'application/pdf', byte: PDF.byteLength, sha256: await sha(PDF), disponibile: true });

    const riga = b.sqlite.prepare('SELECT chiave, drive_url FROM allegati WHERE id = ?').get(al.id) as { chiave: string; drive_url: string };
    expect(riga.chiave).toBe(`persone/${persona.id}/allegati/${al.id}.pdf`);
    expect(riga.chiave).not.toMatch(/https?:/);
    expect(b.file.get(riga.chiave)!.meta).toEqual({ sha256: await sha(PDF) });

    const giu = await c.get(`/api/allegati/${al.id}`);
    expect(giu.status).toBe(200);
    expect(new Uint8Array(await giu.arrayBuffer())).toEqual(PDF);
    expect(giu.headers.get('Content-Type')).toBe('application/pdf');
    // nome leggibile: data del documento (= dell'evento), titolo, chi l'ha emesso; il nome originale resta nei dati
    const atteso = `${ev.data} ECG${ev.dove ? ` – ${ev.dove}` : ''}.pdf`;
    expect(giu.headers.get('Content-Disposition')).toBe(`attachment; filename*=UTF-8''${encodeURIComponent(atteso)}`);
    expect(al).toMatchObject({ tipo_doc: 'referto', data_doc: ev.data });
    expect(giu.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(giu.headers.get('Content-Security-Policy')).toMatch(/^sandbox/);
    expect(giu.headers.get('Cache-Control')).toBe('no-store');
    expect((await c.get(`/api/allegati/${al.id}?vedi=1`)).headers.get('Content-Disposition')).toMatch(/^inline/);

    const ev2 = Evento.parse(await (await c.get(`/api/eventi/${ev.id}`)).json());
    expect(ev2.allegati).toEqual([al]);
    const letture = b.sqlite.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE azione = 'lettura' AND risorsa = ?").get('allegati/' + al.id) as { n: number };
    expect(letture.n).toBe(2);
  });

  it('il tipo si riconosce dal contenuto, non dal nome: un eseguibile chiamato .pdf viene rifiutato', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { persona } = await personaDi(anna);
    const ev = await nuovoEvento(anna, persona.id);
    const c = client(b, anna.cookie);
    expect((await c.carica(`/api/eventi/${ev.id}/allegati?nome=referto.pdf`, ESEGUIBILE)).status).toBe(415);
    expect((await c.carica(`/api/eventi/${ev.id}/allegati?nome=vuoto.pdf`, new Uint8Array())).status).toBe(400);
    expect(b.file.size).toBe(0);
    const png = Allegato.parse(await (await c.carica(`/api/eventi/${ev.id}/allegati?nome=foto.jpg`, PNG)).json());
    expect(png.mime).toBe('image/png'); // conta il contenuto, non l'estensione dichiarata
  });

  it('un file oltre il limite viene rifiutato senza scrivere nulla', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { persona } = await personaDi(anna);
    const ev = await nuovoEvento(anna, persona.id);
    const grande = new Uint8Array(MAX_BYTE_ALLEGATO + 1);
    grande.set(PDF);
    expect((await client(b, anna.cookie).carica(`/api/eventi/${ev.id}/allegati?nome=g.pdf`, grande)).status).toBe(413);
    expect(b.file.size).toBe(0);
  });

  it('il nome del file non puo contenere percorsi ne caratteri di controllo', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { persona } = await personaDi(anna);
    const ev = await nuovoEvento(anna, persona.id);
    const al = Allegato.parse(await (await client(b, anna.cookie).carica(`/api/eventi/${ev.id}/allegati?nome=${encodeURIComponent('../../etc/re"f\u0007erto.pdf')}`, PDF)).json());
    expect(al.nome_file).toBe('referto.pdf');
  });

  it("eliminare un allegato toglie anche il file dallo storage", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { persona } = await personaDi(anna);
    const ev = await nuovoEvento(anna, persona.id);
    const c = client(b, anna.cookie);
    const al = Allegato.parse(await (await c.carica(`/api/eventi/${ev.id}/allegati?nome=r.pdf`, PDF)).json());
    expect(b.file.size).toBe(1);
    expect((await c.del(`/api/allegati/${al.id}`)).status).toBe(200);
    expect(b.file.size).toBe(1);   // nel cestino per 30 giorni (19 · blocco 2 bis)
    await dopoGiorni(b, 31);
    expect(b.file.size).toBe(0);
    expect((await c.get(`/api/allegati/${al.id}`)).status).toBe(404);
  });

  it("eliminare un evento toglie allegati, file e misure che ne derivano", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { persona } = await personaDi(anna);
    const ev = await nuovoEvento(anna, persona.id, { tipo: 'esame' });
    const c = client(b, anna.cookie);
    await c.carica(`/api/eventi/${ev.id}/allegati?nome=a.pdf`, PDF);
    await c.carica(`/api/eventi/${ev.id}/allegati?nome=b.png`, PNG);
    b.sqlite.exec(`INSERT INTO analiti (id, persona_id, nome, area_id, tipo) VALUES ('an1', '${persona.id}', 'Colesterolo LDL', 'cardio', 'numero');
                   INSERT INTO misure (id, persona_id, evento_id, data, analita_id, valore) VALUES ('m1', '${persona.id}', '${ev.id}', '2026-11-20', 'an1', 112);`);
    expect((await c.del(`/api/eventi/${ev.id}`)).status).toBe(200);
    expect(b.file.size).toBe(2);   // nel cestino per 30 giorni
    await dopoGiorni(b, 31);
    expect(b.file.size).toBe(0);
    expect(b.sqlite.prepare('SELECT (SELECT COUNT(*) FROM allegati) a, (SELECT COUNT(*) FROM misure) m, (SELECT COUNT(*) FROM eventi_aree) ea').get()).toEqual({ a: 0, m: 0, ea: 0 });
  });

  it("un allegato importato con solo il vecchio link Drive risulta non disponibile e non si scarica", async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { persona } = await personaDi(anna);
    const ev = await nuovoEvento(anna, persona.id);
    b.sqlite.exec(`INSERT INTO allegati (id, persona_id, evento_id, nome_file, drive_url) VALUES ('al_vecchio', '${persona.id}', '${ev.id}', 'vecchio.pdf', 'https://drive.google.com/file/d/x/view')`);
    const letto = Evento.parse(await (await client(b, anna.cookie).get(`/api/eventi/${ev.id}`)).json());
    expect(letto.allegati[0]).toMatchObject({ id: 'al_vecchio', disponibile: false });
    expect(JSON.stringify(letto)).not.toContain('drive.google.com');
    expect((await client(b, anna.cookie).get('/api/allegati/al_vecchio')).status).toBe(404);
  });

  it('chi non e membro non riceve nemmeno con un id di evento valido di un altro spazio', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const bruno = await entra(b, 'bruno@esempio.it');
    const { persona } = await personaDi(anna);
    const ev = await nuovoEvento(anna, persona.id);
    expect((await client(b, bruno.cookie).post(`/api/eventi/${ev.id}/collegamenti`, { altro: ev.id })).status).toBe(404);
  });
});

describe('a cosa serve un esame (0028)', () => {
  it('«capire» tiene motivo, disturbo e risposta; cambiando scopo si svuotano', async () => {
    const u = await entraConConsensi(b, 'scopo@example.com');
    const { persona } = await personaDi(u);
    const c = client(b, u.cookie);
    const tosse = await nuovoEvento(u, persona.id, { tipo: 'nota', tit: 'Tosse da tre settimane' });
    const pet = await nuovoEvento(u, persona.id, { tipo: 'imaging', tit: 'PET-TC', scopo: 'capire', scopo_motivo: 'capire il nodulo', scopo_disturbo: tosse.id });
    expect([pet.scopo, pet.scopo_motivo, pet.scopo_disturbo]).toEqual(['capire', 'capire il nodulo', tosse.id]);
    const r = Evento.parse(await (await c.patch(`/api/eventi/${pet.id}`, { risposta: 'trovato' })).json());
    expect(r.risposta).toBe('trovato');
    const s = Evento.parse(await (await c.patch(`/api/eventi/${pet.id}`, { scopo: 'segue' })).json());
    expect([s.scopo, s.scopo_motivo, s.scopo_disturbo, s.risposta]).toEqual(['segue', '', null, '']);
    expect((await c.patch(`/api/eventi/${pet.id}`, { risposta: 'niente' })).status).toBe(400);
  });
  it('il disturbo deve essere della stessa persona, e non l’esame stesso', async () => {
    const u = await entraConConsensi(b, 'scopo2@example.com');
    const { persona } = await personaDi(u);
    const { persona: altra } = await personaDi(u, 'Altra famiglia');
    const suo = await nuovoEvento(u, altra.id, { tipo: 'nota', tit: 'Febbre' });
    const r = await client(b, u.cookie).post(`/api/persone/${persona.id}/eventi`, { data: '2026-11-20', tipo: 'esame', tit: 'x', scopo: 'capire', scopo_disturbo: suo.id });
    expect(r.status).toBe(400);
    const e = await nuovoEvento(u, persona.id, { tipo: 'esame', tit: 'x', scopo: 'capire' });
    expect((await client(b, u.cookie).patch(`/api/eventi/${e.id}`, { scopo_disturbo: e.id })).status).toBe(400);
    expect((await client(b, u.cookie).post(`/api/persone/${persona.id}/eventi`, { data: '2026-11-20', tipo: 'esame', tit: 'x', scopo: 'segue', scopo_motivo: 'm' })).status).toBe(400);
  });
});
