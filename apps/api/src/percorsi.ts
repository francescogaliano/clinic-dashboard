/*
 * Il nome di un percorso. Il percorso in se' si ricava dai «nasce da» fra gli eventi
 * (vedi apps/web/src/clinica/Percorsi.tsx); qui si salva solo il nome facoltativo,
 * attaccato al passo da cui parte (la radice).
 */
import { Hono } from 'hono';
import { EsitoEvento, NuovoNomePercorso, PercorsoConcluso, PercorsoContinuo, UnisciPercorsi, type NomePercorso, type StatoPercorsi } from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { NON_TROVATO, accessoPersona, dellaPersona, leggiJson, limiteJson, oggiRoma, primoErrore } from './comuni';
import { registra, voceRegistro } from './registro';
import { nuovoId } from './cripto';
import { controllaOrigini } from './provenienze';

export const percorsi = new Hono<Contesto>();
percorsi.use('/persone/:id/percorsi', richiediUtente);
percorsi.use('/persone/:id/percorsi/*', richiediUtente);
percorsi.use('/unioni-percorso/*', richiediUtente);
percorsi.use('/persone/:id/esiti/*', richiediUtente);

percorsi.get('/persone/:id/percorsi', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const r = await c.env.DB.prepare('SELECT radice_id, nome FROM nomi_percorso WHERE persona_id = ? ORDER BY nome').bind(acc.personaId).all<NomePercorso>();
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/percorsi` });
  return c.json(r.results);
});

percorsi.put('/persone/:id/percorsi/:radice', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const radice = c.req.param('radice');
  // la radice deve essere un evento della STESSA persona
  if (!(await dellaPersona(c.env.DB, 'eventi', radice, acc.personaId))) return c.json(NON_TROVATO, 404);
  const d = NuovoNomePercorso.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB;
  await db.batch([
    d.data.nome
      ? db.prepare(`INSERT INTO nomi_percorso (radice_id, persona_id, nome, modificato) VALUES (?, ?, ?, ?)
          ON CONFLICT (radice_id) DO UPDATE SET nome = excluded.nome, modificato = excluded.modificato`).bind(radice, acc.personaId, d.data.nome, new Date().toISOString())
      : db.prepare('DELETE FROM nomi_percorso WHERE radice_id = ? AND persona_id = ?').bind(radice, acc.personaId),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'percorsi/' + radice }),
  ]);
  const r = await db.prepare('SELECT radice_id, nome FROM nomi_percorso WHERE radice_id = ?').bind(radice).first<NomePercorso>();
  return c.json(r ?? { radice_id: radice, nome: '' });
});

/* ------------------------------------------------ conclusi a mano e unioni (0018) */

const GIORNI_SEPARA = 30;
type RigaUnione = { id: string; persona_id: string; tronco_id: string; ramo_id: string; attacco_id: string; nome_tronco: string | null; nome_ramo: string | null;
  ramo_concluso: string | null; creato: string; separato: string | null };

async function stato(db: D1Database, personaId: string): Promise<StatoPercorsi> {
  const conclusi = await db.prepare('SELECT radice_id, concluso FROM percorsi_conclusi WHERE persona_id = ? ORDER BY concluso').bind(personaId)
    .all<{ radice_id: string; concluso: string }>();
  const unioni = await db.prepare(`SELECT u.id, u.tronco_id, u.ramo_id, u.attacco_id, u.creato, e.origine_id AS ora
    FROM unioni_percorso u JOIN eventi e ON e.id = u.ramo_id WHERE u.persona_id = ? AND u.separato IS NULL ORDER BY u.creato`).bind(personaId)
    .all<{ id: string; tronco_id: string; ramo_id: string; attacco_id: string; creato: string; ora: string | null }>();
  const esiti = await db.prepare('SELECT evento_id, stato, segnato FROM esiti_evento WHERE persona_id = ? ORDER BY segnato').bind(personaId)
    .all<{ evento_id: string; stato: 'ricevuto' | 'non_arriva'; segnato: string }>();
  const continui = await db.prepare('SELECT radice_id, dal FROM percorsi_continui WHERE persona_id = ? ORDER BY dal').bind(personaId).all<{ radice_id: string; dal: string }>();
  const riaperti = await db.prepare('SELECT radice_id, concluso, riaperto FROM percorsi_riaperti WHERE persona_id = ? ORDER BY riaperto').bind(personaId)
    .all<{ radice_id: string; concluso: string; riaperto: string }>();
  const limite = Date.now() - GIORNI_SEPARA * 86400000;
  return {
    conclusi: conclusi.results,
    continui: continui.results,
    riaperti: riaperti.results,
    esiti: esiti.results,
    // si può separare entro 30 giorni e solo se il ramo nasce ancora da li'
    unioni: unioni.results.map(({ ora, ...u }) => ({ ...u, separabile: ora === u.attacco_id && Date.parse(u.creato) >= limite })),
  };
}

percorsi.get('/persone/:id/percorsi/stato', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/percorsi/stato` });
  return c.json(await stato(c.env.DB, acc.personaId));
});

