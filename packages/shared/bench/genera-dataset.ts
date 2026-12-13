/*
 * Dataset sintetico per il motore di normalizzazione.
 *
 * Nessun dato reale (regola 1): solo denominazioni di esami, scritte qui come
 * le stampano i laboratori, senza valori ne' persone.
 *
 * Le FORME di ogni parametro sono scritte indipendentemente dal dizionario
 * (alcune ci sono, altre no) e vengono divise in due: quelle in posizione pari
 * vanno nello SVILUPPO (si usano per tarare soglie e regole), quelle dispari
 * nella VALIDAZIONE (si guardano solo per il rapporto finale). Le varianti
 * (maiuscole, prefissi, codici, errori di OCR) usano due semi diversi.
 *
 *   npx tsx packages/shared/bench/genera-dataset.ts
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Caso = {
  nome: string; um?: string; sezione?: string;
  /** la voce giusta, o null se il sistema deve astenersi */
  atteso: string | null;
  /** per i casi da astensione: le voci che e' giusto vedere fra i candidati */
  accettabili?: string[];
  tipo: 'forma' | 'maiuscole' | 'prefisso' | 'codice' | 'nota' | 'metodo' | 'ocr' | 'contesto' | 'distinto' | 'ignoto' | 'ambiguo';
};

