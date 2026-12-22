/* Assistenza su richiesta (0055): l'utente apre una parte della scheda, per un tempo; chi amministra vede solo quella,
   corregge solo se permesso, e ogni correzione si annulla. Dati inventati (famiglia inventata resa «vera»). */
import { beforeEach, describe, expect, it } from 'vitest';
import { INFORMATIVA_ASSISTITO } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
const CHIAVE = 'emergenza-di-prova-lunga-abbastanza-1234';
type C = ReturnType<typeof client>;
let anna: C, admin: C, ada: string, radice: string, eco: string, fuori: string;

const ev = (tit: string) => (b.sqlite.prepare('SELECT id FROM eventi WHERE tit = ? AND persona_id = ? ORDER BY data LIMIT 1').get(tit, ada) as { id: string }).id;

beforeEach(async () => {
  b = nuovoBanco(); b.env.AMMINISTRATORI = 'admin@esempio.it'; b.env.CHIAVE_EMERGENZA_PANNELLO = CHIAVE;
  anna = client(b, (await entraConConsensi(b, 'anna@esempio.it')).cookie);
  await anna.post('/api/famiglia-di-prova', {});
  b.sqlite.exec('UPDATE spazi SET prova = 0');
  /* la famiglia inventata non ha permessi: resa «vera», le si dà quello di oggi */
  b.sqlite.prepare(`INSERT INTO consensi (id, utente_id, spazio_id, persona_id, tipo, versione_documento, dato, metodo, prova, firmatario)
    SELECT 'k_' || p.id, s.creato_da, s.id, p.id, 'dati_salute', ?, p.creato, 'web', 'dimostrativo', 'persona' FROM persone p JOIN spazi s ON s.id = p.spazio_id`).run(INFORMATIVA_ASSISTITO.versione);
  ada = (b.sqlite.prepare("SELECT id FROM persone WHERE nome = 'Ada'").get() as { id: string }).id;
  radice = ev('Prima visita dal cardiologo'); eco = ev('Ecografia del cuore');
  fuori = (b.sqlite.prepare("SELECT id FROM eventi WHERE persona_id = ? AND id NOT IN (?, ?) AND tit NOT LIKE '%cardio%' AND tit NOT LIKE '%pressione%' AND tit LIKE '%polso%' LIMIT 1").get(ada, radice, eco) as { id: string } | undefined)?.id
    ?? (b.sqlite.prepare("SELECT id FROM eventi WHERE persona_id = ? AND tit LIKE '%Polso%' LIMIT 1").get(ada) as { id: string }).id;
  admin = client(b, (await entraConConsensi(b, 'admin@esempio.it')).cookie);
  expect((await admin.post('/api/pannello/apri', { emergenza: CHIAVE })).status).toBe(200);
});

const apri = (corpo: object = {}) => anna.post(`/api/persone/${ada}/assistenza`, { ambito: 'percorso', oggetto_id: radice, durata: '24h', correggere: true, motivo: 'L’ecografia è nel percorso sbagliato', ...corpo });

