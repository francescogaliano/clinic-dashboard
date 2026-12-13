/*
 * Dizionario canonico degli esami, versionato.
 *
 * Parte dal catalogo di riferimento (catalogo.ts, che resta la fonte degli id
 * salvati nel database) e lo arricchisce con cio' che serve al motore di
 * normalizzazione: nomi inglesi, abbreviazioni, categoria, campione, proprieta'
 * misurata, termini discriminanti, esclusioni esplicite. Aggiunge poi voci che
 * il catalogo non ha ancora e che servono a tenere DISTINTI parametri vicini
 * (creatinina urinaria, bilirubina indiretta, T3 e T4 totali, PSA libero ...).
 *
 * Regole (le stesse del catalogo, piu' due):
 * - niente intervalli, soglie o giudizi (regola 5);
 * - nessun codice LOINC scritto a memoria: ogni codice nuovo e' stato letto sulla
 *   pagina loinc.org del codice (data in FONTE_LOINC); quelli del catalogo
 *   restano marcati 'catalogo';
 * - nessuna equivalenza clinica inventata: un nome ambiguo resta fuori
 *   («Azotemia» non e' sinonimo ne' di Urea ne' di BUN);
 * - le voci si aggiungono, non si rinominano: l'id finisce nel database.
 *
 * LOINC e' copyright © Regenstrief Institute, Inc. e LOINC Committee, ed e'
 * disponibile senza costi con la licenza https://loinc.org/license (uso anche
 * commerciale, con questa nota). Qui ci sono solo codici, non la tabella LOINC.
 */
import { CATALOGO, type VoceCatalogo } from '../catalogo';
import { leggiUnita, type Grandezza } from '../unita';
import { analizza, type Analisi, type Campione, type Tratto } from './testo';

export const VERSIONE_DIZIONARIO = '2026.12.13-1';
export const FONTE_LOINC = 'loinc.org, pagina del codice, letta il 13/12/2026';

export type Categoria = 'emocromo' | 'metabolismo' | 'lipidi' | 'reni' | 'elettroliti' | 'fegato' | 'pancreas' | 'ferro_vitamine'
  | 'tiroide' | 'marcatori' | 'infiammazione' | 'cuore' | 'coagulazione' | 'urine' | 'misure';

export type VoceDizionario = {
  id: string;
  it: string;
  en: string[];
  sinonimi: string[];
  abbreviazioni: string[];
  loinc: { codice: string; fonte: 'catalogo' | 'loinc.org' }[];
  categoria: Categoria;
  campione: Campione;
  /** la grandezza misurata: due voci con lo stesso nome e grandezze diverse sono parametri diversi */
  proprieta: Grandezza;
  um: string;
  metodo: string[];
  /** i termini che la distinguono dalle voci vicine (HDL, diretta, libero, %, post-prandiale) */
  tratti: Tratto[];
  /** il nome senza «totale» non basta (la bilirubina nuda potrebbe essere una qualsiasi delle tre) */
  richiedeTotale: boolean;
  /** voci da non confondere mai con questa, anche se i nomi si somigliano */
  esclusioni: string[];
};

/* ---------------------------------------------------------- arricchimento del catalogo */

type Extra = Partial<Pick<VoceDizionario, 'en' | 'campione' | 'metodo' | 'tratti' | 'richiedeTotale' | 'esclusioni'>> & { categoria: Categoria; sinonimi?: string[] };

