/*
 * I codici di 6 cifre si reggono sul numero di tentativi. Qui sta l'unico modo di contarli: il tentativo si prende
 * PRIMA di confrontare, in una sola istruzione che il database esegue una alla volta. Con cento richieste nello
 * stesso istante, solo cinque arrivano al confronto (0061: e un codice usato non torna mai nuovo).
 */
export const MAX_TENTATIVI = 5;
type Tabella = 'codici_accesso' | 'consenso_codici';

/** Prende un tentativo. Falso se sono finiti, o se il codice è già stato usato o è scaduto. */
export async function prendiTentativo(db: D1Database, t: Tabella, id: string): Promise<boolean> {
  const r = await db.prepare(`UPDATE ${t} SET tentativi = tentativi + 1 WHERE id = ? AND usato = 0 AND tentativi < ? AND scade > ?`)
    .bind(id, MAX_TENTATIVI, new Date().toISOString()).run();
  return r.meta.changes === 1;
}

/** Il codice era giusto: si usa una volta sola, anche con due richieste insieme. */
export async function usaCodice(db: D1Database, t: Tabella, id: string): Promise<boolean> {
  return (await db.prepare(`UPDATE ${t} SET usato = 1 WHERE id = ? AND usato = 0`).bind(id).run()).meta.changes === 1;
}

/**
 * Prende un tentativo, confronta, e se è giusto usa il codice. Ogni controllo di un codice passa da qui.
 * `confronta` riceve la riga già presa: niente confronto senza tentativo.
 */
export async function provaCodice(db: D1Database, t: Tabella, id: string, confronta: () => Promise<boolean>): Promise<'giusto' | 'sbagliato' | 'finito'> {
  if (!(await prendiTentativo(db, t, id))) return 'finito';
  if (!(await confronta())) return 'sbagliato';
  return (await usaCodice(db, t, id)) ? 'giusto' : 'finito';
}