/* [voce, unita' tipica, forme...] */
const FORME: [string, string, ...string[]][] = [
  ['emoglobina', 'g/dL', 'Emoglobina', 'HGB', 'Hb', 'Emoglobina (Hb)', 'Hemoglobin', 'EMOGLOBINA TOTALE', 'Hgb'],
  ['ematocrito', '%', 'Ematocrito', 'HCT', 'Ematocrito (Hct)', 'Hematocrit', 'Ht'],
  ['leucociti', '10^3/µL', 'Leucociti', 'WBC', 'Globuli bianchi', 'Leucociti (WBC)', 'GB', 'White blood cells'],
  ['eritrociti', '10^6/µL', 'Eritrociti', 'RBC', 'Globuli rossi', 'Emazie', 'Eritrociti (RBC)', 'Red blood cells'],
  ['piastrine', '10^3/µL', 'Piastrine', 'PLT', 'Conta piastrinica', 'Piastrine (PLT)', 'Platelets', 'Trombociti'],
  ['mcv', 'fL', 'MCV', 'Volume corpuscolare medio', 'V.C.M.', 'Volume globulare medio (MCV)'],
  ['mch', 'pg', 'MCH', 'Contenuto emoglobinico medio', 'Emoglobina corpuscolare media', 'MCH (contenuto Hb medio)'],
  ['mchc', 'g/dL', 'MCHC', 'Concentrazione emoglobinica media', 'Conc. emoglobinica corpuscolare media'],
  ['rdw', '%', 'RDW', 'RDW-CV', 'Ampiezza distribuzione eritrocitaria', 'R.D.W.'],
  ['neutrofili_pct', '%', 'Neutrofili %', 'NEU%', 'Neutrofili percentuale', 'Granulociti neutrofili %', 'Neutrophils %'],
  ['neutrofili_n', '10^3/µL', 'Neutrofili #', 'NEU#', 'Neutrofili assoluti', 'Neutrofili (valore assoluto)', 'Granulociti neutrofili #'],
  ['linfociti_pct', '%', 'Linfociti %', 'LYM%', 'Linfociti percentuale', 'Lymphocytes %'],
  ['linfociti_n', '10^3/µL', 'Linfociti #', 'LYM#', 'Linfociti assoluti', 'Linfociti conta assoluta'],
  ['monociti_pct', '%', 'Monociti %', 'MONO%', 'Monociti percentuale'],
  ['monociti_n', '10^3/µL', 'Monociti #', 'MONO#', 'Monociti assoluti'],
  ['eosinofili_pct', '%', 'Eosinofili %', 'EOS%', 'Granulociti eosinofili %'],
  ['eosinofili_n', '10^3/µL', 'Eosinofili #', 'EOS#', 'Eosinofili assoluti'],
  ['basofili_pct', '%', 'Basofili %', 'BASO%', 'Granulociti basofili %'],
  ['basofili_n', '10^3/µL', 'Basofili #', 'BASO#', 'Basofili assoluti'],
  ['ves', 'mm/h', 'VES', 'Velocità di eritrosedimentazione', 'V.E.S.', 'VES (1a ora)', 'Eritrosedimentazione'],
  ['glicemia', 'mg/dL', 'Glicemia', 'Glucosio', 'GLU', 'Glucosio ematico', 'Glicemia a digiuno', 'Blood glucose', 'Glucosio sierico', 'S-Glucosio', 'Glucose, fasting'],
  ['glucosio_pp', 'mg/dL', 'Glicemia post-prandiale', 'Glucosio post prandiale', 'Glicemia 2 ore dopo pasto', 'Glicemia postprandiale'],
  ['hba1c_pct', '%', 'Emoglobina glicata', 'HbA1c', 'Emoglobina glicosilata', 'HbA1c (DCCT)', 'Hb glicata'],
  ['hba1c_ifcc', 'mmol/mol', 'Emoglobina glicata', 'HbA1c', 'HbA1c (IFCC)', 'Emoglobina glicata IFCC'],
  ['colesterolo_totale', 'mg/dL', 'Colesterolo totale', 'Colesterolo', 'COL TOT', 'Colesterolemia', 'Colesterolo tot.', 'Total cholesterol', 'CHOL'],
  ['hdl', 'mg/dL', 'Colesterolo HDL', 'HDL', 'HDL-C', 'HDL colesterolo', 'Colesterolo H.D.L.', 'HDL cholesterol'],
  ['ldl', 'mg/dL', 'Colesterolo LDL', 'LDL', 'LDL-C', 'LDL colesterolo calcolato', 'Colesterolo LDL (Friedewald)', 'LDL diretto', 'LDL cholesterol'],
  ['colesterolo_non_hdl', 'mg/dL', 'Colesterolo non-HDL', 'Non-HDL', 'Colesterolo non HDL'],
  ['trigliceridi', 'mg/dL', 'Trigliceridi', 'TG', 'Trigliceridemia', 'Triglycerides', 'TRIGL'],
  ['acido_urico', 'mg/dL', 'Acido urico', 'Uricemia', 'Uric acid', 'Ac. urico'],
  ['omocisteina', 'µmol/L', 'Omocisteina', 'Omocisteinemia', 'Homocysteine'],
  ['creatinina', 'mg/dL', 'Creatinina', 'Creatininemia', 'Creatinina sierica', 'CREA', 'Creatinine', 'S-Creatinina'],
  ['creatinina_urine', 'mg/dL', 'Creatinina urinaria', 'Creatininuria', 'U-Creatinina', 'Creatinina nelle urine'],
  ['urea', 'mg/dL', 'Urea', 'Ureemia', 'Urea sierica', 'UREA'],
  ['bun', 'mg/dL', 'BUN', 'Azoto ureico', 'Blood urea nitrogen'],
  ['egfr', 'mL/min/1.73m²', 'eGFR', 'Filtrato glomerulare stimato', 'eGFR (CKD-EPI)', 'VFG stimata', 'GFR stimato'],
  ['sodio', 'mmol/L', 'Sodio', 'Na', 'Natremia', 'Sodiemia', 'Sodium', 'Na+'],
  ['potassio', 'mmol/L', 'Potassio', 'K', 'Kaliemia', 'Potassiemia', 'Potassium', 'K+'],
  ['cloro', 'mmol/L', 'Cloro', 'Cl', 'Cloremia', 'Cloruri', 'Chloride'],
  ['calcio', 'mg/dL', 'Calcio', 'Ca', 'Calcemia', 'Calcio totale', 'Calcium'],
  ['magnesio', 'mg/dL', 'Magnesio', 'Mg', 'Magnesemia', 'Magnesium'],
  ['fosforo', 'mg/dL', 'Fosforo', 'Fosforemia', 'Fosfato', 'P inorganico', 'Phosphorus'],
  ['ast', 'U/L', 'AST', 'GOT', 'AST (GOT)', 'Aspartato aminotransferasi', 'SGOT', 'Transaminasi GOT', 'AST/GOT', 'GOT/AST'],
  ['alt', 'U/L', 'ALT', 'GPT', 'ALT (GPT)', 'Alanina aminotransferasi', 'SGPT', 'Transaminasi GPT', 'ALT/GPT'],
  ['ggt', 'U/L', 'Gamma GT', 'GGT', 'γ-GT', 'Gamma-glutamiltransferasi', 'Gamma glutamil transpeptidasi', 'gamma-GT'],
  ['fosfatasi_alcalina', 'U/L', 'Fosfatasi alcalina', 'ALP', 'FAL', 'Fosf. alcalina', 'Alkaline phosphatase'],
  ['bilirubina_totale', 'mg/dL', 'Bilirubina totale', 'Bilirubina tot.', 'BIL TOT', 'Total bilirubin', 'Bilirubinemia totale'],
  ['bilirubina_diretta', 'mg/dL', 'Bilirubina diretta', 'Bilirubina coniugata', 'BIL DIR', 'Direct bilirubin', 'Bilirubina diretta (coniugata)'],
  ['bilirubina_indiretta', 'mg/dL', 'Bilirubina indiretta', 'Bilirubina non coniugata', 'BIL IND', 'Indirect bilirubin'],
  ['albumina', 'g/dL', 'Albumina', 'Albuminemia', 'Albumina sierica', 'Albumin', 'ALB'],
  ['proteine_totali', 'g/dL', 'Proteine totali', 'Protidemia', 'Protidemia totale', 'Total protein', 'Proteine tot.'],
  ['amilasi', 'U/L', 'Amilasi', 'Amilasemia', 'Amylase', 'Amilasi totale'],
  ['lipasi', 'U/L', 'Lipasi', 'Lipasemia', 'Lipase'],
  ['ldh', 'U/L', 'LDH', 'Lattato deidrogenasi', 'Latticodeidrogenasi', 'LD'],
  ['ck', 'U/L', 'CK', 'CPK', 'Creatinchinasi', 'Creatinfosfochinasi', 'Creatine kinase'],
  ['ferro', 'µg/dL', 'Ferro', 'Sideremia', 'Fe', 'Ferro sierico', 'Iron'],
  ['ferritina', 'ng/mL', 'Ferritina', 'Ferritinemia', 'Ferritin', 'FERR'],
  ['transferrina', 'mg/dL', 'Transferrina', 'Transferrinemia', 'Transferrin'],
  ['vitamina_b12', 'pg/mL', 'Vitamina B12', 'B12', 'Cobalamina', 'Vit. B12', 'Cianocobalamina'],
  ['folati', 'ng/mL', 'Folati', 'Acido folico', 'Folati sierici', 'Folate'],
  ['vitamina_d', 'ng/mL', 'Vitamina D (25-OH)', '25-OH Vitamina D', 'Vitamina D', '25-idrossi vitamina D', 'Vit. D 25 OH', '25(OH)D'],
  ['tsh', 'mUI/L', 'TSH', 'Tireotropina', 'TSH reflex', 'Ormone tireostimolante'],
  ['ft4', 'ng/dL', 'FT4', 'T4 libera', 'Tiroxina libera', 'Free T4', 'fT4'],
  ['ft3', 'pg/mL', 'FT3', 'T3 libera', 'Triiodotironina libera', 'Free T3', 'fT3'],
  ['t3_totale', 'ng/dL', 'T3', 'T3 totale', 'Triiodotironina', 'Triiodotironina totale'],
  ['t4_totale', 'µg/dL', 'T4', 'T4 totale', 'Tiroxina', 'Tiroxina totale'],
  ['psa', 'ng/mL', 'PSA', 'PSA totale', 'Antigene prostatico specifico', 'PSA tot.', 'Total PSA'],
  ['psa_libero', 'ng/mL', 'PSA libero', 'fPSA', 'PSA free', 'Free PSA'],
  ['pcr', 'mg/L', 'PCR', 'Proteina C reattiva', 'CRP', 'Proteina C-reattiva', 'C reactive protein'],
  ['nt_probnp', 'pg/mL', 'NT-proBNP', 'NT pro BNP', 'NTproBNP'],
  ['inr', '', 'INR', 'PT INR', 'Tempo di protrombina INR'],
  ['pt', 's', 'PT', 'Tempo di protrombina', 'Tempo di Quick', 'Prothrombin time'],
  ['aptt', 's', 'aPTT', 'PTT', 'Tempo di tromboplastina parziale attivata'],
  ['fibrinogeno', 'mg/dL', 'Fibrinogeno', 'Fibrinogenemia', 'Fibrinogen'],
  ['microalbuminuria', 'mg/L', 'Microalbuminuria', 'Microalbumina urinaria', 'Albumina urinaria', 'U-Microalbumina'],
  ['proteine_urine', 'mg/dL', 'Proteine urinarie', 'Proteinuria', 'Proteine nelle urine', 'U-Proteine'],
  ['peso', 'kg', 'Peso', 'Peso corporeo', 'Weight'],
  ['pressione_sistolica', 'mmHg', 'Pressione sistolica', 'Pressione massima', 'PAS', 'Systolic blood pressure'],
  ['pressione_diastolica', 'mmHg', 'Pressione diastolica', 'Pressione minima', 'PAD', 'Diastolic blood pressure'],
  ['frequenza_cardiaca', 'bpm', 'Frequenza cardiaca', 'FC', 'Battiti', 'Heart rate'],
  ['saturazione', '%', 'Saturazione', 'SpO2', 'Saturazione di ossigeno', 'Sat O2'],
];

