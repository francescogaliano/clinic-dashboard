/*
 * Chi può fare cosa dentro uno spazio. Dal 17/12/2026 (0049) uno spazio è la lista di chi vede UNA scheda: la famiglia non dà poteri.
 * Chi ha «solo le emergenze» per queste funzioni non c'è: ogni rotta gli risponde 404, tranne `GET /persone/:id/emergenza`.
 *
 * Regola di base: a chi non è membro di uno spazio si risponde 404, non 403.
 * Un 403 confermerebbe che lo spazio (o la persona) esiste.
 */
import { maggiorenneDal, oggiRoma, type Ruolo } from '@quadro/shared';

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
  const r = await db.prepare('SELECT ruolo FROM membri WHERE spazio_id = ? AND utente_id = ? AND solo_emergenze = 0')
    .bind(spazioId, utenteId).first<{ ruolo: Ruolo }>();
  return r?.ruolo ?? null;
}

/** Lo spazio di una persona e il ruolo dell'utente in quello spazio (null se non membro o persona inesistente). */
export async function ruoloSullaPersona(db: D1Database, personaId: string, utenteId: string): Promise<{ spazioId: string; ruolo: Ruolo; stato: 'bozza' | 'attiva' } | null> {
  const r = await db.prepare(
    `SELECT p.spazio_id, p.stato, m.ruolo FROM persone p
     JOIN membri m ON m.spazio_id = p.spazio_id AND m.utente_id = ? AND m.solo_emergenze = 0
     WHERE p.id = ?`,
  ).bind(utenteId, personaId).first<{ spazio_id: string; ruolo: Ruolo; stato: 'bozza' | 'attiva' }>();
  return r ? { spazioId: r.spazio_id, ruolo: r.ruolo, stato: r.stato } : null;
}

/**
 * È la persona della scheda, e decide da sola su tutti (delegati compresi)? Se a riconoscerla è stato un delegato (aggiunto_da) e non un
 * codice alla sua email o un documento, per i primi 7 giorni verso gli ALTRI delegati valgono ancora le conferme: così nessuno
 * scavalca un altro delegato facendo entrare un proprio indirizzo come se fosse la persona.
 */
export async function decideLei(db: D1Database, spazioId: string, utenteId: string): Promise<boolean> {
  const r = await db.prepare(`SELECT m.aggiunto_da, m.titolare_dal FROM persone p JOIN membri m ON m.spazio_id = p.spazio_id AND m.utente_id = p.di_utente
    WHERE p.spazio_id = ? AND p.di_utente = ?`).bind(spazioId, utenteId).first<{ aggiunto_da: string | null; titolare_dal: string | null }>();
  if (!r) return false;
  return !r.aggiunto_da || !r.titolare_dal || Date.parse(r.titolare_dal) <= Date.now() - 7 * 86_400_000;
}

/** Di chi è la scheda di questo spazio, se ha un account. */
export const titolareDelloSpazio = async (db: D1Database, spazioId: string) =>
  (await db.prepare('SELECT di_utente FROM persone WHERE spazio_id = ? AND di_utente IS NOT NULL LIMIT 1').bind(spazioId).first<{ di_utente: string }>())?.di_utente ?? null;

export type FarEntrare = 'si' | 'no' | 'titolare' | 'permesso' | 'rappresentante';

/** Decideva un genitore e ha compiuto 18 anni? Il giorno, o null (doc 39, punto 4). */
export async function maggiorenneDi(db: D1Database, personaId: string): Promise<string | null> {
  const p = await db.prepare('SELECT base_giuridica, nato FROM persone WHERE id = ?').bind(personaId).first<{ base_giuridica: string | null; nato: string | null }>();
  if (!p || p.base_giuridica !== 'rappresentante_legale') return null;
  const t = (await db.prepare('SELECT tipo FROM rappresentanti WHERE persona_id = ? AND tolto IS NULL').bind(personaId).all<{ tipo: string }>()).results.map((r) => r.tipo);
  return maggiorenneDal(p, t, oggiRoma());
}

/** È uno dei rappresentanti legali, ancora in carica, di questa persona (0058)? */
export const eRappresentante = async (db: D1Database, personaId: string, utenteId: string) =>
  Boolean(await db.prepare('SELECT 1 FROM rappresentanti WHERE persona_id = ? AND utente_id = ? AND tolto IS NULL').bind(personaId, utenteId).first());
