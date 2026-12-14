/*
 * Chi può fare cosa dentro uno spazio.
 *
 * Regola di base: a chi non è membro di uno spazio si risponde 404, non 403.
 * Un 403 confermerebbe che lo spazio (o la persona) esiste.
 */
import type { Ruolo } from '@quadro/shared';

export type Capacita = 'leggere' | 'scrivere' | 'gestire';

const PERMESSI: Record<Ruolo, readonly Capacita[]> = {
  titolare: ['leggere', 'scrivere', 'gestire'],
  caregiver: ['leggere', 'scrivere'],
  lettore: ['leggere'],
};

export function puo(ruolo: Ruolo | null, capacita: Capacita): boolean {
  return ruolo !== null && PERMESSI[ruolo].includes(capacita);
}

export async function ruoloNelloSpazio(db: D1Database, spazioId: string, utenteId: string): Promise<Ruolo | null> {
  const r = await db.prepare('SELECT ruolo FROM membri WHERE spazio_id = ? AND utente_id = ?')
    .bind(spazioId, utenteId).first<{ ruolo: Ruolo }>();
  return r?.ruolo ?? null;
}

/** Lo spazio di una persona e il ruolo dell'utente in quello spazio (null se non membro o persona inesistente). */
export async function ruoloSullaPersona(db: D1Database, personaId: string, utenteId: string): Promise<{ spazioId: string; ruolo: Ruolo; stato: 'bozza' | 'attiva' } | null> {
  const r = await db.prepare(
    `SELECT p.spazio_id, p.stato, m.ruolo FROM persone p
     JOIN membri m ON m.spazio_id = p.spazio_id AND m.utente_id = ?
     WHERE p.id = ?`,
  ).bind(utenteId, personaId).first<{ spazio_id: string; ruolo: Ruolo; stato: 'bozza' | 'attiva' }>();
  return r ? { spazioId: r.spazio_id, ruolo: r.ruolo, stato: r.stato } : null;
}
