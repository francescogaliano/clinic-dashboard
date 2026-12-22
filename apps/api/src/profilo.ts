/*
 * Profilo della persona seguita (anagrafica, sintesi, medico di base, contatti
 * d'emergenza) e le sue aree. Stesse regole delle altre rotte cliniche.
 */
import { Hono } from 'hono';
import { diciottoAnni, leggiCodiceFiscale, ModificaArea, ModificaProfilo, NuovaArea, NuovaDisciplina, normalizzaNome, type Area, type Profilo } from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { nuovoId } from './cripto';
import { accessoPersona, IN_BOZZA, leggiJson, limiteJson, oggiRoma, primoErrore } from './comuni';
import { avvisa } from './decisioni';
import { eRappresentante, maggiorenneDi, puo, ruoloNelloSpazio } from './permessi';
import { E_DI_PROVA, inProva } from './prova';
import { registra, voceRegistro } from './registro';
import { svuotaTestoBase } from './medicobase';

export const profilo = new Hono<Contesto>();
for (const p of ['/persone/:id/profilo', '/persone/:id/aree', '/persone/:id/aree/*', '/persone/:id/discipline', '/persone/:id/discipline/*']) profilo.use(p, richiediUtente);

const CAMPI = ['nome', 'cognome', 'nato', 'luogo_nascita', 'codice_fiscale', 'gruppo_sanguigno', 'allergie', 'indirizzo', 'domicilio', 'telefono', 'contatti',
  'riassunto', 'riassunto_paziente', 'mdb_nome', 'mdb_indirizzo', 'mdb_telefono', 'mdb_cellulare'] as const;

const IN_RUBRICA: Partial<Record<(typeof CAMPI)[number], string>> = { mdb_nome: 'nome', mdb_telefono: 'tel', mdb_cellulare: 'cell', mdb_indirizzo: 'indirizzo' };
const SANITARI: readonly string[] = ['gruppo_sanguigno', 'allergie', 'riassunto', 'riassunto_paziente'];

async function carica(db: D1Database, personaId: string): Promise<Profilo> {
  const [p, e, b] = await db.batch([
    db.prepare(`SELECT id, spazio_id, modificato, ${CAMPI.join(', ')} FROM persone WHERE id = ?`).bind(personaId),
    db.prepare('SELECT nome, tel, tel2, legame FROM contatti_emergenza WHERE persona_id = ? ORDER BY ordine').bind(personaId),
    db.prepare(`SELECT nome AS mdb_nome, CASE WHEN tel = '' THEN struttura_tel ELSE tel END AS mdb_telefono, cell AS mdb_cellulare,
      CASE WHEN indirizzo = '' THEN struttura_indirizzo ELSE indirizzo END AS mdb_indirizzo FROM medici WHERE persona_id = ? AND di_base = 1`).bind(personaId),
  ]);
  const base = (p?.results?.[0] ?? {}) as Omit<Profilo, 'emergenza'>;
  /* 0044: il medico di base è quello segnato in rubrica; il testo nel profilo vale solo finché la rubrica non c'è (bozza) */
  return { ...base, ...((b?.results?.[0] ?? {}) as Partial<Profilo>), emergenza: (e?.results ?? []) as Profilo['emergenza'] };
}