/**
 * Può far entrare qualcuno in questa scheda? Sempre chi ne è il titolare. Un delegato sì, finché il titolare lo lascia libero e
 * il permesso della persona lo dice (il testo con la delega). In bozza sì: si indicano le persone PRIMA di chiedere il permesso.
 * Se per la persona decide un rappresentante legale, decide lui (0058): un delegato che non lo è risponde «rappresentante».
 */
export async function farEntrare(db: D1Database, personaId: string, utenteId: string, conDelega: readonly string[]): Promise<FarEntrare> {
  const p = await db.prepare(`SELECT p.spazio_id, p.di_utente, p.delega_libera, p.stato, p.base_giuridica, m.ruolo, s.prova FROM persone p JOIN spazi s ON s.id = p.spazio_id
    JOIN membri m ON m.spazio_id = p.spazio_id AND m.utente_id = ? AND m.solo_emergenze = 0 WHERE p.id = ?`).bind(utenteId, personaId)
    .first<{ spazio_id: string; di_utente: string | null; delega_libera: number; stato: string; base_giuridica: string | null; ruolo: Ruolo; prova: number }>();
  if (!p || p.prova || !puo(p.ruolo, 'gestire')) return 'no';
  /* la persona decide lei; se a riconoscerla è stato un delegato, nei primi 7 giorni vale il permesso come per gli altri */
  if (p.di_utente === utenteId && await decideLei(db, p.spazio_id, utenteId)) return 'si';
  if (!p.delega_libera && p.di_utente !== utenteId) return 'titolare';
  if (p.base_giuridica === 'rappresentante_legale') {
    // a 18 anni decide lei o lui: finché non dà il suo permesso, non entra nessun altro
    if (await maggiorenneDi(db, personaId)) return 'permesso';
    return (await eRappresentante(db, personaId, utenteId)) ? 'si' : 'rappresentante';
  }
  if (p.stato === 'bozza') return 'si';
  const k = await db.prepare(`SELECT 1 FROM consensi WHERE persona_id = ? AND prova <> '' AND revocato IS NULL AND versione_documento IN (${conDelega.map(() => '?').join(', ')}) LIMIT 1`)
    .bind(personaId, ...conDelega).first();
  return k ? 'si' : 'permesso';
}

/**
 * Di chi posso vedere l'email: chi è in una famiglia con me. Degli altri che seguono una scheda si vede solo il nome, salvo i delegati
 * e la persona della scheda, che devono sapere a chi danno accesso.
 */
export const emailNote = async (db: D1Database, utenteId: string) => new Set((await db.prepare(`SELECT DISTINCT a.utente_id AS u FROM famiglie_membri a
  JOIN famiglie_membri b ON b.famiglia_id = a.famiglia_id AND b.utente_id = ?`).bind(utenteId).all<{ u: string }>()).results.map((r) => r.u).concat(utenteId));
export const conEmail = (m: { nome: string; email: string }, si: boolean) => (si ? { nome: m.nome, email: m.email } : { nome: m.nome || 'Senza nome', email: '' });

/** Il nome che uno si è dato, per metterlo in un'email a un altro: senza indirizzi, link né andate a capo (se no il messaggio lo scrive lui). */
export function nomePulito(nome: string): string {
  const n = nome.replace(/\s+/g, ' ').trim().slice(0, 60);
  return /[/@<>:]|www\.|\w\.\w{2,}/i.test(n) ? '' : n;
}

/** Il permesso della persona c'è ed è valido (o la scheda è ancora in bozza e si sta preparando), e non è già maggiorenne chi era rappresentato. */
export async function permessoVivo(db: D1Database, personaId: string): Promise<boolean> {
  if (await maggiorenneDi(db, personaId)) return false;
  return Boolean(await db.prepare(`SELECT 1 FROM persone p WHERE p.id = ? AND (p.stato = 'bozza'
    OR EXISTS (SELECT 1 FROM consensi k WHERE k.persona_id = p.id AND k.prova <> '' AND k.revocato IS NULL))`).bind(personaId).first());
}
