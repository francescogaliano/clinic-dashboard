/*
 * Annulla (12/12/2026, «un log di ogni azione con la possibilità di annullare»).
 * Ogni azione che si sa invertire lascia qui la sua inversa: la barra in basso la offre per qualche
 * secondo e la cronologia la tiene per tutta la sessione. Niente viene salvato nel database: per
 * invertire si usano i dati com'erano prima, che l'app ha già in memoria. Le azioni che non si possono
 * invertire senza perdere qualcosa (eliminare, «non è stata fatta», scartare) non lasciano un annulla.
 */
import type { Dati } from './dati';

export type Annullabile = { id: number; quando: number; testo: string; chiave: string; annulla: () => Promise<unknown>; fatto?: boolean };

let dati: Dati | null = null;
/** I dati com'erano prima dell'azione: Quadro li aggiorna a ogni caricamento. */
export const impostaDati = (d: Dati | null) => { dati = d; };
export const datiOra = () => dati;

let pila: Annullabile[] = [];
let n = 0;
const ascolta = new Set<() => void>();
const avvisa = () => ascolta.forEach((f) => f());
export const iscriviti = (f: () => void) => { ascolta.add(f); return () => { ascolta.delete(f); }; };
export const annullabili = () => pila;

/**
 * Registra l'inversa di un'azione riuscita. Due passi sulla stessa cosa a meno di 3 secondi di
 * distanza (togli la data, poi metti la scadenza) diventano una sola voce: si annullano insieme.
 */
export function registraAnnulla(testo: string, chiave: string, annulla: () => Promise<unknown>) {
  const ora = Date.now();
  const ultima = pila[0];
  if (ultima && !ultima.fatto && ultima.chiave === chiave && ora - ultima.quando < 3000) {
    const prima = ultima.annulla;
    pila = [{ ...ultima, quando: ora, annulla: async () => { await annulla(); await prima(); } }, ...pila.slice(1)];
  } else pila = [{ id: ++n, quando: ora, testo, chiave, annulla }, ...pila].slice(0, 30);
  avvisa();
}

export async function esegui(id: number) {
  const x = pila.find((y) => y.id === id);
  if (!x || x.fatto) return;
  pila = pila.map((y) => (y.id === id ? { ...y, fatto: true } : y)); avvisa();
  try { await x.annulla(); } catch (e) { pila = pila.map((y) => (y.id === id ? { ...y, fatto: false } : y)); avvisa(); throw e; }
}