/** «Il percorso è concluso» (o riaperto): solo sul passo da cui parte un percorso. */
percorsi.put('/persone/:id/percorsi/:radice/concluso', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const radice = c.req.param('radice');
  const ev = await c.env.DB.prepare('SELECT CASE WHEN percorso_suo = 1 THEN NULL ELSE origine_id END AS origine_id FROM eventi WHERE id = ? AND persona_id = ?').bind(radice, acc.personaId).first<{ origine_id: string | null }>();
  if (!ev) return c.json(NON_TROVATO, 404);
  if (ev.origine_id) return c.json({ errore: "Questo passo non è l'inizio di un percorso" }, 400);
  const d = PercorsoConcluso.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB;
  const ora = new Date().toISOString();
  /* 17/12/2026: un percorso finito nel 2023 e chiuso oggi è finito nel 2023 */
  if (d.data.il && d.data.il > oggiRoma()) return c.json({ errore: 'Non può essere finito nel futuro' }, 400);
  const quando = d.data.il && d.data.il < ora.slice(0, 10) ? `${d.data.il}T00:00:00.000Z` : ora;
  /* 0029: riaprire un percorso chiuso lascia la pausa (da quando era chiuso a oggi); chiuderlo toglie «continua nel tempo» */
  const era = d.data.concluso ? null : await db.prepare('SELECT concluso FROM percorsi_conclusi WHERE radice_id = ? AND persona_id = ?').bind(radice, acc.personaId).first<{ concluso: string }>();
  await db.batch([
    d.data.concluso
      ? db.prepare('INSERT INTO percorsi_conclusi (radice_id, persona_id, concluso) VALUES (?, ?, ?) ON CONFLICT (radice_id) DO ' + (d.data.il ? 'UPDATE SET concluso = excluded.concluso' : 'NOTHING')).bind(radice, acc.personaId, quando)
      : db.prepare('DELETE FROM percorsi_conclusi WHERE radice_id = ? AND persona_id = ?').bind(radice, acc.personaId),
    ...(d.data.concluso ? [db.prepare('DELETE FROM percorsi_continui WHERE radice_id = ? AND persona_id = ?').bind(radice, acc.personaId)] : []),
    ...(era ? [db.prepare('INSERT INTO percorsi_riaperti (id, radice_id, persona_id, concluso, riaperto) VALUES (?, ?, ?, ?, ?)').bind(nuovoId('pr'), radice, acc.personaId, era.concluso, ora)] : []),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: `percorsi/${radice}/concluso` }),
  ]);
  return c.json(await stato(db, acc.personaId));
});

/** «Continua nel tempo» (0029): un percorso che non si chiude e per cui non si chiede «È finito?». */
percorsi.put('/persone/:id/percorsi/:radice/continuo', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const radice = c.req.param('radice');
  const ev = await c.env.DB.prepare('SELECT CASE WHEN percorso_suo = 1 THEN NULL ELSE origine_id END AS origine_id FROM eventi WHERE id = ? AND persona_id = ?').bind(radice, acc.personaId).first<{ origine_id: string | null }>();
  if (!ev) return c.json(NON_TROVATO, 404);
  if (ev.origine_id) return c.json({ errore: "Questo passo non è l'inizio di un percorso" }, 400);
  const d = PercorsoContinuo.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB;
  await db.batch([
    d.data.continuo
      ? db.prepare('INSERT INTO percorsi_continui (radice_id, persona_id, dal) VALUES (?, ?, ?) ON CONFLICT (radice_id) DO NOTHING').bind(radice, acc.personaId, new Date().toISOString())
      : db.prepare('DELETE FROM percorsi_continui WHERE radice_id = ? AND persona_id = ?').bind(radice, acc.personaId),
    // continua nel tempo = non è chiuso
    ...(d.data.continuo ? [db.prepare('DELETE FROM percorsi_conclusi WHERE radice_id = ? AND persona_id = ?').bind(radice, acc.personaId)] : []),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: `percorsi/${radice}/continuo` }),
  ]);
  return c.json(await stato(db, acc.personaId));
});

