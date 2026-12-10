/*
 * Catalogo di riferimento dei parametri piu' comuni.
 *
 * Serve a ridurre a quasi zero il lavoro di chi inserisce i valori: lo stesso
 * esame si chiama in dieci modi diversi da un laboratorio all'altro («GOT»,
 * «AST», «AST (GOT)», «SGOT»), e il catalogo li riconosce tutti.
 *
 * Regole:
 * - IDENTITA' = nome + grandezza. «Neutrofili» in % e «Neutrofili» in 10^3/µL
 *   sono due parametri diversi; e' l'unita' a distinguerli. Con piu' voci
 *   possibili e nessuna unita' che decida, non si sceglie.
 * - Il riconoscimento e' deterministico: nome e sinonimi a meno di maiuscole,
 *   accenti, spazi e punteggiatura. Nessuna somiglianza approssimata.
 * - Qui non c'e' niente di clinico: nessun intervallo di riferimento, nessuna
 *   soglia, nessun giudizio (regola 5). Solo come si chiama una cosa, il suo
 *   codice LOINC e l'unita' in cui di solito si legge.
 * - Un nome ambiguo resta fuori. «Azotemia» in Italia indica a volte l'urea e
 *   a volte l'azoto ureico (BUN), che differiscono di un fattore che non e' una
 *   conversione di unita': per questo non e' sinonimo di nessuna delle due.
 * - Le voci si aggiungono, non si rinominano: l'id e' salvato nel database.
 */
import { grandezzaDi, type Grandezza } from './unita';

export type VoceCatalogo = {
  id: string;
  nome: string;
  grandezza: Grandezza;
  /** unita' in cui il valore si mostra, se le misure sono convertibili */
  um: string;
  /** il primo e' quello principale; gli altri sono varianti di metodo dello stesso parametro */
  loinc: string[];
  sinonimi: string[];
};

const v = (id: string, nome: string, grandezza: Grandezza, um: string, loinc: string[], sinonimi: string[]): VoceCatalogo =>
  ({ id, nome, grandezza, um, loinc, sinonimi });

/* formula leucocitaria: stesso nome, due grandezze */
const formula = (id: string, nome: string, pct: string, num: string, altri: string[]): VoceCatalogo[] => [
  v(`${id}_pct`, `${nome} %`, 'frazione', '%', [pct], [nome, `${nome} %`, `${nome} percentuale`, `${nome} perc`, ...altri]),
  v(`${id}_n`, `${nome} (conteggio)`, 'numero_volume', '10^3/µL', [num], [nome, `${nome} #`, `${nome} n`, `${nome} assoluti`, `${nome} conta assoluta`, `${nome} valore assoluto`, ...altri]),
];