describe('assistenza su richiesta', () => {
  it('senza un’assistenza aperta chi amministra non vede niente; aperta, vede solo il percorso', async () => {
    expect(await (await admin.get('/api/pannello/assistenze')).json()).toEqual([]);
    const r = await apri();
    expect(r.status, await r.clone().text()).toBe(201);
    const a = (await r.json()) as { id: string; scade: string; creata: string };
    expect(Date.parse(a.scade) - Date.parse(a.creata)).toBe(24 * 3600_000);
    expect(b.posta.some((m) => m.oggetto.endsWith('assistenza aperta') && !m.testo.includes('Ada'))).toBe(true);
    /* nell'elenco: email mascherata e motivo, mai il nome della persona */
    const elenco = await (await admin.get('/api/pannello/assistenze')).json() as { chi: string }[];
    expect(elenco[0]!.chi).toBe('anna@…');
    expect(JSON.stringify(elenco)).not.toContain('Ada');
    const dentro = await (await admin.get(`/api/pannello/assistenze/${a.id}`)).json() as { persona: string; eventi: { id: string }[] };
    expect(dentro.persona).toBe('Ada');
    const ids = dentro.eventi.map((e) => e.id);
    expect(ids).toContain(radice); expect(ids).toContain(eco); expect(ids).not.toContain(fuori);
    expect(b.sqlite.prepare("SELECT count(*) AS n FROM registro_accessi WHERE azione = 'lettura' AND risorsa = ?").get('assistenze/' + a.id)).toEqual({ n: 1 });
  });

  it('con un permesso che non parla dell’assistenza non si apre niente: prima si chiede quello nuovo', async () => {
    b.sqlite.prepare("UPDATE consensi SET versione_documento = 'assistito-beta-2026-12d' WHERE persona_id = ?").run(ada);
    expect((await apri()).status).toBe(409);
    expect(b.sqlite.prepare('SELECT count(*) AS n FROM assistenze').get()).toEqual({ n: 0 });
  });

  it('corregge solo dentro l’ambito; l’utente vede la correzione e la annulla', async () => {
    const a = (await (await apri()).json()) as { id: string };
    expect((await admin.patch(`/api/pannello/assistenze/${a.id}/eventi/${fuori}`, { tit: 'x' })).status).toBe(404);
    expect((await admin.patch(`/api/pannello/assistenze/${a.id}/eventi/${eco}`, { origine_id: fuori })).status).toBe(400);
    const r = await admin.patch(`/api/pannello/assistenze/${a.id}/eventi/${eco}`, { tit: 'Ecocardiogramma' });
    expect(r.status, await r.clone().text()).toBe(200);
    expect((b.sqlite.prepare('SELECT tit FROM eventi WHERE id = ?').get(eco) as { tit: string }).tit).toBe('Ecocardiogramma');
    const vista = await (await anna.get(`/api/persone/${ada}/assistenza`)).json() as { aperta: { id: string }; modifiche: { id: string; prima: object; dopo: object }[] };
    expect(vista.aperta.id).toBe(a.id);
    expect(vista.modifiche[0]).toMatchObject({ prima: { tit: 'Ecografia del cuore' }, dopo: { tit: 'Ecocardiogramma' } });
    expect((await anna.post(`/api/assistenza-modifiche/${vista.modifiche[0]!.id}/annulla`, {})).status).toBe(200);
    expect((b.sqlite.prepare('SELECT tit FROM eventi WHERE id = ?').get(eco) as { tit: string }).tit).toBe('Ecografia del cuore');
    expect((await anna.post(`/api/assistenza-modifiche/${vista.modifiche[0]!.id}/annulla`, {})).status).toBe(409);
  });

  it('non annulla se dopo la correzione qualcuno ha cambiato ancora lo stesso campo', async () => {
    const a = (await (await apri()).json()) as { id: string };
    const { modifica } = await (await admin.patch(`/api/pannello/assistenze/${a.id}/eventi/${eco}`, { tit: 'Ecocardiogramma' })).json() as { modifica: string };
    b.sqlite.prepare('UPDATE eventi SET tit = ? WHERE id = ?').run('Ecocardio (corretto a mano)', eco);
    expect((await anna.post(`/api/assistenza-modifiche/${modifica}/annulla`, {})).status).toBe(409);
  });

  it('«nasce da» non può fare un giro', async () => {
    const a = (await (await apri()).json()) as { id: string };
    expect((await admin.patch(`/api/pannello/assistenze/${a.id}/eventi/${radice}`, { origine_id: eco })).status).toBe(400);
  });

  it('solo per vedere: nessuna correzione', async () => {
    const a = (await (await apri({ correggere: false })).json()) as { id: string };
    expect((await admin.patch(`/api/pannello/assistenze/${a.id}/eventi/${eco}`, { tit: 'x' })).status).toBe(403);
  });

  it('un solo elemento: vede solo quello', async () => {
    const a = (await (await apri({ ambito: 'elemento', oggetto_id: eco })).json()) as { id: string };
    const dentro = await (await admin.get(`/api/pannello/assistenze/${a.id}`)).json() as { eventi: { id: string }[] };
    expect(dentro.eventi.map((e) => e.id)).toEqual([eco]);
  });

  it('scaduta o chiusa dall’utente: chi amministra non vede più niente', async () => {
    const a = (await (await apri()).json()) as { id: string };
    expect((await apri()).status).toBe(409);
    b.sqlite.prepare('UPDATE assistenze SET scade = ?, creata = ? WHERE id = ?').run('2020-01-02T00:00:00.000Z', '2020-01-01T00:00:00.000Z', a.id);
    expect((await admin.get(`/api/pannello/assistenze/${a.id}`)).status).toBe(404);
    expect(b.sqlite.prepare('SELECT chiusa_da FROM assistenze WHERE id = ?').get(a.id)).toEqual({ chiusa_da: 'scadenza' });
    const a2 = (await (await apri()).json()) as { id: string };
    expect((await anna.post(`/api/assistenze/${a2.id}/chiudi`, {})).status).toBe(200);
    expect((await admin.get(`/api/pannello/assistenze/${a2.id}`)).status).toBe(404);
    expect((await admin.patch(`/api/pannello/assistenze/${a2.id}/eventi/${eco}`, { tit: 'x' })).status).toBe(404);
  });

  it('chiude il ticket con una riga per l’utente, che la riceve per email', async () => {
    const a = (await (await apri()).json()) as { id: string };
    expect((await admin.post(`/api/pannello/assistenze/${a.id}/chiudi`, { nota: 'Spostata l’ecografia nel percorso giusto.' })).status).toBe(200);
    expect(b.posta.some((m) => m.a === 'anna@esempio.it' && m.testo.includes('Spostata l’ecografia'))).toBe(true);
    const vista = await (await anna.get(`/api/persone/${ada}/assistenza`)).json() as { aperta: null; ultima_chiusa: { nota: string } };
    expect(vista.aperta).toBeNull();
    expect(vista.ultima_chiusa.nota).toBe('Spostata l’ecografia nel percorso giusto.');
  });

  it('chi ha la sola lettura non apre l’assistenza; chi non amministra non vede le assistenze', async () => {
    const carla = await entraConConsensi(b, 'carla@esempio.it');
    const spazio = (b.sqlite.prepare('SELECT spazio_id AS s FROM persone WHERE id = ?').get(ada) as { s: string }).s;
    b.sqlite.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, solo_emergenze, aggiunto, aggiunto_da) VALUES (?, ?, 'lettore', 0, ?, NULL)").run(spazio, carla.io.id, new Date().toISOString());
    const c = client(b, carla.cookie);
    expect((await c.post(`/api/persone/${ada}/assistenza`, { ambito: 'scheda', oggetto_id: null, durata: '24h', correggere: false, motivo: 'prova prova' })).status).toBe(403);
    expect((await c.get('/api/pannello/assistenze')).status).toBe(404);
    expect((await anna.get('/api/pannello/assistenze')).status).toBe(404);
  });

  it('i vincoli del database tengono', () => {
    const p = (sql: string) => { try { b.sqlite.exec(sql); return 'ok'; } catch (e) { return String(e); } };
    expect(p(`INSERT INTO assistenze (id, persona_id, ambito, oggetto_id, motivo, creata, scade) VALUES ('x', '${ada}', 'scheda', '${eco}', 'motivo', '2026-01-01', '2026-01-02')`)).toMatch(/constraint failed/);
    expect(p(`INSERT INTO assistenze (id, persona_id, ambito, oggetto_id, motivo, creata, scade) VALUES ('x', '${ada}', 'percorso', NULL, 'motivo', '2026-01-01', '2026-01-02')`)).toMatch(/constraint failed/);
    expect(p(`INSERT INTO assistenze (id, persona_id, ambito, motivo, creata, scade) VALUES ('x', '${ada}', 'scheda', 'motivo', '2026-01-02', '2026-01-01')`)).toMatch(/constraint failed/);
    expect(p(`INSERT INTO assistenze (id, persona_id, ambito, motivo, creata, scade, chiusa) VALUES ('x', '${ada}', 'scheda', 'motivo', '2026-01-01', '2026-01-02', '2026-01-01')`)).toMatch(/constraint failed/);
  });
});

describe('assistenza in produzione, finché informativa e termini non la descrivono', () => {
  it('spenta: 404 per l’utente, elenco vuoto nel pannello; accesa con ASSISTENZA_ATTIVA', async () => {
    b.env.AMBIENTE = 'prod'; b.env.ASSISTENZA_ATTIVA = '0';
    expect(await (await anna.get('/api/assistenza/attiva')).json()).toEqual({ attiva: false });
    expect((await apri()).status).toBe(404);
    expect(await (await admin.get('/api/pannello/assistenze')).json()).toEqual([]);
    b.env.ASSISTENZA_ATTIVA = '1';
    expect(await (await anna.get('/api/assistenza/attiva')).json()).toEqual({ attiva: true });
    expect((await apri()).status).toBe(201);
  });
});