/** L'esito di un esame chiuso a mano (0019): solo esami e immagini della STESSA persona. */
percorsi.put('/persone/:id/esiti/:evento', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const evento = c.req.param('evento');
  const ev = await c.env.DB.prepare('SELECT tipo FROM eventi WHERE id = ? AND persona_id = ?').bind(evento, acc.personaId).first<{ tipo: string }>();
  if (!ev) return c.json(NON_TROVATO, 404);
  if (ev.tipo !== 'esame' && ev.tipo !== 'imaging') return c.json({ errore: "Solo un esame o un'immagine aspettano un esito" }, 400);
  const d = EsitoEvento.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB;
  await db.batch([
    d.data.stato
      ? db.prepare(`INSERT INTO esiti_evento (evento_id, persona_id, stato, segnato) VALUES (?, ?, ?, ?)
          ON CONFLICT (evento_id) DO UPDATE SET stato = excluded.stato, segnato = excluded.segnato`).bind(evento, acc.personaId, d.data.stato, new Date().toISOString())
      : db.prepare('DELETE FROM esiti_evento WHERE evento_id = ? AND persona_id = ?').bind(evento, acc.personaId),
    // il passaggio «referto» dell'impegno chiuso da questo esame segue l'esito (arrivato: fatto; non arriva: saltato)
    // (se c'e' gia' un documento o dei valori, il referto e' arrivato comunque e non si tocca)
    d.data.stato
      ? db.prepare(`UPDATE passaggi SET stato = ?1, fatto_il = ?2 WHERE chiave = 'referto' AND allegato_id IS NULL
          AND scadenza_id IN (SELECT id FROM scadenze WHERE evento_id = ?3)
          AND NOT EXISTS (SELECT 1 FROM misure WHERE evento_id = ?3) AND NOT EXISTS (SELECT 1 FROM allegati WHERE evento_id = ?3 AND tipo_doc IN ('referto', 'lettera_dimissione'))`)
        .bind(d.data.stato === 'ricevuto' ? 'fatto' : 'saltato', d.data.stato === 'ricevuto' ? oggiRoma() : null, evento)
      : db.prepare(`UPDATE passaggi SET stato = 'da_fare', fatto_il = NULL WHERE chiave = 'referto' AND allegato_id IS NULL
          AND scadenza_id IN (SELECT id FROM scadenze WHERE evento_id = ?1)
          AND NOT EXISTS (SELECT 1 FROM misure WHERE evento_id = ?1) AND NOT EXISTS (SELECT 1 FROM allegati WHERE evento_id = ?1 AND tipo_doc IN ('referto', 'lettera_dimissione'))`).bind(evento),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: `eventi/${evento}/esito` }),
  ]);
  return c.json(await stato(db, acc.personaId));
});

/**
 * «Sono lo stesso percorso»: si uniscono in ordine di data. La radice del percorso che comincia
 * dopo (il ramo) prende come origine l'ultimo passo dell'altro (il tronco) che non viene dopo di
 * lei. Il nome: quello scelto, altrimenti quello del tronco, altrimenti quello del ramo.
 */