export const CATALOGO: VoceCatalogo[] = [
  /* emocromo */
  v('emoglobina', 'Emoglobina', 'massa_volume', 'g/dL', ['718-7'], ['hb', 'hgb', 'emoglobina totale']),
  v('ematocrito', 'Ematocrito', 'frazione', '%', ['4544-3', '20570-8'], ['hct', 'ht']),
  v('leucociti', 'Globuli bianchi', 'numero_volume', '10^3/µL', ['6690-2'], ['leucociti', 'wbc', 'gb', 'conta leucocitaria']),
  v('eritrociti', 'Globuli rossi', 'numero_volume', '10^6/µL', ['789-8'], ['eritrociti', 'rbc', 'gr', 'emazie']),
  v('piastrine', 'Piastrine', 'numero_volume', '10^3/µL', ['777-3'], ['plt', 'trombociti', 'conta piastrinica']),
  v('mcv', 'Volume corpuscolare medio (MCV)', 'volume', 'fL', ['787-2'], ['mcv', 'volume corpuscolare medio', 'volume globulare medio']),
  v('mch', 'Contenuto emoglobinico medio (MCH)', 'massa', 'pg', ['785-6'], ['mch', 'contenuto emoglobinico medio', 'emoglobina corpuscolare media', 'contenuto medio di emoglobina']),
  v('mchc', 'Concentrazione emoglobinica media (MCHC)', 'massa_volume', 'g/dL', ['786-4'], ['mchc', 'concentrazione emoglobinica media', 'concentrazione emoglobinica corpuscolare media']),
  v('rdw', 'RDW', 'frazione', '%', ['788-0'], ['rdw cv', 'ampiezza di distribuzione eritrocitaria', 'ampiezza distribuzione eritrocitaria']),
  ...formula('neutrofili', 'Neutrofili', '770-8', '751-8', ['granulociti neutrofili']),
  ...formula('linfociti', 'Linfociti', '736-9', '731-0', []),
  ...formula('monociti', 'Monociti', '5905-5', '742-7', []),
  ...formula('eosinofili', 'Eosinofili', '713-8', '711-2', ['granulociti eosinofili']),
  ...formula('basofili', 'Basofili', '706-2', '704-7', ['granulociti basofili']),
  v('ves', 'VES', 'sedimentazione', 'mm/h', ['30341-2', '4537-7'], ['velocita di eritrosedimentazione', 'velocita eritrosedimentazione', 'eritrosedimentazione']),

  /* metabolismo */
  v('glicemia', 'Glicemia', 'massa_volume', 'mg/dL', ['2345-7'], ['glucosio', 'glicemia a digiuno', 'glucosio sierico']),
  v('hba1c_pct', 'Emoglobina glicata (HbA1c) %', 'frazione', '%', ['4548-4'], ['hba1c', 'emoglobina glicata', 'emoglobina glicosilata', 'glicata', 'hba1c dcct']),
  v('hba1c_ifcc', 'Emoglobina glicata (HbA1c) mmol/mol', 'frazione_molare', 'mmol/mol', ['59261-8'], ['hba1c', 'emoglobina glicata', 'emoglobina glicosilata', 'glicata', 'hba1c ifcc']),
  v('colesterolo_totale', 'Colesterolo totale', 'massa_volume', 'mg/dL', ['2093-3'], ['colesterolo', 'colesterolemia', 'colesterolo tot', 'col tot']),
  v('hdl', 'Colesterolo HDL', 'massa_volume', 'mg/dL', ['2085-9'], ['hdl', 'hdl colesterolo', 'colesterolo hdl']),
  v('ldl', 'Colesterolo LDL', 'massa_volume', 'mg/dL', ['13457-7', '18262-6', '2089-1'],
    ['ldl', 'ldl colesterolo', 'ldl calcolato', 'ldl colesterolo calcolato', 'ldl colesterolo calc', 'colesterolo ldl calcolato', 'colesterolo ldl calc', 'ldl diretto', 'colesterolo ldl diretto']),
  v('trigliceridi', 'Trigliceridi', 'massa_volume', 'mg/dL', ['2571-8'], ['trigliceridemia', 'tg']),
  v('acido_urico', 'Acido urico', 'massa_volume', 'mg/dL', ['3084-1'], ['uricemia', 'urato']),
  v('omocisteina', 'Omocisteina', 'sostanza_volume', 'µmol/L', ['13965-9'], ['omocisteinemia']),

  /* reni ed elettroliti */
  v('creatinina', 'Creatinina', 'massa_volume', 'mg/dL', ['2160-0'], ['creatininemia', 'creatinina sierica', 'creatinina serica']),
  v('urea', 'Urea', 'massa_volume', 'mg/dL', ['3091-6'], ['ureemia', 'urea sierica']),
  v('egfr', 'Filtrato glomerulare stimato (eGFR)', 'filtrazione', 'mL/min/1.73m²', [],
    ['egfr', 'filtrato glomerulare stimato', 'velocita di filtrazione glomerulare stimata', 'vfg', 'gfr stimato', 'egfr ckd epi']),
  v('sodio', 'Sodio', 'sostanza_volume', 'mmol/L', ['2951-2'], ['na', 'natremia', 'sodiemia']),
  v('potassio', 'Potassio', 'sostanza_volume', 'mmol/L', ['2823-3'], ['k', 'kaliemia', 'potassiemia']),
  v('cloro', 'Cloro', 'sostanza_volume', 'mmol/L', ['2075-0'], ['cl', 'cloruri', 'cloremia']),
  v('calcio', 'Calcio', 'massa_volume', 'mg/dL', ['17861-6'], ['ca', 'calcemia', 'calcio totale']),
  v('magnesio', 'Magnesio', 'massa_volume', 'mg/dL', ['19123-9'], ['magnesemia']),
  v('fosforo', 'Fosforo', 'massa_volume', 'mg/dL', ['2777-1'], ['fosfato', 'fosforemia', 'fosforo inorganico']),

  /* fegato e pancreas */
  v('ast', 'AST (GOT)', 'attivita_volume', 'U/L', ['1920-8'], ['ast', 'got', 'got ast', 'sgot', 'aspartato aminotransferasi', 'transaminasi got']),
  v('alt', 'ALT (GPT)', 'attivita_volume', 'U/L', ['1742-6'], ['alt', 'gpt', 'gpt alt', 'sgpt', 'alanina aminotransferasi', 'transaminasi gpt']),
  v('ggt', 'Gamma GT', 'attivita_volume', 'U/L', ['2324-2'], ['ggt', 'γgt', 'γ gt', 'gamma glutamil transferasi', 'gamma glutamiltransferasi', 'gamma gt ggt']),
  v('fosfatasi_alcalina', 'Fosfatasi alcalina', 'attivita_volume', 'U/L', ['6768-6'], ['alp', 'fal']),
  v('bilirubina_totale', 'Bilirubina totale', 'massa_volume', 'mg/dL', ['1975-2'], ['bilirubina tot', 'bil tot', 'bilirubinemia totale']),
  v('bilirubina_diretta', 'Bilirubina diretta', 'massa_volume', 'mg/dL', ['1968-7'], ['bilirubina coniugata', 'bil dir']),
  v('albumina', 'Albumina', 'massa_volume', 'g/dL', ['1751-7'], ['albuminemia', 'albumina sierica']),
  v('proteine_totali', 'Proteine totali', 'massa_volume', 'g/dL', ['2885-2'], ['protidemia', 'protidemia totale', 'proteine totali sieriche']),
  v('amilasi', 'Amilasi', 'attivita_volume', 'U/L', ['1798-8'], ['amilasemia', 'amilasi totale']),
  v('lipasi', 'Lipasi', 'attivita_volume', 'U/L', ['3040-3'], ['lipasemia']),
  v('ldh', 'LDH', 'attivita_volume', 'U/L', ['2532-0', '14804-9'], ['lattato deidrogenasi', 'latticodeidrogenasi']),
  v('ck', 'CK (creatinchinasi)', 'attivita_volume', 'U/L', ['2157-6'], ['ck', 'cpk', 'creatinchinasi', 'creatina chinasi', 'creatinfosfochinasi']),

  /* ferro e vitamine */
  v('ferro', 'Ferro', 'massa_volume', 'µg/dL', ['2498-4'], ['sideremia', 'fe', 'ferro sierico']),
  v('ferritina', 'Ferritina', 'massa_volume', 'ng/mL', ['2276-4'], ['ferritinemia']),
  v('transferrina', 'Transferrina', 'massa_volume', 'mg/dL', ['3034-6'], ['transferrinemia']),
  v('vitamina_b12', 'Vitamina B12', 'massa_volume', 'pg/mL', ['2132-9'], ['b12', 'cobalamina', 'cianocobalamina']),
  v('folati', 'Folati', 'massa_volume', 'ng/mL', ['2284-8'], ['acido folico', 'folati sierici']),
  v('vitamina_d', 'Vitamina D (25-OH)', 'massa_volume', 'ng/mL', ['62292-8'],
    ['vitamina d', '25 oh vitamina d', 'vitamina d 25 oh', '25 idrossi vitamina d', '25 oh d', '25 idrossivitamina d']),

  /* tiroide e altro */
  v('tsh', 'TSH', 'attivita_volume', 'mUI/L', ['3016-3'], ['tireotropina', 'ormone tireostimolante', 'tsh reflex']),
  v('ft4', 'FT4 (tiroxina libera)', 'massa_volume', 'ng/dL', ['3024-7'], ['ft4', 't4 libera', 'tiroxina libera']),
  v('ft3', 'FT3 (triiodotironina libera)', 'massa_volume', 'pg/mL', ['3051-0'], ['ft3', 't3 libera', 'triiodotironina libera']),
  v('psa', 'PSA totale', 'massa_volume', 'ng/mL', ['2857-1'], ['psa', 'antigene prostatico specifico']),
  v('pcr', 'Proteina C reattiva (PCR)', 'massa_volume', 'mg/L', ['1988-5'], ['pcr', 'proteina c reattiva', 'crp']),
  v('nt_probnp', 'NT-proBNP', 'massa_volume', 'pg/mL', ['33762-6'], ['nt pro bnp', 'ntprobnp']),

  /* coagulazione */
  v('inr', 'INR', 'rapporto', '', ['6301-6'], ['pt inr', 'tempo di protrombina inr']),
  v('pt', 'Tempo di protrombina (PT)', 'tempo', 's', ['5902-2'], ['pt', 'tempo di protrombina', 'tempo di quick']),
  v('aptt', 'aPTT', 'tempo', 's', ['3173-2'], ['ptt', 'tempo di tromboplastina parziale attivata']),
  v('fibrinogeno', 'Fibrinogeno', 'massa_volume', 'mg/dL', ['3255-7'], ['fibrinogenemia']),

  /* misure a casa o in visita */
  v('peso', 'Peso', 'massa', 'kg', ['29463-7'], ['peso corporeo']),
  v('altezza', 'Altezza', 'lunghezza', 'cm', ['8302-2'], ['statura']),
  v('bmi', 'Indice di massa corporea (BMI)', 'massa_superficie', 'kg/m²', ['39156-5'], ['bmi', 'imc', 'indice di massa corporea']),
  v('pressione_sistolica', 'Pressione sistolica', 'pressione', 'mmHg', ['8480-6'], ['pressione massima', 'pas', 'sistolica']),
  v('pressione_diastolica', 'Pressione diastolica', 'pressione', 'mmHg', ['8462-4'], ['pressione minima', 'pad', 'diastolica']),
  v('frequenza_cardiaca', 'Frequenza cardiaca', 'frequenza', 'bpm', ['8867-4'], ['battiti', 'polso', 'fc']),
  v('temperatura', 'Temperatura corporea', 'temperatura', '°C', ['8310-5'], ['temperatura', 'febbre']),
  v('saturazione', 'Saturazione di ossigeno', 'frazione', '%', ['59408-5'], ['spo2', 'saturazione', 'sat o2', 'saturimetria']),
];

