/*
 * Motore di normalizzazione: dal nome stampato alla voce del dizionario.
 *
 * Quattro esiti:
 *   EXACT_MATCH      nome (o LOINC) identico a meno della normalizzazione, e nessuna incompatibilita'
 *   SUGGESTED_MATCH  nessun nome identico, ma una voce compatibile e' abbastanza simile: SI PROPONE, non si applica
 *   AMBIGUOUS        piu' voci possibili e niente che decida: decide l'utente
 *   UNKNOWN          niente di compatibile: il sistema si astiene
 *
 * Ordine di lavoro:
 *   1. LOINC;  2. nome identico (stessa chiave, stessi termini discriminanti);
 *   3. stesse parole in altro ordine;  4. (facoltativo) somiglianza approssimata;
 *   5. (facoltativo) candidati da un motore semantico esterno a questo file.
 * Ogni candidato, da qualunque passo venga, passa la validazione: campione,
 * grandezza dell'unita', termini discriminanti. La somiglianza non supera MAI
 * un'incompatibilita' esplicita: una voce incompatibile non viene proposta.
 *
 * Il punteggio dei candidati e' una somiglianza, non una probabilita' di
 * correttezza: serve solo a ordinarli. Le soglie vengono dal dataset di
 * sviluppo (bench/), e si verificano sul dataset di validazione.
 */
import { grandezzaDi, leggiUnita, type Grandezza } from '../unita';
import { DIZIONARIO, NOMI, VERSIONE_DIZIONARIO, VOCE, type NomeAnalizzato, type VoceDizionario } from './dizionario';
import { FAMIGLIE, analizza, parolaRigida, type Analisi, type Famiglia, type Tratto } from './testo';

export type Stato = 'EXACT_MATCH' | 'SUGGESTED_MATCH' | 'AMBIGUOUS' | 'UNKNOWN';
export type Tramite = 'loinc' | 'nome' | 'ordine' | 'spazi' | 'parti' | 'fuzzy' | 'semantico';

export type Ingresso = { nome: string; um?: string; loinc?: string | null; sezione?: string };
export type Candidato = { voce: string; punteggio: number; tramite: Tramite; nome: string };
export type Scartato = { voce: string; motivo: string };
export type Esito = {
  stato: Stato;
  /** la voce scelta (EXACT) o proposta (SUGGESTED); null se il sistema si astiene */
  voce: string | null;
  candidati: Candidato[];
  scartati: Scartato[];
  analisi: Analisi;
  dizionario: string;
};

/** Un motore semantico fornisce solo candidati ordinati: la decisione resta qui. */
export type Semantico = (a: Analisi, ingresso: Ingresso) => { voce: string; punteggio: number; nome: string }[];

export type Opzioni = {
  fuzzy?: boolean;
  /** somiglianza minima per proporre (tarata sul dataset di sviluppo) */
  sogliaFuzzy?: number;
  /** distacco minimo fra primo e secondo candidato, altrimenti AMBIGUOUS */
  margine?: number;
  semantico?: Semantico;
  sogliaSemantica?: number;
  margineSemantico?: number;
};

export const PREDEFINITE = { sogliaFuzzy: 0.81, margine: 0, sogliaSemantica: 0.9, margineSemantico: 0.02 } as const;

/* ------------------------------------------------------------ validazione */

const gruppoCampione = (c: string | null) => (c === null || c === 'corpo' ? 'sangue' : c);

/**
 * Incompatibilita' esplicite (escludono la voce in ogni caso) e mancanze
 * (escludono la voce solo dai passi approssimati: un nome identico e' gia' esplicito).
 */