const E: Record<string, Extra> = {
  emoglobina: { categoria: 'emocromo', en: ['hemoglobin', 'haemoglobin'], esclusioni: ['hba1c_pct', 'hba1c_ifcc'] },
  ematocrito: { categoria: 'emocromo', en: ['hematocrit', 'haematocrit'] },
  leucociti: { categoria: 'emocromo', en: ['white blood cells', 'white blood cell count', 'leukocytes'] },
  eritrociti: { categoria: 'emocromo', en: ['red blood cells', 'red blood cell count', 'erythrocytes'] },
  piastrine: { categoria: 'emocromo', en: ['platelets', 'platelet count'] },
  mcv: { categoria: 'emocromo', en: ['mean corpuscular volume'], sinonimi: ['vcm'] },
  mch: { categoria: 'emocromo', en: ['mean corpuscular hemoglobin'], esclusioni: ['mchc'] },
  mchc: { categoria: 'emocromo', en: ['mean corpuscular hemoglobin concentration'], esclusioni: ['mch'] },
  rdw: { categoria: 'emocromo', en: ['red cell distribution width'] },
  ves: { categoria: 'infiammazione', en: ['erythrocyte sedimentation rate', 'esr'] },
  glicemia: { categoria: 'metabolismo', en: ['glucose', 'blood glucose', 'fasting glucose'], sinonimi: ['glu', 'gluc'], esclusioni: ['glucosio_pp'] },
  hba1c_pct: { categoria: 'metabolismo', en: ['glycated hemoglobin', 'hemoglobin a1c'], sinonimi: ['hb glicata'], esclusioni: ['emoglobina', 'hba1c_ifcc'] },
  hba1c_ifcc: { categoria: 'metabolismo', en: ['glycated hemoglobin', 'hemoglobin a1c'], sinonimi: ['hb glicata'], esclusioni: ['emoglobina', 'hba1c_pct'] },
  colesterolo_totale: { categoria: 'lipidi', en: ['total cholesterol', 'cholesterol'], sinonimi: ['chol'], esclusioni: ['hdl', 'ldl', 'colesterolo_non_hdl'] },
  hdl: { categoria: 'lipidi', en: ['hdl cholesterol'], sinonimi: ['hdl c', 'colesterolo hdl c'], esclusioni: ['colesterolo_totale', 'ldl', 'colesterolo_non_hdl'] },
  ldl: { categoria: 'lipidi', en: ['ldl cholesterol'], sinonimi: ['ldl c', 'colesterolo ldl c'], esclusioni: ['colesterolo_totale', 'hdl', 'colesterolo_non_hdl'] },
  trigliceridi: { categoria: 'lipidi', en: ['triglycerides'], sinonimi: ['trigl', 'trig'] },
  acido_urico: { categoria: 'metabolismo', en: ['uric acid'] },
  omocisteina: { categoria: 'metabolismo', en: ['homocysteine'] },
  creatinina: { categoria: 'reni', en: ['creatinine', 'serum creatinine'], esclusioni: ['creatinina_urine'] },
  urea: { categoria: 'reni', en: ['urea'], esclusioni: ['bun'] },
  egfr: { categoria: 'reni', en: ['estimated glomerular filtration rate'] },
  sodio: { categoria: 'elettroliti', en: ['sodium'] },
  potassio: { categoria: 'elettroliti', en: ['potassium'] },
  cloro: { categoria: 'elettroliti', en: ['chloride'] },
  calcio: { categoria: 'elettroliti', en: ['calcium', 'total calcium'] },
  magnesio: { categoria: 'elettroliti', en: ['magnesium'] },
  fosforo: { categoria: 'elettroliti', en: ['phosphorus', 'phosphate'] },
  ast: { categoria: 'fegato', en: ['aspartate aminotransferase', 'aspartate transaminase'], esclusioni: ['alt'] },
  alt: { categoria: 'fegato', en: ['alanine aminotransferase', 'alanine transaminase'], esclusioni: ['ast'] },
  ggt: { categoria: 'fegato', en: ['gamma glutamyl transferase', 'gamma glutamyltransferase'] },
  fosfatasi_alcalina: { categoria: 'fegato', en: ['alkaline phosphatase'] },
  bilirubina_totale: { categoria: 'fegato', en: ['total bilirubin'], richiedeTotale: true, esclusioni: ['bilirubina_diretta', 'bilirubina_indiretta'] },
  bilirubina_diretta: { categoria: 'fegato', en: ['direct bilirubin', 'conjugated bilirubin'], esclusioni: ['bilirubina_totale', 'bilirubina_indiretta'] },
  albumina: { categoria: 'fegato', en: ['albumin', 'serum albumin'], sinonimi: ['alb'], esclusioni: ['microalbuminuria'] },
  proteine_totali: { categoria: 'fegato', en: ['total protein'], esclusioni: ['proteine_urine'] },
  amilasi: { categoria: 'pancreas', en: ['amylase'] },
  lipasi: { categoria: 'pancreas', en: ['lipase'] },
  ldh: { categoria: 'fegato', en: ['lactate dehydrogenase'] },
  ck: { categoria: 'cuore', en: ['creatine kinase'] },
  ferro: { categoria: 'ferro_vitamine', en: ['iron', 'serum iron'] },
  ferritina: { categoria: 'ferro_vitamine', en: ['ferritin'] },
  transferrina: { categoria: 'ferro_vitamine', en: ['transferrin'] },
  vitamina_b12: { categoria: 'ferro_vitamine', en: ['vitamin b12', 'cobalamin'] },
  folati: { categoria: 'ferro_vitamine', en: ['folate', 'folic acid'] },
  vitamina_d: { categoria: 'ferro_vitamine', en: ['vitamin d', '25 hydroxyvitamin d', '25 oh vitamin d'] },
  tsh: { categoria: 'tiroide', en: ['thyroid stimulating hormone', 'thyrotropin'] },
  ft4: { categoria: 'tiroide', en: ['free thyroxine', 'free t4'], esclusioni: ['t4_totale'] },
  ft3: { categoria: 'tiroide', en: ['free triiodothyronine', 'free t3'], esclusioni: ['t3_totale'] },
  psa: { categoria: 'marcatori', en: ['prostate specific antigen', 'total psa'], esclusioni: ['psa_libero'] },
  pcr: { categoria: 'infiammazione', en: ['c reactive protein'] },
  nt_probnp: { categoria: 'cuore', en: ['n terminal pro bnp'] },
  inr: { categoria: 'coagulazione', en: ['international normalized ratio'] },
  pt: { categoria: 'coagulazione', en: ['prothrombin time'] },
  aptt: { categoria: 'coagulazione', en: ['activated partial thromboplastin time'] },
  fibrinogeno: { categoria: 'coagulazione', en: ['fibrinogen'] },
  peso: { categoria: 'misure', campione: 'corpo', en: ['body weight', 'weight'] },
  altezza: { categoria: 'misure', campione: 'corpo', en: ['body height', 'height'] },
  bmi: { categoria: 'misure', campione: 'corpo', en: ['body mass index'] },
  pressione_sistolica: { categoria: 'misure', campione: 'corpo', en: ['systolic blood pressure'], esclusioni: ['pressione_diastolica'] },
  pressione_diastolica: { categoria: 'misure', campione: 'corpo', en: ['diastolic blood pressure'], esclusioni: ['pressione_sistolica'] },
  frequenza_cardiaca: { categoria: 'misure', campione: 'corpo', en: ['heart rate', 'pulse'] },
  temperatura: { categoria: 'misure', campione: 'corpo', en: ['body temperature'] },
  saturazione: { categoria: 'misure', campione: 'corpo', en: ['oxygen saturation'] },
};

