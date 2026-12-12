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

/**
 * Cosa portare a una visita: i passi chiesti dalla visita precedente lungo la catena (i suoi figli
 * diretti, tranne la visita stessa). `visita` è null se prima non c'è nessuna visita.
 */
export function daPortare<R extends Legata<R>>(righe: R[], r: R, eVisita: (x: R) => boolean, ePasso: (x: R) => boolean): { visita: R | null; chiesti: R[] } {
  const prima = catenaDi(r).slice(0, -1).reverse();
  const visita = prima.find(eVisita) ?? null;
  if (!visita) return { visita: null, chiesti: [] };
  return { visita, chiesti: righe.filter((x) => x.padre === visita && x !== r && ePasso(x)) };
}
