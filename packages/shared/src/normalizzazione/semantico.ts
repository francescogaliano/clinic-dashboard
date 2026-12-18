/*
 * Motore semantico locale (sperimentale): candidati per somiglianza di significato.
 *
 * Indipendente dal motore deterministico e senza dipendenze: riceve
 *   - un INDICE precalcolato durante la build (gli embedding di tutti i nomi del
 *     dizionario, quantizzati a 8 bit), e
 *   - una funzione `incorpora` che calcola nel dispositivo gli embedding dei soli
 *     nomi da riconoscere (ONNX Runtime Web nel browser, onnxruntime-node nelle prove).
 * Produce una lista ordinata di candidati: non decide nulla. Le decisioni, la
 * validazione (campione, unita', termini discriminanti) e la possibilita' di
 * astenersi restano in motore.ts, uguali per tutti i passi.
 *
 * Se il modello non c'e' (non scaricato, memoria insufficiente, errore), il motore
 * deterministico funziona da solo: nessun ripiego verso servizi esterni.
 */
import { NOMI, VERSIONE_DIZIONARIO } from './dizionario';
import { analizza, type Analisi } from './testo';
import type { Semantico } from './motore';

export type IndiceSemantico = {
  modello: string;
  /** impronta SHA-256 dei pesi usati per calcolarlo: se il modello cambia, l'indice va rifatto */
  sha256Modello: string;
  dizionario: string;
  dimensione: number;
  scala: number;
  nomi: { voce: string; nome: string }[];
  /** vettori int8 in base64, uno dopo l'altro */
  vettori: string;
};

export type Incorpora = (testi: string[]) => Promise<Float32Array[]>;

const PAROLE_TRATTO: Record<string, string> = {
  hdl: 'hdl', ldl: 'ldl', vldl: 'vldl', non_hdl: 'non hdl', diretta: 'diretta', indiretta: 'indiretta', libero: 'libero',
  percentuale: '%', assoluto: 'assoluti', postprandiale: 'post prandiale', curva: 'curva da carico',
};

/** Il testo che il modello vede: parole della sostanza, termini discriminanti, campione se non e' sangue. */
export function testoPerModello(a: Analisi): string {
  return [a.chiave, ...a.tratti.map((t) => PAROLE_TRATTO[t] ?? t), a.campione && a.campione !== 'sangue' ? a.campione : '']
    .filter(Boolean).join(' ').trim();
}

/** Doc 33, secondo giro: anche l'unita' (l'indice usa quella del dizionario). Spento, il testo e' quello di prima. */
export const conUm = (testo: string, um: string | undefined, si: boolean) => (si && um ? `${testo} (${um})` : testo);

/* ------------------------------------------------------------- indice */

const daBase64 = (s: string): Int8Array => {
  const bin = atob(s);
  const out = new Int8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = (bin.charCodeAt(i) << 24) >> 24;
  return out;
};
const aBase64 = (v: Int8Array): string => {
  let s = '';
  for (let i = 0; i < v.length; i++) s += String.fromCharCode(v[i]! & 0xff);
  return btoa(s);
};

/** Costruisce l'indice del dizionario (si esegue durante la build, non nel dispositivo). */
export async function costruisciIndice(incorpora: Incorpora, modello: string, sha256Modello: string, unita = false): Promise<IndiceSemantico> {
  const nomi = NOMI.map((n) => ({ voce: n.voce.id, nome: n.nome, testo: conUm(testoPerModello(n.a), n.voce.um, unita) }));
  const vettori: Float32Array[] = [];
  for (let i = 0; i < nomi.length; i += 32) vettori.push(...(await incorpora(nomi.slice(i, i + 32).map((n) => n.testo))));
  const dimensione = vettori[0]!.length;
  const max = Math.max(...vettori.map((v) => Math.max(...Array.from(v, Math.abs))));
  const scala = 127 / max;
  const q = new Int8Array(vettori.length * dimensione);
  vettori.forEach((v, i) => v.forEach((x, d) => { q[i * dimensione + d] = Math.round(x * scala); }));
  return { modello, sha256Modello, dizionario: VERSIONE_DIZIONARIO, dimensione, scala, nomi: nomi.map(({ voce, nome }) => ({ voce, nome })), vettori: aBase64(q) };
}

/* ------------------------------------------------------------ ricerca */

/**
 * Prepara il fornitore di candidati per un referto: calcola in un solo passaggio
 * gli embedding dei nomi da riconoscere, poi `normalizza` li interroga senza attese.
 */
export async function preparaSemantico(indice: IndiceSemantico, incorpora: Incorpora, nomiReferto: { nome: string; um?: string; sezione?: string }[], quanti = 5, unita = false): Promise<Semantico> {
  if (indice.dizionario !== VERSIONE_DIZIONARIO) throw new Error(`Indice semantico del dizionario ${indice.dizionario}, in uso ${VERSIONE_DIZIONARIO}: va ricalcolato`);
  const D = indice.dimensione;
  const q = daBase64(indice.vettori);
  const testi = [...new Set(nomiReferto.map((x) => { const t = testoPerModello(analizza(x.nome, { sezione: x.sezione })); return t && conUm(t, x.um, unita); }).filter(Boolean))];
  const vettori = new Map<string, Float32Array>();
  for (let i = 0; i < testi.length; i += 32) {
    const parte = testi.slice(i, i + 32);
    (await incorpora(parte)).forEach((v, j) => vettori.set(parte[j]!, v));
  }
  return (a, ing) => {
    const v = vettori.get(conUm(testoPerModello(a), ing.um, unita));
    if (!v) return [];
    const migliori = new Map<string, { voce: string; punteggio: number; nome: string }>();
    for (let i = 0; i < indice.nomi.length; i++) {
      let s = 0;
      for (let d = 0; d < D; d++) s += v[d]! * q[i * D + d]!;
      s /= indice.scala;
      const n = indice.nomi[i]!;
      const g = migliori.get(n.voce);
      if (!g || g.punteggio < s) migliori.set(n.voce, { voce: n.voce, punteggio: s, nome: n.nome });
    }
    return [...migliori.values()].sort((x, y) => y.punteggio - x.punteggio).slice(0, quanti);
  };
}
