/**
 * Passi che nascono da piu' passi (migrazione 0012).
 *
 * `origine_id` resta l'origine principale; `anche_da` sono le origini in piu'.
 * Le origini sono sempre eventi della STESSA persona, mai il passo stesso, e
 * non devono chiudere un giro (A nasce da B che nasce da A): il database
 * controlla che esistano, l'API il resto.
 */

type Figlio = { evento_id: string } | { scadenza_id: string };

/** Origini in piu' di eventi e impegni di una persona. */
export async function caricaProvenienze(db: D1Database, personaId: string) {
  const r = await db.prepare('SELECT da_id, evento_id, scadenza_id FROM provenienze WHERE persona_id = ? ORDER BY da_id')
    .bind(personaId).all<{ da_id: string; evento_id: string | null; scadenza_id: string | null }>();
  const eventi = new Map<string, string[]>(), impegni = new Map<string, string[]>();
  for (const x of r.results) {
    const m = x.evento_id ? eventi : impegni, k = (x.evento_id ?? x.scadenza_id)!;
    m.set(k, [...(m.get(k) ?? []), x.da_id]);
  }
  return { eventi, impegni };
}

/**
 * Le origini proposte per un passo sono valide? Restituisce il messaggio
 * d'errore o null. Per un evento controlla anche che non si chiuda un giro.
 */
export async function controllaOrigini(db: D1Database, personaId: string, origini: string[], eventoId?: string): Promise<string | null> {
  const ids = [...new Set(origini)];
  if (!ids.length) return null;
  if (eventoId && ids.includes(eventoId)) return "Un passo non puo' nascere da se stesso";
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM eventi WHERE persona_id = ? AND id IN (${ids.map(() => '?').join(',')})`)
    .bind(personaId, ...ids).first<{ n: number }>();
  if (r?.n !== ids.length) return "Passo d'origine non valido";
  if (eventoId) {
    /* risalendo dalle origini non si deve tornare all'evento stesso */
    const genitori = new Map<string, string[]>();
    const archi = await db.batch([
      db.prepare('SELECT id AS figlio, origine_id AS da FROM eventi WHERE persona_id = ? AND origine_id IS NOT NULL').bind(personaId),
      db.prepare('SELECT evento_id AS figlio, da_id AS da FROM provenienze WHERE persona_id = ? AND evento_id IS NOT NULL').bind(personaId),
    ]);
    for (const x of archi.flatMap((a) => a.results as { figlio: string; da: string }[])) genitori.set(x.figlio, [...(genitori.get(x.figlio) ?? []), x.da]);
    const visti = new Set<string>(), coda = [...ids];
    while (coda.length) {
      const cur = coda.pop()!;
      if (cur === eventoId) return "Collegamento circolare: questo passo e' gia' all'origine di uno da cui vorresti farlo nascere";
      if (visti.has(cur)) continue;
      visti.add(cur);
      coda.push(...(genitori.get(cur) ?? []));
    }
  }
  return null;
}

/** Sostituisce le origini in piu' di un passo (senza ripetere l'origine principale). */
export function istruzioniProvenienze(db: D1Database, personaId: string, figlio: Figlio, ancheDa: string[], principale: string | null): D1PreparedStatement[] {
  const [col, id] = 'evento_id' in figlio ? ['evento_id', figlio.evento_id] : ['scadenza_id', figlio.scadenza_id];
  const lista = [...new Set(ancheDa)].filter((x) => x !== principale);
  return [
    db.prepare(`DELETE FROM provenienze WHERE ${col} = ?`).bind(id),
    ...lista.map((da) => db.prepare(`INSERT INTO provenienze (persona_id, da_id, ${col}) VALUES (?, ?, ?)`).bind(personaId, da, id)),
  ];
}
