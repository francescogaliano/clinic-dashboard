/*
 * «Prova con una famiglia inventata» (17/12/2026). Chi entra può vedere l'app piena prima di scriverci i propri dati: una nonna e un
 * bambino che non esistono, con date sempre vicine a oggi (famiglia-inventata.ts).
 *
 * È una famiglia come le altre, con tre differenze che tengono lontani i dati veri:
 *  - dentro non si invita, non si aggiungono né spostano persone, non si caricano file e non si cambia chi sono le due persone;
 *  - non ha consensi né base giuridica: non c'è nessuno a cui chiederli. Per questo non può diventare una famiglia vera;
 *  - si toglie con un tocco, subito e tutta; altrimenti da sola dopo 14 giorni.
 */
import { Hono, type Context } from 'hono';
import { AREE_BASE } from '@quadro/shared';
import type { Contesto, Env } from './env';
import { richiediUtente } from './accesso';
import { oggiRoma } from './comuni';
import { nuovoId } from './cripto';
import { eliminaPersona } from './cancellazioni';
import { famigliaInventata, type Riga } from './famiglia-inventata';
import { voceRegistro } from './registro';
import { motivoAccountNonValido } from './spazi';

export const prova = new Hono<Contesto>();
prova.use('/famiglia-di-prova', richiediUtente);

export const GIORNI_PROVA = 14;
export const E_DI_PROVA = { errore: 'È la famiglia inventata, per provare: qui non si mettono persone, file o inviti veri. Per i tuoi comincia una famiglia nuova' } as const;

/** Questa famiglia è quella inventata? */
export const famigliaInProva = async (db: D1Database, famigliaId: string) =>
  Boolean(await db.prepare('SELECT 1 FROM spazi_famiglie x JOIN spazi s ON s.id = x.spazio_id WHERE x.famiglia_id = ? AND s.prova = 1 LIMIT 1').bind(famigliaId).first());

/** Questo gruppo è la famiglia inventata? */
export const inProva = async (db: D1Database, spazioId: string) => Boolean(await db.prepare('SELECT 1 FROM spazi WHERE id = ? AND prova = 1').bind(spazioId).first());

const laMia = (db: D1Database, utente: string) => db.prepare('SELECT id FROM spazi WHERE creato_da = ? AND prova = 1').bind(utente).first<{ id: string }>();

prova.post('/famiglia-di-prova', async (c) => {
  const io = c.get('utente'), db = c.env.DB;
  const motivo = await motivoAccountNonValido(db, io.id);
  if (motivo) return c.json({ errore: motivo, riaccettare: true }, 403);
  const gia = await laMia(db, io.id);
  if (gia) return rispondi(c, gia.id, 200);
  try { return rispondi(c, await creaFamigliaInventata(db, io.id), 201); } catch (x) {
    /* due tocchi insieme: vince il primo (indice spazi_prova_una) */
    const altra = await laMia(db, io.id);
    if (!altra) throw x;
    return rispondi(c, altra.id, 200);
  }
});