/* parametri che il dizionario NON contiene: il sistema deve astenersi */
const IGNOTI: [string, string][] = [
  ['Procalcitonina', 'ng/mL'], ['Troponina I hs', 'ng/L'], ['Cortisolo', 'µg/dL'], ['Anticorpi anti-TPO', 'UI/mL'], ['CA 125', 'U/mL'],
  ['CA 19-9', 'U/mL'], ['CEA', 'ng/mL'], ['Insulina', 'µU/mL'], ['Peptide C', 'ng/mL'], ['D-dimero', 'ng/mL'], ['Ammoniemia', 'µg/dL'],
  ['Acido lattico', 'mmol/L'], ['Beta-HCG', 'mUI/mL'], ['Testosterone totale', 'ng/mL'], ['Testosterone libero', 'pg/mL'], ['Estradiolo', 'pg/mL'],
  ['Prolattina', 'ng/mL'], ['Aldosterone', 'pg/mL'], ['Zinco', 'µg/dL'], ['Rame', 'µg/dL'], ['Ceruloplasmina', 'mg/dL'], ['Aptoglobina', 'mg/dL'],
  ['Mioglobina', 'ng/mL'], ['Tireoglobulina', 'ng/mL'], ['HBsAg', ''], ['Anti-HCV', ''], ['Calcio ionizzato', 'mmol/L'], ['Reticolociti', '%'],
  ['Eritropoietina', 'mUI/mL'], ['Lipoproteina (a)', 'mg/dL'], ['Apolipoproteina B', 'mg/dL'], ['Colinesterasi', 'U/L'], ['Proteina C', '%'],
  ['Proteina S', '%'], ['Antitrombina III', '%'], ['Rapporto albumina/creatinina', 'mg/g'], ['Rapporto colesterolo totale/HDL', ''],
  ['Folati eritrocitari', 'ng/mL'], ['Emoglobina libera plasmatica', 'mg/dL'], ['Ferro legato', 'µg/dL'], ['Sodio urinario', 'mmol/L'],
  ['Potassio urine 24 ore', 'mmol/24h'], ['Glucosio urine', 'mg/dL'], ['Colesterolo VLDL', 'mg/dL'], ['Vitamina B6', 'µg/L'], ['Vitamina A', 'µg/dL'],
  ['Transferrina saturazione', '%'], ['Capacità ferrolegante', 'µg/dL'], ['Glicemia', 'mmol/L'], ['Creatinina', 'µmol/L'], ['Colesterolo totale', 'mmol/L'],
  ['Emocromo', ''], ['Esame urine', ''], ['Peso specifico', ''], ['pH', ''], ['Bicarbonati', 'mmol/L'], ['Lattato', 'mmol/L'], ['Anion gap', 'mmol/L'],
];