/**
 * Chiave per confrontare i nomi del catalogo: minuscole, senza accenti, la
 * punteggiatura diventa spazio. «LDL-COLESTEROLO (calc.)» -> «ldl colesterolo calc».
 */
export function chiaveNome(n: string): string {
  return n.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}%#]+/gu, ' ').replace(/\s+/g, ' ').trim();
}

export const VOCI = new Map(CATALOGO.map((x) => [x.id, x]));

const PER_NOME = new Map<string, VoceCatalogo[]>();
const PER_LOINC = new Map<string, VoceCatalogo>();
for (const x of CATALOGO) {
  for (const n of new Set([x.nome, ...x.sinonimi].map(chiaveNome))) PER_NOME.set(n, [...(PER_NOME.get(n) ?? []), x]);
  for (const l of x.loinc) {
    if (PER_LOINC.has(l)) throw new Error(`LOINC ripetuto nel catalogo: ${l}`);
    PER_LOINC.set(l, x);
  }
}

export const voceDaLoinc = (loinc: string): VoceCatalogo | null => PER_LOINC.get(loinc) ?? null;

/**
 * Le voci del catalogo che corrispondono a un nome, ristrette alla grandezza
 * dell'unita' quando l'unita' e' riconosciuta. Il chiamante sceglie solo se ne
 * resta UNA.
 */
export function vociPerNome(nome: string, um = ''): VoceCatalogo[] {
  const tutte = PER_NOME.get(chiaveNome(nome)) ?? [];
  const g = grandezzaDi(um);
  return g ? tutte.filter((x) => x.grandezza === g) : tutte;
}

/** Cifra di controllo dei codici LOINC (algoritmo mod 10, lo stesso di Luhn). */
export function loincValido(codice: string): boolean {
  const m = /^(\d{1,7})-(\d)$/.exec(codice);
  if (!m) return false;
  let somma = 0;
  [...m[1]!].reverse().forEach((c, i) => {
    let d = Number(c);
    if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; }
    somma += d;
  });
  return (10 - (somma % 10)) % 10 === Number(m[2]);
}