/** Ada e Leo per questo utente, in una transazione sola. La usa anche la demo (demo.ts). */
export async function creaFamigliaInventata(db: D1Database, utenteId: string): Promise<string> {
  const spazioId = nuovoId('sp'), ora = new Date().toISOString(), oggi = oggiRoma();
  const lista: D1PreparedStatement[] = [
    db.prepare('INSERT INTO famiglie (id, nome, creato, creato_da) VALUES (?, ?, ?, ?)').bind('fam_' + spazioId, 'Famiglia inventata', ora, utenteId),
    db.prepare('INSERT INTO famiglie_membri (famiglia_id, utente_id, aggiunto) VALUES (?, ?, ?)').bind('fam_' + spazioId, utenteId, ora),
    db.prepare('INSERT INTO spazi (id, nome, creato, creato_da, prova) VALUES (?, ?, ?, ?, 1)').bind(spazioId, 'Famiglia inventata', ora, utenteId),
    db.prepare('INSERT INTO spazi_famiglie (spazio_id, famiglia_id) VALUES (?, ?)').bind(spazioId, 'fam_' + spazioId),
    db.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto, titolare_dal) VALUES (?, ?, 'titolare', ?, ?)").bind(spazioId, utenteId, ora, ora),
    voceRegistro(db, { utenteId: utenteId, spazioId, azione: 'creazione', risorsa: 'spazi/' + spazioId, dettaglio: { prova: true } }),
  ];
  /* un millisecondo fra una persona e l'altra: l'ordine nell'elenco è quello in cui sono scritte */
  famigliaInventata(oggi, nuovoId).forEach((p, i) => {
    const personaId = p.persona.id as string;
    const creato = new Date(Date.parse(ora) + i).toISOString();
    lista.push(inserisci(db, 'persone', { ...p.persona, spazio_id: spazioId, stato: 'attiva', creato, modificato: creato }),
      inserisci(db, 'parentele', { persona_id: personaId, utente_id: utenteId, relazione: p.relazione }),
      ...AREE_BASE.map((a, n) => inserisci(db, 'aree', { persona_id: personaId, id: a.id, nome: a.nome, colore: a.colore, gruppo: a.gruppo, ordine: n })),
      ...p.righe.map(([t, r]) => inserisci(db, t, r)),
      voceRegistro(db, { utenteId: utenteId, spazioId, personaId, azione: 'creazione', risorsa: 'persone/' + personaId, dettaglio: { prova: true } }));
  });
  await db.batch(lista);
  return spazioId;
}

/* i nomi di tabelle e colonne vengono solo dal codice (famiglia-inventata.ts), mai da una richiesta */
export const inserisci = (db: D1Database, tabella: string, r: Riga) =>
  db.prepare(`INSERT INTO ${tabella} (${Object.keys(r).join(', ')}) VALUES (${Object.keys(r).map(() => '?').join(', ')})`).bind(...Object.values(r));

async function rispondi(c: Context<Contesto>, spazioId: string, stato: 200 | 201) {
  const r = (await c.env.DB.prepare('SELECT id, nome FROM persone WHERE spazio_id = ? ORDER BY creato').bind(spazioId).all<{ id: string; nome: string }>()).results;
  return c.json({ spazio_id: spazioId, persone: r }, stato);
}

/** Via tutta, subito: non c'è niente da proteggere, e nessun altro la vede. */
export async function togliProva(env: Env, spazioId: string, utenteId: string | null, motivo: string) {
  const db = env.DB;
  if (!(await inProva(db, spazioId))) return;   // mai una famiglia vera, nemmeno per errore
  const ps = (await db.prepare('SELECT id FROM persone WHERE spazio_id = ?').bind(spazioId).all<{ id: string }>()).results;
  for (const p of ps) await eliminaPersona(env, p.id, utenteId, spazioId, motivo);
  await db.batch([
    db.prepare('DELETE FROM famiglie WHERE id IN (SELECT famiglia_id FROM spazi_famiglie WHERE spazio_id = ? AND spazio_id IN (SELECT id FROM spazi WHERE prova = 1))').bind(spazioId),
    db.prepare('DELETE FROM spazi WHERE id = ? AND prova = 1').bind(spazioId),
    voceRegistro(db, { utenteId, spazioId, azione: 'eliminazione', risorsa: 'spazi/' + spazioId, dettaglio: { prova: true, motivo } }),
  ]);
}

prova.delete('/famiglia-di-prova', async (c) => {
  const io = c.get('utente');
  const s = await laMia(c.env.DB, io.id);
  if (s) await togliProva(c.env, s.id, io.id, 'tolta da chi la provava');
  return c.json({ tolta: Boolean(s) });
});

/** Nei lavori programmati: quelle dimenticate. */
export async function togliProveVecchie(env: Env, ora = Date.now(), max = 20): Promise<number> {
  const r = (await env.DB.prepare('SELECT id FROM spazi WHERE prova = 1 AND creato < ? ORDER BY creato LIMIT ?').bind(new Date(ora - GIORNI_PROVA * 86_400_000).toISOString(), max).all<{ id: string }>()).results;
  for (const s of r) await togliProva(env, s.id, null, 'scaduta');
  return r.length;
}
