/*
 * Annulla (12/12/2026, «un log di ogni azione con la possibilità di annullare»).
 * Ogni azione che si sa invertire lascia qui la sua inversa: la barra in basso la offre per qualche
 * secondo e la cronologia la tiene per tutta la sessione. Niente viene salvato nel database: per
 * invertire si usano i dati com'erano prima, che l'app ha già in memoria. Le azioni che non si possono
 * invertire senza perdere qualcosa (eliminare, «non è stata fatta», scartare) non lasciano un annulla.
 */
import type { Dati } from './dati';

export type Annullabile = { id: number; quando: number; testo: string; chiave: string; annulla: () => Promise<unknown>; fatto?: boolean; superata?: boolean };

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
 * Registra l'inversa di un'azione riuscita. Passi di fila sulla stessa cosa (togli la data, poi metti
 * la scadenza) diventano una sola voce, che si annulla per intero tornando a com'era prima del primo:
 * annullare solo l'ultimo lascerebbe la cosa a metà (prova del 13/12: data e ora perse).
 */
const UNISCI_MS = 2 * 60 * 1000;
export function registraAnnulla(testo: string, chiave: string, annulla: () => Promise<unknown>) {
  const ora = Date.now();
  const ultima = pila[0];
  if (ultima && !ultima.fatto && ultima.chiave === chiave && ora - ultima.quando < UNISCI_MS) {
    const prima = ultima.annulla;
    const t = ultima.testo.includes(', poi ') ? ultima.testo.split(', poi ')[0]! : ultima.testo;
    pila = [{ ...ultima, quando: ora, testo: `${t}, poi ${testo.charAt(0).toLowerCase()}${testo.slice(1)}`, annulla: async () => { await annulla(); await prima(); } }, ...pila.slice(1)];
  } else {
    /* una nuova azione sulla stessa cosa rende vecchie le precedenti: si annulla solo l'ultima (prova del 13/12:
       «Annulla» proposto su «segnata» dopo che la dose era già stata tolta) */
    pila = [{ id: ++n, quando: ora, testo, chiave, annulla }, ...pila.map((y) => (y.chiave === chiave && !y.fatto ? { ...y, superata: true } : y))].slice(0, 30);
  }
  avvisa();
}

/**
 * La cosa a cui si riferisce l'annulla c'è ancora? Se nel frattempo è stata eliminata, annullare
 * darebbe solo un errore: l'annulla non si offre più.
 */
export function esiste(chiave: string): boolean {
  if (!dati) return true;
  const [t, a, b] = chiave.split('/');
  const c = (l: { id: string }[], id?: string) => Boolean(id && l.some((x) => x.id === id));
  switch (t) {
    case 'agenda': return c(dati.agenda, a) || c(dati.nonSiFa ?? [], a);
    case 'nonsifa': return c(dati.nonSiFa ?? [], a) || c(dati.agenda, a);
    case 'eventi': return c(dati.eventi, a);
    case 'farmaci': case 'dose': return c(dati.farmaci, a);
    case 'condizioni': return c(dati.condizioni, a);
    case 'cond': return c(dati.condizioni, a) && c(dati.eventi, b);
    case 'coll': return (c(dati.eventi, a) || c(dati.agenda, a)) && (c(dati.eventi, b) || c(dati.agenda, b));
    default: return true;
  }
}

export async function esegui(id: number) {
  const x = pila.find((y) => y.id === id);
  if (!x || x.fatto) return;
  if (x.superata) throw new Error('Su questa cosa c’è stata un’azione dopo: annulla prima quella.');
  if (!esiste(x.chiave)) throw new Error('Non si può annullare: quella cosa nel frattempo è stata eliminata.');
  pila = pila.map((y) => (y.id === id ? { ...y, fatto: true } : y)); avvisa();
  try { await x.annulla(); } catch (e) { pila = pila.map((y) => (y.id === id ? { ...y, fatto: false } : y)); avvisa(); throw e; }
}
