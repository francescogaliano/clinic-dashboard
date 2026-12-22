/*
 * Normalizzazione deterministica di una denominazione stampata su un referto.
 *
 * Da «S-COLESTEROLO HDL (metodo enzimatico) *» si ricava:
 *   chiave  «colesterolo»          le parole che nominano la sostanza
 *   tratti  {hdl}                  i termini che distinguono parametri diversi
 *   campione 'sangue'              da prefissi, suffissi o sezione del referto
 *   metodo  ['enzimatico']         annotato, non cambia l'identita'
 *
 * Principio: si toglie solo cio' che non cambia il significato (maiuscole,
 * accenti, spazi, punteggiatura, codici interni del laboratorio, asterischi
 * delle note). Tutto cio' che lo cambia (HDL/LDL, diretta/indiretta, libero,
 * %, #, urine, post-prandiale, cifre come in T3/T4) non si perde: diventa un
 * tratto o resta nella chiave. Nessuna parola viene corretta o indovinata qui.
 */

/* Famiglie di termini discriminanti: dentro una famiglia due tratti diversi = due parametri diversi. */
export const FAMIGLIE = {
  lipidi: ['hdl', 'ldl', 'vldl', 'non_hdl'],
  bilirubina: ['diretta', 'indiretta'],
  frazione: ['libero'],
  espressione: ['percentuale', 'assoluto'],
  tempo: ['postprandiale', 'curva'],
} as const;
export type Famiglia = keyof typeof FAMIGLIE;
export type Tratto = (typeof FAMIGLIE)[Famiglia][number];

export const famigliaDi = (t: Tratto): Famiglia =>
  (Object.keys(FAMIGLIE) as Famiglia[]).find((f) => (FAMIGLIE[f] as readonly string[]).includes(t))!;

export type Campione = 'sangue' | 'urine' | 'feci' | 'liquor' | 'corpo';

export type Analisi = {
  originale: string;
  /** parole che nominano la sostanza, nell'ordine stampato */
  chiave: string;
  /** le stesse in ordine alfabetico, per «colesterolo hdl» = «hdl colesterolo» */
  chiaveOrdinata: string;
  /** senza spazi: «Mono citi» = «Monociti» (spazi spuri dell'OCR o dell'impaginazione) */
  compatta: string;
  tratti: Tratto[];
  campione: Campione | null;
  metodo: string[];
  /** c'era «totale»/«tot»: serve dove il nome nudo non basta (bilirubina) */
  totale: boolean;
  /** cosa e' stato tolto e perche': si mostra all'utente, nulla sparisce in silenzio */
  rimosso: string[];
};

/* abbreviazioni di parole comuni nei referti, sciolte prima del confronto */
const SCIOGLI: Record<string, string> = { vit: 'vitamina', ac: 'acido', fosf: 'fosfatasi', alc: 'alcalina', prot: 'proteine', emogl: 'emoglobina', conc: 'concentrazione' };

const STOP = new Set(['a', 'al', 'alla', 'da', 'di', 'del', 'della', 'dello', 'dei', 'degli', 'delle', 'il', 'lo', 'la', 'i', 'gli', 'le', 'in', 'nel', 'nella', 'su', 'sul', 'the', 'of', 'e', 'and']);

/* parole di campione: si tolgono dalla chiave e diventano il campione */
const CAMPIONE: [Campione, string[]][] = [
  ['urine', ['urine', 'urina', 'urinario', 'urinaria', 'urinari', 'urinarie', 'urinary', 'urine24h', 'uri']],
  ['feci', ['feci', 'fecale', 'stool', 'faecal', 'fecal']],
  ['liquor', ['liquor', 'csf']],
  ['sangue', ['siero', 'sierico', 'sierica', 'serico', 'serica', 'serum', 'plasma', 'plasmatico', 'plasmatica', 'ematico', 'ematica', 'sangue', 'blood', 'venoso', 'capillare']],
];
const PAROLA_CAMPIONE = new Map(CAMPIONE.flatMap(([c, ps]) => ps.map((p) => [p, c] as const)));