/* nomi che da soli non bastano: il sistema deve astenersi mostrando le voci possibili */
const AMBIGUI: [string, string, string[]][] = [
  ['Neutrofili', '', ['neutrofili_pct', 'neutrofili_n']], ['Linfociti', '', ['linfociti_pct', 'linfociti_n']], ['Monociti', '', ['monociti_pct', 'monociti_n']],
  ['Eosinofili', '', ['eosinofili_pct', 'eosinofili_n']], ['Basofili', '', ['basofili_pct', 'basofili_n']],
  ['Bilirubina', 'mg/dL', ['bilirubina_totale', 'bilirubina_diretta', 'bilirubina_indiretta']], ['Azotemia', 'mg/dL', ['urea', 'bun']],
  ['Emoglobina glicata', '', ['hba1c_pct', 'hba1c_ifcc']], ['HbA1c', '', ['hba1c_pct', 'hba1c_ifcc']], ['Glicata', '', ['hba1c_pct', 'hba1c_ifcc']],
  ['Granulociti neutrofili', '', ['neutrofili_pct', 'neutrofili_n']], ['Bilirubinemia', 'mg/dL', ['bilirubina_totale', 'bilirubina_diretta', 'bilirubina_indiretta']],
];

/* lo stesso nome in un contesto (sezione del referto) che decide il campione */
const CONTESTO: Caso[] = [
  { nome: 'Creatinina', um: 'mg/dL', sezione: 'URINE DELLE 24 ORE', atteso: 'creatinina_urine', tipo: 'contesto' },
  { nome: 'Creatinina', um: 'mg/dL', sezione: 'CHIMICA CLINICA - SIERO', atteso: 'creatinina', tipo: 'contesto' },
  { nome: 'Proteine', um: 'mg/dL', sezione: 'ESAME URINE', atteso: 'proteine_urine', tipo: 'contesto' },
  { nome: 'Proteine totali', um: 'g/dL', sezione: 'SIERO', atteso: 'proteine_totali', tipo: 'contesto' },
  { nome: 'Albumina', um: 'mg/L', sezione: 'URINE', atteso: 'microalbuminuria', tipo: 'contesto' },
  { nome: 'Glucosio', um: 'mg/dL', sezione: 'ESAME CHIMICO-FISICO URINE', atteso: null, tipo: 'contesto' },
  { nome: 'Sodio', um: 'mmol/L', sezione: 'Urine 24 ore', atteso: null, tipo: 'contesto' },
  { nome: 'Creatinina', um: 'mg/dL', sezione: 'Urine 24h', atteso: 'creatinina_urine', tipo: 'contesto' },
  { nome: 'Glucosio', um: 'mg/dL', sezione: 'Biochimica', atteso: 'glicemia', tipo: 'contesto' },
  { nome: 'Emoglobina', um: 'g/dL', sezione: 'EMOCROMO', atteso: 'emoglobina', tipo: 'contesto' },
];