/* formula leucocitaria: stesso nome, due grandezze; il tratto viene dall'unita' o da %/# */
for (const [it, en] of [['neutrofili', 'neutrophils'], ['linfociti', 'lymphocytes'], ['monociti', 'monocytes'], ['eosinofili', 'eosinophils'], ['basofili', 'basophils']] as const) {
  E[`${it}_pct`] = { categoria: 'emocromo', en: [`${en} %`, `${en} percent`], tratti: ['percentuale'], esclusioni: [`${it}_n`] };
  E[`${it}_n`] = { categoria: 'emocromo', en: [en, `${en} absolute`, `${en} #`], tratti: ['assoluto'], esclusioni: [`${it}_pct`] };
}

/* ----------------------------------------------------------------- voci nuove */

const L = (codice: string) => ({ codice, fonte: 'loinc.org' as const });

type VoceNuova = Omit<VoceDizionario, 'abbreviazioni' | 'metodo' | 'tratti' | 'richiedeTotale'> & Partial<Pick<VoceDizionario, 'tratti' | 'richiedeTotale'>>;
const NUOVE: VoceNuova[] = [];
const nuova = (x: VoceNuova) => NUOVE.push(x);

nuova({ id: 'creatinina_urine', it: 'Creatinina urinaria', en: ['urine creatinine'], sinonimi: ['creatininuria', 'creatinina nelle urine', 'creatinina urine'],
  loinc: [L('2161-8')], categoria: 'urine', campione: 'urine', proprieta: 'massa_volume', um: 'mg/dL', esclusioni: ['creatinina'] });