percorsi.post('/persone/:id/percorsi/unisci', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = UnisciPercorsi.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB;
  const leggi = (id: string) => db.prepare('SELECT id, data, origine_id FROM eventi WHERE id = ? AND persona_id = ?').bind(id, acc.personaId)
    .first<{ id: string; data: string; origine_id: string | null }>();
  const [a, b] = [await leggi(d.data.a), await leggi(d.data.b)];
  if (!a || !b) return c.json({ errore: 'Percorso non valido' }, 400);
  if (a.id === b.id) return c.json({ errore: 'È lo stesso percorso' }, 400);
  if (a.origine_id || b.origine_id) return c.json({ errore: "Si uniscono due percorsi dal passo da cui partono" }, 400);
  const [tronco, ramo] = a.data <= b.data ? [a, b] : [b, a];
  // l'ultimo passo del tronco che non viene dopo l'inizio del ramo (il tronco stesso, almeno)
  const attacco = await db.prepare(`WITH RECURSIVE albero(id) AS (SELECT ? UNION SELECT e.id FROM eventi e JOIN albero ON e.origine_id = albero.id)
    SELECT e.id FROM eventi e JOIN albero ON e.id = albero.id WHERE e.data <= ? ORDER BY e.data DESC, e.id LIMIT 1`).bind(tronco.id, ramo.data).first<{ id: string }>();
  if (!attacco) return c.json({ errore: 'Nessun passo a cui attaccarlo' }, 400);
  const giro = await controllaOrigini(db, acc.personaId, [attacco.id], ramo.id, { data: ramo.data, gia: [] });
  if (giro) return c.json({ errore: giro }, 400);
  const nome = async (id: string) => (await db.prepare('SELECT nome FROM nomi_percorso WHERE radice_id = ?').bind(id).first<{ nome: string }>())?.nome ?? null;
  const [nomeT, nomeR] = [await nome(tronco.id), await nome(ramo.id)];
  const concR = (await db.prepare('SELECT concluso FROM percorsi_conclusi WHERE radice_id = ?').bind(ramo.id).first<{ concluso: string }>())?.concluso ?? null;
  const finale = d.data.nome !== undefined ? d.data.nome : (nomeT ?? nomeR ?? '');
  const ora = new Date().toISOString();
  await db.batch([
    db.prepare('UPDATE eventi SET origine_id = ? WHERE id = ?').bind(attacco.id, ramo.id),
    db.prepare('DELETE FROM nomi_percorso WHERE radice_id = ?').bind(ramo.id),
    db.prepare('DELETE FROM percorsi_conclusi WHERE radice_id = ?').bind(ramo.id),
    finale
      ? db.prepare(`INSERT INTO nomi_percorso (radice_id, persona_id, nome, modificato) VALUES (?, ?, ?, ?)
          ON CONFLICT (radice_id) DO UPDATE SET nome = excluded.nome, modificato = excluded.modificato`).bind(tronco.id, acc.personaId, finale, ora)
      : db.prepare('DELETE FROM nomi_percorso WHERE radice_id = ?').bind(tronco.id),
    db.prepare(`INSERT INTO unioni_percorso (id, persona_id, tronco_id, ramo_id, attacco_id, nome_tronco, nome_ramo, ramo_concluso, creato) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(nuovoId('unp'), acc.personaId, tronco.id, ramo.id, attacco.id, nomeT, nomeR, concR, ora),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'percorsi/unisci' }),
  ]);
  return c.json(await stato(db, acc.personaId));
});

/** «Separa di nuovo»: entro 30 giorni, se il ramo nasce ancora dallo stesso passo. */
percorsi.post('/unioni-percorso/:id/separa', async (c) => {
  const db = c.env.DB;
  const u = await db.prepare('SELECT * FROM unioni_percorso WHERE id = ?').bind(c.req.param('id')).first<RigaUnione>();
  if (!u) return c.json(NON_TROVATO, 404);
  const acc = await accessoPersona(c, u.persona_id, 'scrivere');
  if (acc instanceof Response) return acc;
  if (u.separato) return c.json({ errore: "Sono già stati separati" }, 409);
  if (Date.parse(u.creato) < Date.now() - GIORNI_SEPARA * 86400000) return c.json({ errore: `Si possono separare solo entro ${GIORNI_SEPARA} giorni` }, 409);
  const ramo = await db.prepare('SELECT origine_id FROM eventi WHERE id = ?').bind(u.ramo_id).first<{ origine_id: string | null }>();
  if (ramo?.origine_id !== u.attacco_id) return c.json({ errore: "Il percorso è cambiato dopo l'unione: separali a mano da «Nasce da»" }, 409);
  const ora = new Date().toISOString();
  const nome = (id: string, n: string | null) => (n
    ? db.prepare(`INSERT INTO nomi_percorso (radice_id, persona_id, nome, modificato) VALUES (?, ?, ?, ?)
        ON CONFLICT (radice_id) DO UPDATE SET nome = excluded.nome, modificato = excluded.modificato`).bind(id, u.persona_id, n, ora)
    : db.prepare('DELETE FROM nomi_percorso WHERE radice_id = ?').bind(id));
  await db.batch([
    db.prepare('UPDATE eventi SET origine_id = NULL WHERE id = ?').bind(u.ramo_id),
    nome(u.tronco_id, u.nome_tronco), nome(u.ramo_id, u.nome_ramo),
    ...(u.ramo_concluso ? [db.prepare('INSERT INTO percorsi_conclusi (radice_id, persona_id, concluso) VALUES (?, ?, ?) ON CONFLICT (radice_id) DO NOTHING').bind(u.ramo_id, u.persona_id, u.ramo_concluso)] : []),
    db.prepare('UPDATE unioni_percorso SET separato = ? WHERE id = ?').bind(ora, u.id),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'percorsi/separa' }),
  ]);
  return c.json(await stato(db, u.persona_id));
});
