/*
 * Unita' di misura e conversioni.
 *
 * Regola (decisa da Francesco, dicembre 2026): si converte SOLO in modo
 * aritmetico fra unita' della STESSA grandezza (mg/dL <-> g/L, mU/mL <-> U/L,
 * 10^3/µL <-> 10^9/L), e accanto al valore convertito si mostra sempre quello
 * originale. La misura nel database resta com'e' stata stampata: la conversione
 * avviene solo quando si mostra.
 *
 * Fuori dalla regola, di proposito:
 * - massa <-> moli (mg/dL <-> mmol/L): serve la massa molare della sostanza;
 * - mEq/L <-> mmol/L: dipende dalla carica dello ione;
 * - HbA1c % <-> mmol/mol: e' una formula con uno scarto, non un fattore.
 * Per questo sono grandezze diverse qui sotto: non si convertono mai.
 */

export const GRANDEZZE = {
  massa_volume: 'concentrazione in massa',
  sostanza_volume: 'concentrazione in moli',
  equivalenti_volume: 'concentrazione in equivalenti',
  numero_volume: 'conteggio per volume',
  attivita_volume: 'unita\' di attivita\' per volume',
  frazione: 'percentuale',
  frazione_molare: 'frazione in moli',
  volume: 'volume',
  massa: 'massa',
  tempo: 'tempo',
  sedimentazione: 'velocita\' di sedimentazione',
  pressione: 'pressione',
  lunghezza: 'lunghezza',
  filtrazione: 'filtrato per superficie corporea',
  flusso: 'flusso',
  frequenza: 'frequenza',
  massa_superficie: 'massa per superficie',
  temperatura: 'temperatura',
  rapporto: 'rapporto senza unita\'',
} as const;
export type Grandezza = keyof typeof GRANDEZZE;

/* grandezza, fattore verso l'unita' di base della grandezza, grafie riconosciute (gia' normalizzate) */
const TABELLA: [Grandezza, number, ...string[]][] = [
  ['massa_volume', 1, 'g/l'],
  ['massa_volume', 10, 'g/dl', 'gr/dl', 'g/100ml', 'g%'],
  ['massa_volume', 1, 'mg/ml'],
  ['massa_volume', 1e-2, 'mg/dl', 'mg%', 'mg/100ml'],
  ['massa_volume', 1e-3, 'mg/l', 'ug/ml'],
  ['massa_volume', 1e-5, 'ug/dl'],
  ['massa_volume', 1e-6, 'ug/l', 'ng/ml'],
  ['massa_volume', 1e-8, 'ng/dl'],
  ['massa_volume', 1e-9, 'ng/l', 'pg/ml'],
  ['sostanza_volume', 1, 'mol/l'],
  ['sostanza_volume', 1e-3, 'mmol/l'],
  ['sostanza_volume', 1e-6, 'umol/l', 'nmol/ml'],
  ['sostanza_volume', 1e-9, 'nmol/l', 'pmol/ml'],
  ['sostanza_volume', 1e-12, 'pmol/l'],
  ['equivalenti_volume', 1, 'eq/l'],
  ['equivalenti_volume', 1e-3, 'meq/l'],
  ['numero_volume', 1, '/l'],
  ['numero_volume', 1e6, '/ul', '/mm3', 'cellule/ul', 'cell/ul', 'n/ul'],
  ['numero_volume', 1e9, 'e3/ul', 'e3/mm3', 'k/ul', 'e9/l', 'migliaia/ul'],
  ['numero_volume', 1e12, 'e6/ul', 'e6/mm3', 'm/ul', 'e12/l', 'milioni/ul'],
  ['attivita_volume', 1, 'u/l', 'ui/l', 'iu/l', 'mu/ml', 'mui/ml', 'miu/ml'],
  ['attivita_volume', 1e3, 'u/ml', 'ui/ml', 'iu/ml', 'ku/l'],
  ['attivita_volume', 1e-3, 'mu/l', 'mui/l', 'miu/l', 'uu/ml', 'uui/ml', 'uiu/ml'],
  ['frazione', 1e-2, '%'],
  ['frazione', 1, 'l/l'],
  ['frazione_molare', 1e-3, 'mmol/mol'],
  ['volume', 1e-15, 'fl', 'um3'],
  ['volume', 1e-3, 'ml'],
  ['volume', 1e-1, 'dl'],
  ['volume', 1, 'l'],
  ['massa', 1e-12, 'pg'],
  ['massa', 1e-9, 'ng'],
  ['massa', 1e-6, 'ug'],
  ['massa', 1e-3, 'mg'],
  ['massa', 1, 'g', 'gr'],
  ['massa', 1e3, 'kg'],
  ['tempo', 1, 's', 'sec', 'secondi'],
  ['tempo', 60, 'min', 'minuti'],
  ['tempo', 3600, 'h', 'ore'],
  ['sedimentazione', 1, 'mm/h', 'mm/ora', 'mm/1h', 'mm/1ora', 'mm/1aora', 'mm/primaora'],
  ['pressione', 1, 'mmhg'],
  ['pressione', 7.500615758, 'kpa'],
  ['lunghezza', 1e-3, 'mm'],
  ['lunghezza', 1e-2, 'cm'],
  ['lunghezza', 1, 'm'],
  ['filtrazione', 1, 'ml/min/1.73m2', 'ml/min/1,73m2', 'ml/min/1.73mq', 'ml/min/1,73mq'],
  ['flusso', 1, 'ml/min'],
  ['frequenza', 1, '/min', 'bpm', 'battiti/min', 'atti/min'],
  ['massa_superficie', 1, 'kg/m2', 'kg/mq'],
  ['temperatura', 1, '°c'],
  ['rapporto', 1, 'ratio', 'rapporto', 'inr', 'indice'],
];