nuova({ id: 'bilirubina_indiretta', it: 'Bilirubina indiretta', en: ['indirect bilirubin', 'unconjugated bilirubin'], sinonimi: ['bilirubina non coniugata', 'bil ind'],
  loinc: [L('1971-1')], categoria: 'fegato', campione: 'sangue', proprieta: 'massa_volume', um: 'mg/dL', esclusioni: ['bilirubina_totale', 'bilirubina_diretta'] });
nuova({ id: 't3_totale', it: 'T3 totale (triiodotironina)', en: ['triiodothyronine', 'total t3'], sinonimi: ['t3', 'triiodotironina', 'triiodotironina totale'],
  loinc: [L('3053-6')], categoria: 'tiroide', campione: 'sangue', proprieta: 'massa_volume', um: 'ng/dL', esclusioni: ['ft3'] });
nuova({ id: 't4_totale', it: 'T4 totale (tiroxina)', en: ['thyroxine', 'total t4'], sinonimi: ['t4', 'tiroxina', 'tiroxina totale'],
  loinc: [L('3026-2')], categoria: 'tiroide', campione: 'sangue', proprieta: 'massa_volume', um: 'µg/dL', esclusioni: ['ft4'] });
nuova({ id: 'psa_libero', it: 'PSA libero', en: ['free psa', 'free prostate specific antigen'], sinonimi: ['fpsa', 'antigene prostatico specifico libero'],
  loinc: [L('10886-0')], categoria: 'marcatori', campione: 'sangue', proprieta: 'massa_volume', um: 'ng/mL', esclusioni: ['psa'] });
nuova({ id: 'colesterolo_non_hdl', it: 'Colesterolo non-HDL', en: ['non hdl cholesterol'], sinonimi: ['non hdl', 'colesterolo non hdl'],
  loinc: [L('43396-1')], categoria: 'lipidi', campione: 'sangue', proprieta: 'massa_volume', um: 'mg/dL', esclusioni: ['colesterolo_totale', 'hdl', 'ldl'] });
nuova({ id: 'glucosio_pp', it: 'Glicemia post-prandiale (2 ore)', en: ['postprandial glucose', 'glucose 2 hours post meal'], sinonimi: ['glicemia post prandiale', 'glucosio post prandiale', 'glicemia dopo pasto'],
  loinc: [L('1521-4')], categoria: 'metabolismo', campione: 'sangue', proprieta: 'massa_volume', um: 'mg/dL', esclusioni: ['glicemia'] });
nuova({ id: 'bun', it: 'Azoto ureico (BUN)', en: ['blood urea nitrogen', 'urea nitrogen'], sinonimi: ['bun', 'azoto ureico'],
  loinc: [L('3094-0')], categoria: 'reni', campione: 'sangue', proprieta: 'massa_volume', um: 'mg/dL', esclusioni: ['urea'] });
