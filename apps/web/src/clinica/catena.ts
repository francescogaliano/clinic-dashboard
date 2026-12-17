/*
 * La catena di un passo del binario («come ci si è arrivati») e cosa portare al medico.
 * Logica pura, senza React e senza tipi dell'app: così si prova da sola (apps/api/test/catena.test.ts).
 * Niente giudizi (regola 5): si mettono in fila passi già registrati, non si valuta nessun esito.
 */
type Legata<R> = { padre: R | null };

/** Dal primo passo del percorso fino a questo, seguendo «nasce da». Un giro nei dati non blocca. */
export function catenaDi<R extends Legata<R>>(r: R): R[] {
  const c: R[] = [];
  for (let x: R | null = r; x && !c.includes(x); x = x.padre) c.unshift(x);
  return c;
}

/** Tutti i passi da cui si arriva qui, non solo il primo filo: un controllo può nascere da due esami e da un'altra visita (17/12/2026). */
export function antenati<R>(r: R, origini: (x: R) => R[]): Set<R> {
  const visti = new Set<R>(), coda = [...origini(r)];
  for (let x = coda.pop(); x !== undefined; x = coda.pop()) { if (x === r || visti.has(x)) continue; visti.add(x); coda.push(...origini(x)); }
  return visti;
}

/**
 * Cosa portare a una visita: i passi chiesti dalla visita precedente lungo la catena (i suoi figli diretti, tranne la visita
 * stessa). Se in mezzo c'è un altro specialista (`altro`: si sa che il medico è diverso), si risale anche a chi l'aveva mandato:
 * gli esami chiesti insieme a quella visita non li ha ancora visti chi li ha chiesti. `visite` è vuoto se prima non ce n'è nessuna.
 */
export function daPortare<R extends Legata<R>>(righe: R[], r: R, eVisita: (x: R) => boolean, ePasso: (x: R) => boolean,
  altro: (a: R, b: R) => boolean = () => false, guardato: (x: R, prima: R) => boolean = () => false): { visite: R[]; chiesti: R[] } {
  const catena = catenaDi(r).slice(0, -1).reverse(), visite: R[] = [];
  for (const v of catena.filter(eVisita)) { if (visite.length && !altro(visite.at(-1)!, v)) break; visite.push(v); }
  return { visite, chiesti: righe.filter((x) => x.padre && visite.includes(x.padre) && x !== r && ePasso(x) && !(eVisita(x) && catena.includes(x)) && !guardato(x, r)) };
}