export function valida(v: VoceDizionario, a: Analisi, um: string, nome?: Analisi): { conflitto: string | null; manca: string | null } {
  /* campione non scritto: se il nome stesso indica il campione («Microalbuminuria», «Proteinuria»)
     vale quello della voce; altrimenti si intende sangue */
  const campione = a.campione ?? (nome && !nome.campione ? v.campione : null);
  if (gruppoCampione(campione) !== gruppoCampione(v.campione)) return { conflitto: `campione: ${a.campione ?? 'sangue'} invece di ${v.campione}`, manca: null };
  const u = leggiUnita(um);
  if (u && u.grandezza !== v.proprieta) return { conflitto: `unita' «${um}» di un'altra grandezza (${u.grandezza}, la voce e' ${v.proprieta})`, manca: null };

  const tratti = new Set<Tratto>(a.tratti);
  const vt = new Set<Tratto>(v.tratti);
  /* % o conteggio dall'unita', solo per le voci che si distinguono cosi' */
  if (u && [...vt].some((t) => t === 'percentuale' || t === 'assoluto')) {
    if (u.grandezza === 'frazione') tratti.add('percentuale');
    if (u.grandezza === 'numero_volume') tratti.add('assoluto');
  }
  let manca: string | null = null;
  for (const f of Object.keys(FAMIGLIE) as Famiglia[]) {
    const fam = FAMIGLIE[f] as readonly Tratto[];
    const ti = fam.filter((t) => tratti.has(t));
    const tv = fam.filter((t) => vt.has(t));
    if (ti.length > 1) return { conflitto: `termini in contrasto: ${ti.join(', ')}`, manca: null };
    if (ti.length && !tv.length) return { conflitto: `«${ti[0]}» non e' un termine di questa voce`, manca: null };
    if (ti.length && tv.length && ti[0] !== tv[0]) return { conflitto: `«${ti[0]}» invece di «${tv[0]}»`, manca: null };
    if (!ti.length && tv.length) manca = manca ?? `manca «${tv[0]}»`;
  }
  if (v.richiedeTotale && !a.totale) manca = manca ?? 'manca «totale»';
  return { conflitto: null, manca };
}

/* ------------------------------------------------------------ somiglianza */

/* confusioni tipiche dell'OCR: costano meno di una sostituzione qualsiasi */
const OCR = new Set(['0o', 'o0', '1l', 'l1', '1i', 'i1', 'li', 'il', '5s', 's5', '8b', 'b8', 'rn', 'nr', 'uv', 'vu', 'ce', 'ec', 'ao', 'oa']);

/** Damerau-Levenshtein (trasposizioni adiacenti) con le confusioni dell'OCR a costo ridotto. */
export function distanza(x: string, y: string): number {
  const m = x.length, n = y.length;
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const a = x[i - 1]!, b = y[j - 1]!;
      const sost = a === b ? 0 : OCR.has(a + b) ? 0.4 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + sost);
      if (i > 1 && j > 1 && a === y[j - 2] && x[i - 2] === b) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
    }
  }
  return d[m]![n]!;
}

/* memoria delle somiglianze gia' calcolate: lo stesso nome torna spesso (referti ripetuti, prove) */
const MEMO = new Map<string, number>();
function somiglia(x: string, y: string): number {
  if (!x || !y) return 0;
  const max = Math.max(x.length, y.length);
  /* limite inferiore della distanza: la differenza di lunghezza. Sotto 0.6 non interessa a nessuna soglia */
  if (1 - Math.abs(x.length - y.length) / max < 0.6) return 0;
  const k = x + '\u0000' + y;
  let v = MEMO.get(k);
  if (v === undefined) {
    if (MEMO.size > 20000) MEMO.clear();
    /* «rn» letto al posto di «m» e' la confusione piu' comune dell'OCR */
    v = Math.max(1 - distanza(x, y) / max, x.includes('rn') ? 1 - distanza(x.replace(/rn/g, 'm'), y) / max : 0);
    MEMO.set(k, v);
  }
  return v;
}

/* le sigle e le parole con cifre non si avvicinano: T3 non e' T4, HDL non e' LDL, CA 19-9 non e' Ca */
function rigideUguali(x: string, y: string, soloCifre = false): boolean {
  const rigida = soloCifre ? (p: string) => p.length === 1 || (/\d/.test(p) && parolaRigida(p)) : parolaRigida;
  const rx = x.split(' ').filter(rigida).sort().join(' ');
  const ry = y.split(' ').filter(rigida).sort().join(' ');
  return rx === ry;
}
const CHIAVE_NOME = new Map<string, string>();
const chiaveDi = (nome: string) => { let k = CHIAVE_NOME.get(nome); if (k === undefined) { k = analizza(nome).chiave; CHIAVE_NOME.set(nome, k); } return k; };

/* ----------------------------------------------------------------- motore */

