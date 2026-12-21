/*
 * Aiuti comuni alle rotte dei dati clinici: lettura del corpo JSON, primo
 * errore di validazione, controllo d'accesso a una persona.
 */
import type { Context } from 'hono';
import { sospesa, rispostaSospesa } from './sospensioni';
import { bodyLimit } from 'hono/body-limit';
import type { Contesto } from './env';
import { puo, ruoloSullaPersona, type Capacita } from './permessi';

export const NON_TROVATO = { errore: 'Non trovato' } as const;
export const MAX_JSON = 512 * 1024; // un referto lungo sta comodo in mezzo megabyte
export const limiteJson = bodyLimit({ maxSize: MAX_JSON, onError: (c) => c.json({ errore: 'Richiesta troppo grande' }, 413) });

export async function leggiJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

export const primoErrore = (e: { issues: { message: string }[] }) => e.issues[0]?.message ?? 'Dati non validi';

export type Accesso = { personaId: string; spazioId: string; stato?: 'bozza' | 'attiva' } | Response;

/** Verifica che l'utente abbia la capacita' sulla persona; altrimenti restituisce la risposta d'errore (404 ai non membri). */
/** Il rifiuto per i dati sanitari su una scheda senza consenso della persona (doc 19, blocco 1). */
export const IN_BOZZA = { errore: 'Manca il permesso della persona: finché non c’è, la scheda è in bozza e si scrive solo l’anagrafica' };

/**
 * `anagrafica`: la scrittura riguarda solo l'anagrafica o l'organizzazione della scheda (ammessa anche in bozza).
 * Senza, ogni scrittura su una persona in bozza è rifiutata: i dati sanitari entrano solo col consenso.
 */
export async function accessoPersona(c: Context<Contesto>, personaId: string, serve: Capacita, opz: { anagrafica?: boolean } = {}): Promise<Accesso> {
  // fallisce in sicurezza: se una rotta è stata montata senza richiediUtente, niente accesso
  const utente = c.get('utente') as Contesto['Variables']['utente'] | undefined;
  if (!utente) return c.json({ errore: 'Accesso richiesto' }, 401);
  const acc = await ruoloSullaPersona(c.env.DB, personaId, utente.id);
  if (!acc || !puo(acc.ruolo, 'leggere')) return c.json(NON_TROVATO, 404);
  { const s = await sospesa(c.env.DB, personaId); if (s) return rispostaSospesa(c, s); }
  if (!puo(acc.ruolo, serve)) return c.json({ errore: 'Il tuo ruolo permette solo di leggere' }, 403);
  if (serve !== 'leggere' && acc.stato === 'bozza' && !opz.anagrafica) return c.json(IN_BOZZA, 403);
  return { personaId, spazioId: acc.spazioId, stato: acc.stato };
}

/** Accesso a una riga di una tabella clinica partendo dal suo id (la riga porta persona_id). */
export async function accessoRiga(c: Context<Contesto>, tabella: 'eventi' | 'analiti' | 'misure' | 'pannelli' | 'farmaci' | 'scadenze' | 'problemi' | 'medici' | 'presidi' | 'passaggi' | 'sintomo_medicine' | 'decorso' | 'terapie' | 'terapia_sedute' | 'terapia_prima' | 'terapia_medicine' | 'terapia_scelte', id: string, serve: Capacita): Promise<Accesso> {
  const r = await c.env.DB.prepare(`SELECT persona_id FROM ${tabella} WHERE id = ?`).bind(id).first<{ persona_id: string }>();
  if (!r) return c.json(NON_TROVATO, 404);
  return accessoPersona(c, r.persona_id, serve);
}

/** La riga appartiene alla persona? (riferimenti fra dati: mai verso un'altra persona) */
export async function dellaPersona(db: D1Database, tabella: 'eventi' | 'analiti' | 'scadenze' | 'medici' | 'allegati' | 'farmaci' | 'problemi', id: string, personaId: string): Promise<boolean> {
  const r = await db.prepare(`SELECT persona_id FROM ${tabella} WHERE id = ?`).bind(id).first<{ persona_id: string }>();
  return r?.persona_id === personaId;
}

/** Il giorno di oggi in Italia (AAAA-MM-GG). Il server ragiona in UTC: tra mezzanotte e l'una (o le due)
 *  il giorno UTC è ancora ieri, e «fatto oggi» sembrerebbe nel futuro. */
export const oggiRoma = (quando: Date = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(quando);