const UNITA = new Map<string, { grandezza: Grandezza; fattore: number }>();
for (const [grandezza, fattore, ...grafie] of TABELLA) {
  for (const g of grafie) {
    if (UNITA.has(g)) throw new Error(`Unita' ripetuta nella tabella: ${g}`);
    UNITA.set(g, { grandezza, fattore });
  }
}

/**
 * Riduce una unita' scritta a mano a una grafia confrontabile: minuscole, niente
 * spazi, µ/μ/mc -> u, esponenti scritti in tanti modi (x10^3, 10³, 10e3, 10*3)
 * -> e3, «mmc» (millimetri cubi, uso italiano) -> mm3.
 */
export function chiaveUnita(um: string): string {
  let s = um.normalize('NFKC').toLowerCase().replace(/\s+/g, '').replace(/[µμ]/g, 'u');
  s = s.replace(/^(?:x|×|\*)?10(?:\^|e|\*\*|\*)?(\d{1,2})(?=\/)/, 'e$1');
  s = s.replace(/mmc$/, 'mm3').replace(/(^|\/|e\d{1,2})mc(?=[glm])/g, '$1u');
  return s;
}

export type UnitaLetta = { grandezza: Grandezza; fattore: number };

/** La grandezza e il fattore di una unita', o null se non e' riconosciuta (o e' vuota). */
export function leggiUnita(um: string): UnitaLetta | null {
  if (!um.trim()) return null;
  return UNITA.get(chiaveUnita(um)) ?? null;
}

export const grandezzaDi = (um: string): Grandezza | null => leggiUnita(um)?.grandezza ?? null;

/** Due unita' sono la stessa a meno della grafia (mg/dl, mg/dL, MG/DL, mg%). */
export function stessaUnita(a: string, b: string): boolean {
  if (a.trim() === b.trim()) return true;
  const x = leggiUnita(a), y = leggiUnita(b);
  return Boolean(x && y && x.grandezza === y.grandezza && x.fattore === y.fattore);
}

/**
 * Converte un valore da un'unita' a un'altra della stessa grandezza. Restituisce
 * null se una delle due non e' riconosciuta o se le grandezze sono diverse: in
 * quel caso il valore NON si converte e resta separato.
 */
export function converti(valore: number, da: string, a: string): number | null {
  const x = leggiUnita(da), y = leggiUnita(a);
  if (!x || !y || x.grandezza !== y.grandezza) return null;
  if (x.fattore === y.fattore) return valore;
  return Number(((valore * x.fattore) / y.fattore).toPrecision(12));
}