/* coppie da tenere distinte, con l'unita' che le stampa di solito */
const DISTINTI: [string, string, string][] = [
  ['Colesterolo totale', 'mg/dL', 'colesterolo_totale'], ['Colesterolo HDL', 'mg/dL', 'hdl'], ['Colesterolo LDL', 'mg/dL', 'ldl'],
  ['Bilirubina totale', 'mg/dL', 'bilirubina_totale'], ['Bilirubina diretta', 'mg/dL', 'bilirubina_diretta'], ['Bilirubina indiretta', 'mg/dL', 'bilirubina_indiretta'],
  ['Creatinina', 'mg/dL', 'creatinina'], ['Creatinina urinaria', 'mg/dL', 'creatinina_urine'], ['T3', 'ng/dL', 't3_totale'], ['FT3', 'pg/mL', 'ft3'],
  ['T4', 'µg/dL', 't4_totale'], ['FT4', 'ng/dL', 'ft4'], ['PSA totale', 'ng/mL', 'psa'], ['PSA libero', 'ng/mL', 'psa_libero'],
  ['Neutrofili', '%', 'neutrofili_pct'], ['Neutrofili', '10^3/µL', 'neutrofili_n'], ['Glicemia a digiuno', 'mg/dL', 'glicemia'],
  ['Glicemia post-prandiale', 'mg/dL', 'glucosio_pp'], ['Emoglobina', 'g/dL', 'emoglobina'], ['Emoglobina glicata', '%', 'hba1c_pct'],
  ['Emoglobina glicata', 'mmol/mol', 'hba1c_ifcc'], ['Urea', 'mg/dL', 'urea'], ['Azoto ureico', 'mg/dL', 'bun'], ['Albumina', 'g/dL', 'albumina'],
  ['Microalbuminuria', 'mg/L', 'microalbuminuria'], ['MCH', 'pg', 'mch'], ['MCHC', 'g/dL', 'mchc'], ['AST', 'U/L', 'ast'], ['ALT', 'U/L', 'alt'],
];

/* -------------------------------------------------------------- variazioni */