nuova({ id: 'microalbuminuria', it: 'Microalbuminuria', en: ['urine microalbumin', 'microalbumin'], sinonimi: ['microalbumina urinaria', 'albumina urinaria', 'microalbumina'],
  loinc: [L('14957-5')], categoria: 'urine', campione: 'urine', proprieta: 'massa_volume', um: 'mg/L', esclusioni: ['albumina'] });
nuova({ id: 'proteine_urine', it: 'Proteine urinarie', en: ['urine protein'], sinonimi: ['proteinuria', 'proteine nelle urine', 'proteine urine'],
  loinc: [L('2888-6')], categoria: 'urine', campione: 'urine', proprieta: 'massa_volume', um: 'mg/dL', esclusioni: ['proteine_totali'] });

/* ------------------------------------------------------------- costruzione */

/* una sigla: una parola sola, corta, o con cifre (hb, got, ft4, nt pro bnp no) */
const eSigla = (s: string) => /^[\p{L}\p{N}]{1,5}$/u.test(s.replace(/[\s\-]/g, '')) && !s.includes(' ');

function daCatalogo(c: VoceCatalogo): VoceDizionario {
  const x = E[c.id];
  if (!x) throw new Error(`Voce del catalogo senza dati nel dizionario: ${c.id}`);
  const tutti = [...c.sinonimi, ...(x.sinonimi ?? [])];
  return {
    id: c.id, it: c.nome, en: x.en ?? [],
    sinonimi: tutti.filter((s) => !eSigla(s)), abbreviazioni: tutti.filter(eSigla),
    loinc: c.loinc.map((codice) => ({ codice, fonte: 'catalogo' as const })),
    categoria: x.categoria, campione: x.campione ?? 'sangue', proprieta: c.grandezza, um: c.um,
    metodo: x.metodo ?? [], tratti: x.tratti ?? analizza(c.nome).tratti, richiedeTotale: x.richiedeTotale ?? false,
    esclusioni: x.esclusioni ?? [],
  };
}

export const DIZIONARIO: VoceDizionario[] = [
  ...CATALOGO.map(daCatalogo),
  ...NUOVE.map((n) => ({
    ...n, abbreviazioni: n.sinonimi.filter(eSigla), sinonimi: n.sinonimi.filter((s) => !eSigla(s)),
    metodo: [], tratti: n.tratti ?? analizza(n.it).tratti, richiedeTotale: n.richiedeTotale ?? false,
  })),
];

export const VOCE = new Map(DIZIONARIO.map((v) => [v.id, v]));

/** Tutti i nomi di una voce, ciascuno gia' analizzato. */
export type NomeAnalizzato = { voce: VoceDizionario; nome: string; lingua: 'it' | 'en'; a: Analisi };
export const NOMI: NomeAnalizzato[] = DIZIONARIO.flatMap((v) => [
  ...[v.it, ...v.sinonimi, ...v.abbreviazioni].map((nome) => ({ voce: v, nome, lingua: 'it' as const, a: analizza(nome) })),
  ...v.en.map((nome) => ({ voce: v, nome, lingua: 'en' as const, a: analizza(nome) })),
]).filter((n) => n.a.chiave || n.a.tratti.length);

/* controlli di coerenza: falliscono al caricamento, quindi nelle prove */
for (const v of DIZIONARIO) {
  for (const e of v.esclusioni) {
    if (!VOCE.has(e)) throw new Error(`Esclusione verso una voce che non c'e': ${v.id} -> ${e}`);
    if (!VOCE.get(e)!.esclusioni.includes(v.id)) throw new Error(`Esclusione non simmetrica: ${v.id} -> ${e}`);
  }
  if (v.um && leggiUnita(v.um) && leggiUnita(v.um)!.grandezza !== v.proprieta) throw new Error(`Unita' di un'altra grandezza: ${v.id}`);
}