/* prefissi di sistema all'uso nordeuropeo/IFCC: S-, P-, B-, U-, dU-, fP- ... */
const PREFISSI: Record<string, { campione: Campione; tempo?: 'digiuno' }> = {
  s: { campione: 'sangue' }, se: { campione: 'sangue' }, p: { campione: 'sangue' }, pl: { campione: 'sangue' },
  b: { campione: 'sangue' }, sb: { campione: 'sangue' }, fs: { campione: 'sangue', tempo: 'digiuno' }, fp: { campione: 'sangue', tempo: 'digiuno' },
  u: { campione: 'urine' }, du: { campione: 'urine' }, su: { campione: 'urine' }, f: { campione: 'feci' },
};

/* metodi: annotati e tolti dalla chiave (LDL calcolato e LDL diretto sono lo stesso parametro) */
const METODI = new Set(['metodo', 'met', 'enzimatico', 'enzimatica', 'colorimetrico', 'colorimetrica', 'calcolato', 'calcolata', 'calc', 'friedewald',
  'martin', 'sampson', 'cinetico', 'cinetica', 'immunoturbidimetrico', 'immunoturbidimetria', 'nefelometrico', 'nefelometria', 'clia', 'eclia', 'ecl', 'elisa', 'hplc', 'ise',
  'indiretto', 'automatizzato', 'automatico', 'jaffe', 'ifcc', 'dcct', 'ngsp', 'ckd', 'epi', 'mdrd', 'cockcroft', 'gault', 'westergren', 'citofluorimetria', 'impedenza']);

/* parole che dicono «e' il valore di base»: non distinguono nulla */
const NEUTRE = new Set(['digiuno', 'basale', 'fasting', 'random', 'occasionale', 'totale', 'totali', 'tot', 'total', 'valore', 'dosaggio', 'det', 'determinazione', 'conc', 'concentrazione', 'livello', 'level']);

/**
 * Minuscole, senza accenti, simboli resi a parole. Non tocca cifre e lettere:
 * «0» e «O» restano diversi (un errore di OCR non si corregge qui).
 */
