/*
 * La scheda Oggi: cosa c'è da fare, in fila. Logica pura, senza React (prove in apps/api/test/oggi.test.ts).
 * Stato di ogni cosa, come sul binario: in ritardo, oggi, in programma. Niente giudizi (regola 5):
 * qui si mettono in fila impegni e dosi già registrati, nessun valore viene valutato.
 */

/** Un impegno ridotto a ciò che serve per metterlo in fila. */
export type ImpegnoFila = { id: string; data: string | null; entro: string | null; ora: string; fatto: boolean };
/** Una dose prevista oggi. */
export type DoseFila = { farmaco: string; ora: string; presa: boolean };

export type Stato = 'ritardo' | 'oggi' | 'poi';
export type Cosa =
  | { k: string; tipo: 'impegno'; id: string; stato: Stato; quando: string }
  | { k: string; tipo: 'dose'; farmaco: string; ora: string; stato: 'oggi'; quando: string };

/** Quanti giorni avanti guarda Oggi. */
export const ORIZZONTE = 45;

const piu = (iso: string, giorni: number) => {
  const [a, m, g] = iso.split('-').map(Number) as [number, number, number];
  const d = new Date(Date.UTC(a, m - 1, g + giorni));
  return d.toISOString().slice(0, 10);
};

/**
 * In fila: prima ciò che è in ritardo (dal più vecchio), poi gli impegni di oggi (per ora), poi le
 * medicine ancora da prendere (per ora), poi ciò che viene entro l'orizzonte. Un impegno «da fissare
 * entro» conta per la sua scadenza: se è passata, è in ritardo. Senza data né scadenza non entra.
 */
export function inFila(impegni: ImpegnoFila[], dosi: DoseFila[], oggi: string): Cosa[] {
  const fine = piu(oggi, ORIZZONTE);
  const imp = impegni.filter((s) => !s.fatto).map((s) => {
    const quando = s.data ?? s.entro ?? '';
    const stato: Stato = quando < oggi ? 'ritardo' : quando === oggi ? 'oggi' : 'poi';
    return { k: `i:${s.id}`, tipo: 'impegno' as const, id: s.id, stato, quando, ora: s.data ? s.ora : '' };
  }).filter((x) => x.quando && x.quando <= fine);
  const ordine = (a: { quando: string; ora: string }, b: { quando: string; ora: string }) =>
    a.quando.localeCompare(b.quando) || (a.ora || '99').localeCompare(b.ora || '99');
  const ritardo = imp.filter((x) => x.stato === 'ritardo').sort(ordine);
  const oggiImp = imp.filter((x) => x.stato === 'oggi').sort(ordine);
  const poi = imp.filter((x) => x.stato === 'poi').sort(ordine);
  const daPrendere = dosi.filter((x) => !x.presa).sort((a, b) => a.ora.localeCompare(b.ora))
    .map((x): Cosa => ({ k: `d:${x.farmaco}|${x.ora}`, tipo: 'dose', farmaco: x.farmaco, ora: x.ora, stato: 'oggi', quando: oggi }));
  const senzaOra = (x: (typeof imp)[number]): Cosa => ({ k: x.k, tipo: 'impegno', id: x.id, stato: x.stato, quando: x.quando });
  return [...ritardo.map(senzaOra), ...oggiImp.map(senzaOra), ...daPrendere, ...poi.map(senzaOra)];
}

/** La frase in cima: lo stato della giornata in parole, senza giudizi. */
export function frase(n: { ritardo: number; impegniOggi: number; dosiDaPrendere: number }): string {
  const parole = ['', 'Una', 'Due', 'Tre', 'Quattro', 'Cinque', 'Sei', 'Sette', 'Otto', 'Nove', 'Dieci'];
  const num = (k: number) => parole[k] ?? String(k);
  const parti: string[] = [];
  if (n.ritardo) parti.push(n.ritardo === 1 ? 'Una cosa è rimasta indietro.' : `${num(n.ritardo)} cose sono rimaste indietro.`);
  if (n.impegniOggi) parti.push(n.impegniOggi === 1 ? 'Oggi c’è un impegno.' : `Oggi ci sono ${num(n.impegniOggi).toLowerCase()} impegni.`);
  if (n.dosiDaPrendere) parti.push(n.dosiDaPrendere === 1 ? 'C’è ancora una medicina da prendere.' : `Ci sono ancora ${num(n.dosiDaPrendere).toLowerCase()} medicine da prendere.`);
  return parti.join(' ') || 'Niente da fare oggi.';
}

/** Le settimane (da lunedì) del mese di `oggi`: ogni giorno come AAAA-MM-GG, null fuori dal mese. */
export function settimaneDelMese(oggi: string): (string | null)[][] {
  const [a, m] = oggi.split('-').map(Number) as [number, number];
  const primo = new Date(Date.UTC(a, m - 1, 1));
  const giorni = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const vuoti = (primo.getUTCDay() + 6) % 7;
  const celle: (string | null)[] = [...Array(vuoti).fill(null)];
  for (let g = 1; g <= giorni; g++) celle.push(`${a}-${String(m).padStart(2, '0')}-${String(g).padStart(2, '0')}`);
  while (celle.length % 7) celle.push(null);
  const out: (string | null)[][] = [];
  for (let i = 0; i < celle.length; i += 7) out.push(celle.slice(i, i + 7));
  return out;
}