/* parole che, se storpiate, potrebbero nascondere un tratto o il campione */
const DISCRIMINANTI = ['libero', 'libera', 'free', 'diretta', 'diretto', 'indiretta', 'coniugata', 'totale', 'totali', 'urine', 'urinaria', 'urinario',
  'percentuale', 'assoluti', 'assoluto', 'prandiale', 'postprandiale', 'digiuno', 'ionizzato', 'legato', 'rapporto', 'specifico'];

const MODIFICATORI = new Set(['legato', 'libero', 'ionizzato', 'rapporto', 'indice', 'specifico', 'eritrocitario', 'eritrocitari', 'capacita', 'saturazione',
  'clearance', 'escrezione', 'frazione', 'urinario', 'urinaria', 'fecale', 'anticorpi', 'anti', 'ab', 'ag']);

const PER_LOINC = new Map(DIZIONARIO.flatMap((v) => v.loinc.map((l) => [l.codice, v] as const)));

export function normalizza(ing: Ingresso, o: Opzioni = {}): Esito {
  const a = analizza(ing.nome, { sezione: ing.sezione });
  const um = (ing.um ?? '').trim();
  const scartati = new Map<string, string>();
  const esito = (stato: Stato, voce: string | null, candidati: Candidato[]): Esito =>
    ({ stato, voce, candidati: candidati.slice(0, 5), scartati: [...scartati].map(([voce, motivo]) => ({ voce, motivo })), analisi: a, dizionario: VERSIONE_DIZIONARIO });

  /* passi deterministici: il primo che trova qualcosa decide */
  const deterministico = (voci: { v: VoceDizionario; nome: string; tramite: Tramite; an?: Analisi }[]): Esito | null => {
    const ok = new Map<string, Candidato>();
    for (const x of voci) {
      const c = valida(x.v, a, um, x.an);
      if (c.conflitto) { scartati.set(x.v.id, c.conflitto); continue; }
      if (!ok.has(x.v.id)) ok.set(x.v.id, { voce: x.v.id, punteggio: 1, tramite: x.tramite, nome: x.nome });
    }
    if (ok.size === 1) return esito('EXACT_MATCH', [...ok.keys()][0]!, [...ok.values()]);
    if (ok.size > 1) return esito('AMBIGUOUS', null, [...ok.values()]);
    return null;
  };

  /* 1. LOINC */
  if (ing.loinc) {
    const v = PER_LOINC.get(ing.loinc.trim());
    const r = v ? deterministico([{ v, nome: ing.loinc, tramite: 'loinc' }]) : null;
    if (r) return r;
  }

  const stessiTratti = (x: Tratto[]) => x.length === a.tratti.length && x.every((t) => a.tratti.includes(t));
  const totaleOk = (v: VoceDizionario) => !v.richiedeTotale || a.totale;
  /* i tratti del nome, oppure quelli del nome piu' quelli propri della voce:
     «Granulociti neutrofili #» e' il nome «granulociti neutrofili» della voce dei neutrofili contati */
  const trattiOk = (n: NomeAnalizzato) => stessiTratti(n.a.tratti) || stessiTratti([...new Set([...n.a.tratti, ...n.voce.tratti])]);

  /* 2. nome identico;  3. stesse parole in altro ordine;  4. stesse lettere a meno degli spazi */
  if (a.chiave || a.tratti.length) {
    for (const [tramite, campo] of [['nome', 'chiave'], ['ordine', 'chiaveOrdinata'], ['spazi', 'compatta']] as const) {
      const r = deterministico(NOMI.filter((n) => n.a[campo] === a[campo] && trattiOk(n) && totaleOk(n.voce))
        .map((n) => ({ v: n.voce, nome: n.nome, tramite, an: n.a })));
      if (r) return r;
    }
  }

  /* 5. nome composto: «Emoglobina (Hb)», «AST/GOT». Ogni parte con un nome deve portare alla STESSA voce */
  const parti = ing.nome.split(/[()/\[\]]+/).map((p) => p.trim()).filter(Boolean);
  if (parti.length > 1) {
    const esiti = parti.map((p) => ({ p, an: analizza(p) })).filter((x) => x.an.chiave || x.an.tratti.length)
      .map((x) => normalizza({ ...ing, nome: x.p }, { ...o, semantico: undefined }));
    const voci = new Set(esiti.map((e) => (e.stato === 'EXACT_MATCH' || e.stato === 'SUGGESTED_MATCH' ? e.voce : null)));
    if (esiti.length > 1 && voci.size === 1 && !voci.has(null)) {
      const r = deterministico([{ v: VOCE.get([...voci][0]!)!, nome: ing.nome, tramite: 'parti' }]);
      /* «Giobuli rossi (RBC)»: le parti concordano, ma una era solo simile -> resta una proposta */
      if (r && esiti.some((e) => e.stato === 'SUGGESTED_MATCH')) return { ...r, stato: 'SUGGESTED_MATCH' };
      if (r) return r;
    }
  }

  /* 4-5. passi approssimati: solo voci senza conflitti e senza termini mancanti */
  const proposti = new Map<string, Candidato>();
  /* una parola che cambia il significato («Ferro legato», «Peso specifico») deve esserci anche nel candidato */
  const modificatori = a.chiave.split(' ').filter((p) => MODIFICATORI.has(p));
  const conModificatori = (nome: string) => modificatori.every((p) => chiaveDi(nome).split(' ').includes(p));
  const proponibile = (v: VoceDizionario, an?: Analisi) => {
    const c = valida(v, a, um, an);
    if (c.conflitto) { if (!scartati.has(v.id)) scartati.set(v.id, c.conflitto); return false; }
    return !c.manca;
  };
  const aggiungi = (c: Candidato) => { const g = proposti.get(c.voce); if (!g || g.punteggio < c.punteggio) proposti.set(c.voce, c); };

  if (o.fuzzy && a.chiave.replace(/\s/g, '').length >= 5) {
    for (const n of NOMI) {
      if (!n.a.chiave || !rigideUguali(a.chiave, n.a.chiave) || !stessiTratti(n.a.tratti)) continue;
      const s = Math.max(somiglia(a.chiave, n.a.chiave), somiglia(a.chiaveOrdinata, n.a.chiaveOrdinata));
      if (s >= (o.sogliaFuzzy ?? PREDEFINITE.sogliaFuzzy) && conModificatori(n.nome) && proponibile(n.voce, n.a)) aggiungi({ voce: n.voce.id, punteggio: Number(s.toFixed(3)), tramite: 'fuzzy', nome: n.nome });
    }
  }
  if (o.semantico) {
    for (const c of o.semantico(a, ing)) {
      const v = VOCE.get(c.voce);
      /* le cifre devono coincidere anche qui (T3/T4, B6/B12); le sigle senza cifre invece si lasciano al modello */
      if (v && rigideUguali(a.chiave, chiaveDi(c.nome), true) && conModificatori(c.nome) && c.punteggio >= (o.sogliaSemantica ?? PREDEFINITE.sogliaSemantica) && proponibile(v)) aggiungi({ voce: v.id, punteggio: Number(c.punteggio.toFixed(3)), tramite: 'semantico', nome: c.nome });
    }
  }

  const ordinati = [...proposti.values()].sort((x, y) => y.punteggio - x.punteggio);
  if (!ordinati.length) return esito('UNKNOWN', null, []);
  /* un termine discriminante storpiato («T4 libear», «Bilirubina dirctta») non si indovina: si mostrano i candidati, decide l'utente */
  const storpiato = a.chiave.split(' ').find((p) => p.length >= 4 && DISCRIMINANTI.some((w) => p !== w && somiglia(p, w) >= 0.7));
  if (storpiato) { scartati.set('_', `«${storpiato}» potrebbe essere un termine che distingue parametri diversi`); return esito('AMBIGUOUS', null, ordinati); }
  const [primo, secondo] = ordinati;
  const margine = primo!.tramite === 'semantico' ? (o.margineSemantico ?? PREDEFINITE.margineSemantico) : (o.margine ?? PREDEFINITE.margine);
  if (secondo && primo!.punteggio - secondo.punteggio < margine) return esito('AMBIGUOUS', null, ordinati);
  return esito('SUGGESTED_MATCH', primo!.voce, ordinati);
}

/** La grandezza attesa di una voce, per chi mostra il confronto con l'unita' stampata. */
export const grandezzaVoce = (id: string): Grandezza | null => VOCE.get(id)?.proprieta ?? null;
export { grandezzaDi };