function prng(seme: number) {
  let a = seme >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const CAMPIONE_URINE = new Set(['creatinina_urine', 'microalbuminuria', 'proteine_urine']);
const CORPO = new Set(['peso', 'pressione_sistolica', 'pressione_diastolica', 'frequenza_cardiaca', 'saturazione']);

function erroreOcr(s: string, r: () => number): string | null {
  const parole = s.split(' ');
  const lunghe = parole.map((p, i) => [p, i] as const).filter(([p]) => /^[\p{L}]{6,}$/u.test(p));
  if (!lunghe.length) return null;
  const [p, i] = lunghe[Math.floor(r() * lunghe.length)]!;
  const k = 1 + Math.floor(r() * (p.length - 2));
  const tipo = Math.floor(r() * 5);
  let q = p;
  if (tipo === 0) q = p.slice(0, k) + ({ o: '0', l: '1', i: 'l', s: '5', e: 'c', a: 'o' } as Record<string, string>)[p[k]!.toLowerCase()]! + p.slice(k + 1);
  if (tipo === 1 || q.includes('undefined')) q = p.slice(0, k) + p.slice(k + 1);                                   // lettera persa
  if (tipo === 2) q = p.slice(0, k) + p[k + 1] + p[k] + p.slice(k + 2);                                               // lettere scambiate
  if (tipo === 3) q = p.slice(0, k) + p[k] + p.slice(k);                                                              // lettera doppia
  if (tipo === 4) q = p.replace(/m/, 'rn') === p ? p.slice(0, k) + ' ' + p.slice(k) : p.replace(/m/, 'rn');           // m -> rn, o spazio spurio
  if (q === p || q.includes('undefined')) return null;
  parole[i] = q;
  return parole.join(' ');
}

function varianti(base: Caso, voce: string, r: () => number): Caso[] {
  const out: Caso[] = [];
  const scegli = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)]!;
  const n = base.nome;
  out.push({ ...base, nome: r() < 0.5 ? n.toUpperCase() : n.toLowerCase(), tipo: 'maiuscole' });
  if (!CORPO.has(voce)) {
    const pre = CAMPIONE_URINE.has(voce) ? scegli(['U-', 'dU-', 'Urine - ']) : scegli(['S-', 'P-', 'Siero - ', 'fS-']);
    if (!/^[a-z]{1,2}-/i.test(n)) out.push({ ...base, nome: pre + n, tipo: 'prefisso' });
  }
  out.push({ ...base, nome: scegli([`${String(Math.floor(r() * 9000) + 1000)} ${n}`, `[A${Math.floor(r() * 90) + 10}] ${n}`, `${n} *`, `${n} (*)`]), tipo: r() < 0.5 ? 'codice' : 'nota' });
  const ocr = erroreOcr(n, r);
  if (ocr) out.push({ ...base, nome: ocr, tipo: 'ocr' });
  return out;
}

function genera(parita: 0 | 1, seme: number): Caso[] {
  const r = prng(seme);
  const casi: Caso[] = [];
  for (const [voce, um, ...forme] of FORME) {
    forme.forEach((f, i) => {
      if (i % 2 !== parita) return;
      const base: Caso = { nome: f, um: r() < 0.85 ? um : '', atteso: voce, tipo: 'forma' };
      /* senza unita' certi nomi non bastano (Neutrofili, HbA1c): l'unita' resta */
      if (/_(pct|n)$|hba1c/.test(voce)) base.um = um;
      casi.push(base, ...varianti(base, voce, r));
    });
  }
  IGNOTI.forEach(([nome, um], i) => { if (i % 2 === parita) casi.push({ nome, um, atteso: null, tipo: 'ignoto' }, { nome: nome.toUpperCase(), um, atteso: null, tipo: 'ignoto' }); });
  AMBIGUI.forEach(([nome, um, acc], i) => { if (i % 2 === parita) casi.push({ nome, um, atteso: null, accettabili: acc, tipo: 'ambiguo' }); });
  CONTESTO.forEach((c, i) => { if (i % 2 === parita) casi.push(c); });
  DISTINTI.forEach(([nome, um, voce], i) => { if (i % 2 === parita) casi.push({ nome, um, atteso: voce, tipo: 'distinto' }); });
  return casi;
}

const qui = dirname(fileURLToPath(import.meta.url));
const sviluppo = genera(0, 20261213);
const validazione = genera(1, 7310);
writeFileSync(join(qui, 'dataset-sviluppo.json'), JSON.stringify(sviluppo, null, 1) + '\n');
writeFileSync(join(qui, 'dataset-validazione.json'), JSON.stringify(validazione, null, 1) + '\n');
console.log(`sviluppo ${sviluppo.length}, validazione ${validazione.length}, totale ${sviluppo.length + validazione.length}`);