profilo.get('/persone/:id/profilo', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const p = await carica(c.env.DB, acc.personaId);
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/profilo` });
  return c.json(p);
});

/**
 * Nascita e codice fiscale non sono campi come gli altri: dicono chi è la persona (e la fanno trovare a lei stessa) e quando un
 * genitore smette di decidere. Una volta scritti li cambia solo un delegato; se decide un rappresentante, solo lui, e mai dopo i 18
 * anni né per spostarli. La data deve tornare con il codice fiscale. Ritorna l'errore, o null.
 */
async function identitaNonValida(db: D1Database, acc: { personaId: string; spazioId: string }, utenteId: string, m: { nato?: string | null | undefined; codice_fiscale?: string | undefined }): Promise<string | null> {
  const p = (await db.prepare('SELECT nato, codice_fiscale, base_giuridica FROM persone WHERE id = ?').bind(acc.personaId).first<{ nato: string | null; codice_fiscale: string; base_giuridica: string | null }>())!;
  const nato = m.nato === undefined ? p.nato : m.nato, cf = m.codice_fiscale === undefined ? p.codice_fiscale : m.codice_fiscale;
  const cambiaNato = nato !== p.nato, cambiaCf = cf !== p.codice_fiscale;
  if (!cambiaNato && !cambiaCf) return null;
  const letto = cf ? leggiCodiceFiscale(cf) : null;
  if (letto && nato && letto.nato !== nato) return 'La data di nascita non coincide con il codice fiscale';
  if (nato && nato > oggiRoma()) return 'La data di nascita è nel futuro';
  const eraScritto = (cambiaNato && p.nato !== null) || (cambiaCf && p.codice_fiscale !== '');
  if (p.base_giuridica === 'rappresentante_legale') {
    if (!(await eRappresentante(db, acc.personaId, utenteId))) return 'Data di nascita e codice fiscale li cambia chi rappresenta la persona per legge';
    if (await maggiorenneDi(db, acc.personaId)) return 'Ha compiuto 18 anni: la data di nascita non si cambia da qui. Se è sbagliata, scrivi a supporto@quadroclinico.it';
    if (p.nato && (!nato || diciottoAnni(nato) > diciottoAnni(p.nato))) return 'La data di nascita decide quando la persona potrà scegliere da sé: per spostarla in avanti scrivi a supporto@quadroclinico.it';
  }
  if (eraScritto && !puo(await ruoloNelloSpazio(db, acc.spazioId, utenteId), 'gestire')) return 'Data di nascita e codice fiscale li corregge un delegato della scheda';
  return null;
}

profilo.patch('/persone/:id/profilo', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere', { anagrafica: true });
  if (acc instanceof Response) return acc;
  const d = ModificaProfilo.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const m = d.data;
  const db = c.env.DB;
  const campi = CAMPI.filter((k) => m[k] !== undefined);
  /* in bozza solo l'anagrafica: gruppo sanguigno, allergie e sintesi sono dati sulla salute (doc 19, blocco 1) */
  if (acc.stato === 'bozza' && campi.some((k) => SANITARI.includes(k))) return c.json(IN_BOZZA, 403);
  /* chi è una persona inventata non si cambia: se no diventerebbe una scheda vera senza il permesso di nessuno */
  if (campi.some((k) => ['nome', 'cognome', 'nato', 'luogo_nascita', 'codice_fiscale'].includes(k)) && await inProva(db, acc.spazioId)) return c.json(E_DI_PROVA, 409);
  const prima = m.nato !== undefined || m.codice_fiscale !== undefined
    ? await db.prepare('SELECT nato, codice_fiscale FROM persone WHERE id = ?').bind(acc.personaId).first<{ nato: string | null; codice_fiscale: string }>() : null;
  if (prima) { const no = await identitaNonValida(db, acc, c.get('utente').id, m); if (no) return c.json({ errore: no }, 403); }
  const istr: D1PreparedStatement[] = [
    db.prepare(`UPDATE persone SET ${[...campi.map((k) => `${k} = ?`), 'modificato = ?'].join(', ')} WHERE id = ?`)
      .bind(...campi.map((k) => m[k] ?? null), new Date().toISOString(), acc.personaId),
  ];
  if (m.emergenza) {
    istr.push(db.prepare('DELETE FROM contatti_emergenza WHERE persona_id = ?').bind(acc.personaId));
    m.emergenza.forEach((x, i) => istr.push(db.prepare('INSERT INTO contatti_emergenza (id, persona_id, ordine, nome, tel, tel2, legame) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(nuovoId('em'), acc.personaId, i, x.nome, x.tel, x.tel2, x.legame)));
  }
  /* se il medico di base è già in rubrica si scrive lì, e il testo non resta in due posti */
  const base = campi.filter((k) => k in IN_RUBRICA);
  if (base.length) {
    /* nome vuoto = non ha più un medico di base: in rubrica il medico resta, senza il segno */
    istr.push(m.mdb_nome === '' ? db.prepare('UPDATE medici SET di_base = 0 WHERE persona_id = ? AND di_base = 1').bind(acc.personaId)
      : db.prepare(`UPDATE medici SET ${base.map((k) => `${IN_RUBRICA[k]} = ?`).join(', ')} WHERE persona_id = ? AND di_base = 1`).bind(...base.map((k) => m[k] ?? ''), acc.personaId), svuotaTestoBase(db, acc.personaId));
  }
  istr.push(voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: `persone/${acc.personaId}/profilo`, dettaglio: { campi: [...campi, ...(m.emergenza ? ['emergenza'] : [])].join(',') } }));
  await db.batch(istr);
  if (prima && ((prima.nato && m.nato !== undefined && m.nato !== prima.nato) || (prima.codice_fiscale && m.codice_fiscale !== undefined && m.codice_fiscale !== prima.codice_fiscale)))
    await avvisa(c.env, acc.spazioId, c.get('utente').id, true, 'È cambiata l’anagrafica di una scheda che segui',
      'In una scheda che segui su Quadro Clinico è stata cambiata la data di nascita o il codice fiscale.\n\nSe non ti torna, aprila e controlla: in «Chi ha visto cosa» c’è chi l’ha fatto.\n');
  return c.json(await carica(db, acc.personaId));
});

profilo.get('/persone/:id/aree', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const r = await c.env.DB.prepare('SELECT id, nome, colore, gruppo FROM aree WHERE persona_id = ? ORDER BY ordine, nome').bind(acc.personaId).all<Area>();
  return c.json(r.results);
});

const leggiArea = (db: D1Database, personaId: string, id: string) =>
  db.prepare('SELECT id, nome, colore, gruppo FROM aree WHERE persona_id = ? AND id = ?').bind(personaId, id).first<Area>();

/** Un'area in più. L'identificativo nasce dal nome (minuscole, senza accenti) e non cambia più. */
profilo.post('/persone/:id/aree', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere', { anagrafica: true });
  if (acc instanceof Response) return acc;
  const d = NuovaArea.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB;
  const esistenti = (await db.prepare('SELECT id, nome FROM aree WHERE persona_id = ?').bind(acc.personaId).all<{ id: string; nome: string }>()).results;
  if (esistenti.some((a) => normalizzaNome(a.nome) === normalizzaNome(d.data.nome))) return c.json({ errore: "Esiste già un'area con questo nome" }, 409);
  const base = normalizzaNome(d.data.nome).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'area';
  let id = base;
  for (let i = 2; esistenti.some((a) => a.id === id); i++) id = `${base}_${i}`;
  await db.batch([
    db.prepare('INSERT INTO aree (persona_id, id, nome, colore, gruppo, ordine) VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(ordine), 0) + 1 FROM aree WHERE persona_id = ?))')
      .bind(acc.personaId, id, d.data.nome, d.data.colore.toLowerCase(), d.data.gruppo, acc.personaId),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: `persone/${acc.personaId}/aree/${id}` }),
  ]);
  return c.json(await leggiArea(db, acc.personaId, id), 201);
});

profilo.patch('/persone/:id/aree/:area', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere', { anagrafica: true });
  if (acc instanceof Response) return acc;
  const area = c.req.param('area');
  const db = c.env.DB;
  if (!(await leggiArea(db, acc.personaId, area))) return c.json({ errore: 'Non trovato' }, 404);
  const d = ModificaArea.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  if (d.data.nome) {
    const altre = (await db.prepare('SELECT id, nome FROM aree WHERE persona_id = ? AND id <> ?').bind(acc.personaId, area).all<{ id: string; nome: string }>()).results;
    if (altre.some((a) => normalizzaNome(a.nome) === normalizzaNome(d.data.nome!))) return c.json({ errore: "Esiste già un'area con questo nome" }, 409);
  }
  const campi = (['nome', 'colore', 'gruppo'] as const).filter((k) => d.data[k] !== undefined);
  await db.batch([
    db.prepare(`UPDATE aree SET ${campi.map((k) => `${k} = ?`).join(', ')} WHERE persona_id = ? AND id = ?`).bind(...campi.map((k) => (k === 'colore' ? d.data[k]!.toLowerCase() : d.data[k]!)), acc.personaId, area),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: `persone/${acc.personaId}/aree/${area}` }),
  ]);
  return c.json(await leggiArea(db, acc.personaId, area));
});

/** Discipline aggiunte a mano, per area. */
profilo.get('/persone/:id/discipline', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const r = await c.env.DB.prepare('SELECT area_id, nome FROM discipline_extra WHERE persona_id = ? ORDER BY area_id, nome').bind(acc.personaId).all();
  return c.json(r.results);
});

profilo.post('/persone/:id/discipline', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere', { anagrafica: true });
  if (acc instanceof Response) return acc;
  const d = NuovaDisciplina.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  if (!(await leggiArea(c.env.DB, acc.personaId, d.data.area_id))) return c.json({ errore: 'Area non valida' }, 400);
  await c.env.DB.prepare('INSERT INTO discipline_extra (persona_id, area_id, nome) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').bind(acc.personaId, d.data.area_id, d.data.nome).run();
  return c.json(d.data, 201);
});

profilo.delete('/persone/:id/discipline/:area/:nome', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere', { anagrafica: true });
  if (acc instanceof Response) return acc;
  await c.env.DB.prepare('DELETE FROM discipline_extra WHERE persona_id = ? AND area_id = ? AND nome = ?').bind(acc.personaId, c.req.param('area'), c.req.param('nome')).run();
  return c.json({ eliminato: true });
});