export function pulisci(s: string): string {
  return s.normalize('NFKC')
    .replace(/[γΓ]/g, ' gamma ').replace(/[αΑ]/g, ' alfa ').replace(/[βΒ]/g, ' beta ')
    .normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/’|`|´/g, "'");
}

export function analizza(nome: string, contesto: { sezione?: string } = {}): Analisi {
  const rimosso: string[] = [];
  let s = pulisci(nome.slice(0, 200));   // il nome di un esame sta in una riga: oltre è testo finito lì per sbaglio

  /* asterischi, croci e rimandi alle note; codici interni in testa («0123», «[A12]», «12.») */
  s = s.replace(/\(\s*[*§†#]+\s*\)|[*§†]+/g, () => { rimosso.push('rimando a nota'); return ' '; });
  s = s.replace(/^\s*(?:\[[\w.\-]{1,8}\]|\d{2,6}(?=\s)|[a-z]?\d{1,4}[.)](?=\s))\s*/, (m) => { rimosso.push(`codice «${m.trim()}»`); return ''; });

  let campione: Campione | null = null;
  const tratti = new Set<Tratto>();
  const metodo: string[] = [];
  let totale = false;

  /* prefisso di sistema seguito da trattino: «S-Glucosio», «dU-Proteine», «fP-Gluk» */
  s = s.replace(/^\s*([a-z]{1,2})\s*-\s*(?=[a-z])/, (m, p: string) => {
    const x = PREFISSI[p];
    if (!x) return m;
    campione = x.campione; rimosso.push(`prefisso «${p.toUpperCase()}-»`);
    return '';
  });
  /* «SIERO - GLUCOSIO», «Urine: proteine» */
  s = s.replace(/^\s*([a-z]+)\s*[-:]\s+/, (m, p: string) => {
    const c = PAROLA_CAMPIONE.get(p);
    if (!c) return m;
    campione = c; rimosso.push(`campione «${p}»`);
    return '';
  });

  /* sigle puntate: «V.C.M.», «H.D.L.» -> «vcm», «hdl» */
  s = s.replace(/\b(?:[a-z]\.\s?){2,12}(?![a-z])/g, (m) => m.replace(/[.\s]/g, '') + ' ');

  /* %, # e «ft3/ft4/fpsa» prima di togliere la punteggiatura */
  s = s.replace(/%/g, ' __perc ').replace(/#/g, ' __ass ');
  s = s.replace(/\bf(t[34]|psa)\b/g, (_m, x: string) => { tratti.add('libero'); return x; });
  s = s.replace(/\bnon[\s-]*hdl\b/g, ' __nonhdl ');
  s = s.replace(/\b(post[\s-]*prandial[ei]|dopo (?:il )?pasto|post[\s-]*pasto|2 ?h(?:r|ore)? (?:dopo|post)|post[\s-]*meal)\b/g, ' __pp ');
  s = s.replace(/\b(curva|carico|ogtt|minimo carico)\b/g, ' __curva ');
  s = s.replace(/\b(urine (?:delle )?24 ?(?:h|ore)|24 ?(?:h|ore) urine)\b/g, ' urine ');

  /* punteggiatura non significativa: tutto cio' che non e' lettera o cifra diventa spazio */
  const parole = s.replace(/[^\p{L}\p{N}_]+/gu, ' ').trim().split(/\s+/).filter(Boolean);

  const tieni: string[] = [];
  const bili = parole.some((p) => p.startsWith('bilirubin') || p === 'bil');
  for (let i = 0; i < parole.length; i++) {
    const p = parole[i]!;
    if (p === '__perc' || p === 'percentuale' || p === 'perc' || p === 'percent') { tratti.add('percentuale'); continue; }
    if (p === '__ass' || p === 'assoluti' || p === 'assoluto' || p === 'assoluta' || p === 'absolute' || p === 'abs') { tratti.add('assoluto'); continue; }
    if (p === '__nonhdl') { tratti.add('non_hdl'); continue; }
    if (p === '__pp') { tratti.add('postprandiale'); continue; }
    if (p === '__curva') { tratti.add('curva'); continue; }
    if (p === 'hdl' || p === 'ldl' || p === 'vldl') { tratti.add(p); continue; }
    if (['libero', 'libera', 'liberi', 'free'].includes(p)) { tratti.add('libero'); continue; }
    if (bili && ['diretta', 'diretto', 'coniugata', 'direct', 'dir'].includes(p)) { tratti.add('diretta'); continue; }
    if (bili && ['indiretta', 'indiretto', 'indirect', 'ind'].includes(p)) { tratti.add('indiretta'); continue; }
    if (bili && p === 'non' && parole[i + 1] === 'coniugata') { tratti.add('indiretta'); i++; continue; }
    const c = PAROLA_CAMPIONE.get(p);
    if (c) { campione = campione ?? c; rimosso.push(`campione «${p}»`); continue; }
    if (METODI.has(p) || (p === 'diretto' && !bili)) { metodo.push(p); continue; }
    if (['totale', 'totali', 'tot', 'total'].includes(p)) totale = true;
    if (NEUTRE.has(p)) { rimosso.push(`«${p}»`); continue; }
    if (STOP.has(p)) continue;
    tieni.push(SCIOGLI[p] ?? p);
  }

  if (!campione && contesto.sezione) {
    const sez = analizza(contesto.sezione);
    if (sez.campione) campione = sez.campione;
  }

  return {
    originale: nome,
    chiave: tieni.join(' '),
    chiaveOrdinata: [...tieni].sort().join(' '),
    compatta: tieni.join(''),
    tratti: [...tratti].sort(),
    campione,
    metodo,
    totale,
    rimosso,
  };
}

/**
 * Le parole che non si possono mai «avvicinare»: sigle corte e parole brevi con
 * cifre (T3, FT4, B12, 19, 25). Una parola lunga con una cifra in mezzo
 * («c0lesterolo») e' piu' probabilmente un errore di OCR, e resta avvicinabile.
 */
export const parolaRigida = (p: string) => p.length <= 3 || (/\d/.test(p) && (p.length <= 5 || /^\d+$/.test(p)));
