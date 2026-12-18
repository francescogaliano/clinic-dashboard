/*
 * Dal documento letto alle PROPOSTE per l'app. Tutto deterministico, tutto da confermare.
 *
 * Cosa si cerca, secondo il tipo di documento:
 *   - sempre: tipo di documento, data con il suo ruolo (prelievo, visita, esame, accesso,
 *     dimissione), struttura, reparto/disciplina, medico che firma, chi e' il paziente (solo
 *     per controllare che il documento sia della persona giusta);
 *   - referti di laboratorio: le righe dei valori (nome, valore o esito, unita', intervallo stampato);
 *   - lettere, visite, imaging, pronto soccorso: le sezioni del testo, e da quelle
 *     diagnosi scritte dal medico, terapie, controlli consigliati, parametri vitali.
 *
 * Regola 5: si TRASCRIVE cio' che il medico ha scritto, non si deduce niente. Le frasi
 * negative («Non lesioni focali», «nei limiti») non diventano diagnosi; i simboli di
 * fuori intervallo stampati dal laboratorio (*, H, L) non si conservano.
 * Ogni proposta porta la riga da cui viene (provenienza).
 */
import { normalizza, type Esito } from '../normalizzazione/motore';
import { giorniPriorita, type Priorita } from '../index';
import { leggiUnita } from '../unita';
import { testoDi, type DocumentoLetto, type Riga } from './righe';

export type Provenienza = { righe: string[]; testo: string };
export type RuoloData = 'prelievo' | 'refertazione' | 'visita' | 'esame' | 'accesso' | 'ricovero_dal' | 'ricovero_al' | 'nascita' | 'luogo_data' | 'altra';
export type DataTrovata = { data: string; ruolo: RuoloData; ora: string; da: Provenienza };

export type ValoreProposto = {
  nome_referto: string; sezione: string;
  valore: number | null; testo: string; um: string; min: number | null; max: number | null;
  parametro: Esito; da: Provenienza;
  /** lettura incerta (OCR poco sicuro o numero malformato): va guardato a occhio */
  da_verificare: string | null;
};
export type DiagnosiProposta = { nome: string; certezza: 'certo' | 'da_confermare'; da: Provenienza };
export type FarmacoProposto = { nome: string; dosaggio: string; posologia: string; al_bisogno: boolean; durata: string; da: Provenienza };
export type ControlloProposto = { tit: string; tipo: 'visita' | 'esame' | 'imaging'; entro: string | null; condizione: string; da: Provenienza };

/** Una prestazione prescritta su una ricetta (impegnativa): diventa un impegno da prenotare. */
export type PrestazioneLetta = { codice: string; descrizione: string; quantita: number; tipo: 'visita' | 'esame' | 'imaging'; entro: string | null; da: Provenienza };
export type RicettaLetta = { nre: string; priorita: Priorita | ''; esenzione: string; quesito: string; prestazioni: PrestazioneLetta[] };

export type TipoDocumentoLetto = 'referto' | 'lettera_dimissione' | 'ricetta' | 'impegnativa' | 'certificato' | 'altro';
export type Estrazione = {
  tipo_documento: TipoDocumentoLetto;
  tipo_evento: 'visita' | 'esame' | 'imaging' | 'nota';
  titolo: string;
  data: string | null; ora: string; date: DataTrovata[];
  struttura: string; disciplina: string; medico: string;
  paziente: { nome: string; nascita: string } | null;
  identificativo: string;
  rettifica: boolean;
  /** solo per ricette e impegnative */
  ricetta: RicettaLetta | null;
  sezioni: { titolo: string; tipo: string; testo: string }[];
  valori: ValoreProposto[]; diagnosi: DiagnosiProposta[]; farmaci: FarmacoProposto[]; controlli: ControlloProposto[];
  testo: string;
  avvisi: string[];
};

/* ------------------------------------------------------------------ utilita' */

const da = (...r: Riga[]): Provenienza => ({ righe: r.map((x) => x.id), testo: r.map((x) => x.testo).join(' / ') });
const minuscolo = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const pulito = (s: string) => s.replace(/\s+/g, ' ').replace(/[\s.;:,]+$/, '').trim();
const iso = (g: number, m: number, a: number) => {
  const anno = a < 100 ? (a > 50 ? 1900 + a : 2000 + a) : a;
  if (m < 1 || m > 12 || g < 1 || g > 31) return null;
  return `${anno}-${String(m).padStart(2, '0')}-${String(g).padStart(2, '0')}`;
};
export const aggiungi = (d: string, n: number, unita: 'giorni' | 'settimane' | 'mesi' | 'anni'): string => {
  const x = new Date(d + 'T12:00:00Z');
  if (unita === 'giorni') x.setUTCDate(x.getUTCDate() + n);
  if (unita === 'settimane') x.setUTCDate(x.getUTCDate() + 7 * n);
  if (unita === 'mesi') { const g = x.getUTCDate(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n); x.setUTCDate(Math.min(g, new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate())); }
  if (unita === 'anni') x.setUTCFullYear(x.getUTCFullYear() + n);
  return x.toISOString().slice(0, 10);
};

/* --------------------------------------------------------------------- date */

const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const RE_DATA = new RegExp(String.raw`\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})\b|\b(\d{1,2})\s+(${MESI.join('|')})\s+(\d{4})\b`, 'gi');
const RUOLI: [RuoloData, RegExp][] = [
  ['nascita', /nat[oa]\s+(il|a)|data di nascita|nascita/],
  ['prelievo', /prelievo|raccolta|campione/],
  ['ricovero_dal', /ricoverat[oa] dal|ricovero dal|ingresso|dal\s*$/],
  ['ricovero_al', /\bal\s*$|dimess[oa]|dimissione/],
  ['accesso', /accesso|arrivo|triage/],
  ['refertazione', /referta|validazione|stampa|emissione|firmato|rettificat/],
  ['visita', /visita|consulenza/],
  ['esame', /esame|eseguit|esecuzione/],
];

export function trovaDate(righe: Riga[]): DataTrovata[] {
  const out: DataTrovata[] = [];
  for (const r of righe) {
    for (const m of r.testo.matchAll(RE_DATA)) {
      const data = m[1] ? iso(+m[1], +m[2]!, +m[3]!) : iso(+m[4]!, MESI.indexOf(m[5]!.toLowerCase()) + 1, +m[6]!);
      if (!data) continue;
      /* il ruolo viene dalle parole subito prima della data, nella stessa riga */
      const prima = minuscolo(r.testo.slice(Math.max(0, m.index! - 45), m.index));
      const ultime = prima.slice(prima.search(/\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}(?!.*\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4})/) + 1 || 0);
      let ruolo: RuoloData = 'altra';
      for (const [k, re] of RUOLI) if (re.test(ultime)) { ruolo = k; break; }
      if (ruolo === 'altra' && /^[\p{L}' ]+,\s*$/u.test(r.testo.slice(0, m.index))) ruolo = 'luogo_data';
      const ora = /^\s*(?:ore\s+|alle ore\s+)?(\d{1,2})[:.](\d{2})\b/i.exec(r.testo.slice(m.index! + m[0].length))?.slice(1, 3).join(':') ?? '';
      out.push({ data, ruolo, ora: ora.length === 5 ? ora : ora ? '0' + ora : '', da: da(r) });
    }
  }
  return out;
}

/* ------------------------------------------------------ intestazione e firma */

const PAROLE_STRUTTURA = /\b(ospedal\w*|azienda|a\.?s\.?s\.?t|asl|a\.?u\.?s\.?l|ulss|ats|irccs|policlinico|poliambulatorio|laboratori\w*|clinica|casa di cura|centro|istituto|presidio|fondazione|studio medico)\b/i;
const ACRONIMI = new Set(['asst', 'asl', 'ausl', 'ulss', 'ats', 'irccs', 'ao', 'aou', 'u.o.', 's.c.', 's.r.l.', 's.r.l', 'srl', 'spa', 's.p.a.']);
const MINUSCOLE = new Set(['di', 'del', 'della', 'dei', 'degli', 'delle', 'e', 'a', 'al', 'in', 'per']);

/** «OSPEDALE CIVILE SAN LORENZO» -> «Ospedale Civile San Lorenzo»; le sigle restano maiuscole. */
export function maiuscoleGiuste(s: string, frase = false): string {
  const lettere = s.replace(/[^\p{L}]/gu, '');
  /* quasi tutto maiuscolo (resta minuscolo solo un «S.r.l.»): si riscrive */
  if (!lettere || lettere.replace(/\p{Lu}/gu, '').length > lettere.length * 0.2) return s;
  if (frase) { const l = s.toLowerCase(); return l.charAt(0).toUpperCase() + l.slice(1); }
  return s.split(' ').map((p, i) => {
    const l = p.toLowerCase();
    if (ACRONIMI.has(l)) return ['s.r.l.', 's.r.l', 'srl'].includes(l) ? 'S.r.l.' : p.toUpperCase();
    if (i > 0 && MINUSCOLE.has(l)) return l;
    return l.charAt(0).toUpperCase() + l.slice(1);
  }).join(' ');
}

const DISCIPLINE: [RegExp, string][] = [
  [/pronto soccorso|\bdea\b/, 'Pronto soccorso'], [/medicina interna/, 'Medicina interna'], [/cardiolog/, 'Cardiologia'], [/neurolog/, 'Neurologia'],
  [/diabetolog/, 'Diabetologia'], [/endocrinolog/, 'Endocrinologia'], [/ortoped/, 'Ortopedia'], [/gastroenterolog/, 'Gastroenterologia'],
  [/nefrolog/, 'Nefrologia'], [/pneumolog/, 'Pneumologia'], [/urolog/, 'Urologia'], [/oculist|oftalmolog/, 'Oculistica'], [/dermatolog/, 'Dermatologia'],
  [/geriatr/, 'Geriatria'], [/oncolog/, 'Oncologia'], [/ematolog/, 'Ematologia'], [/reumatolog/, 'Reumatologia'], [/otorino/, 'Otorinolaringoiatria'],
  [/ginecolog/, 'Ginecologia'], [/chirurgi/, 'Chirurgia'], [/fisiatr|riabilitazion/, 'Fisiatria'], [/psichiatr/, 'Psichiatria'],
  [/radiolog|diagnostica per immagini|\brx\b|ecografi|\btac\b|risonanza|\btc\b/, 'Radiologia'],
  [/laboratori|patologia clinica|analisi cliniche/, 'Laboratorio'],
];
export const AREA_DISCIPLINA: Record<string, string> = {
  Cardiologia: 'cardio', Neurologia: 'neuro', Diabetologia: 'metab', Endocrinologia: 'metab', Ortopedia: 'ossa', Gastroenterologia: 'gastro',
  Nefrologia: 'ureno', Urologia: 'ureno', Pneumologia: 'polmoni', Oculistica: 'vista', Dermatologia: 'cute', Oncologia: 'cute', Ematologia: 'sangue',
  Otorinolaringoiatria: 'udito', Psichiatria: 'mente', Geriatria: 'generale', 'Medicina interna': 'generale', Fisiatria: 'ossa',
};

const RE_MEDICO = /\b(?:Dott\.?\s*ssa|Dott\.?|Dr\.?\s*ssa|Dr\.?|Prof\.?\s*ssa|Prof\.?)\s+((?:[A-ZÀ-Ý][a-zà-ÿ']+|[A-ZÀ-Ý]{2,})(?:\s+(?:[A-ZÀ-Ý][a-zà-ÿ']+|[A-ZÀ-Ý]{2,})){1,2})/;
const RUOLO_DIREZIONE = /direttore|responsabile|primario|direzione/i;

/* ----------------------------------------------------------------- sezioni */

const SEZIONI: [string, RegExp][] = [
  ['diagnosi', /^(diagnosi( di dimissione| alla dimissione| conclusiva| finale)?|conclusion[ei]( diagnostica)?|giudizio( diagnostico)?|impressione diagnostica)$/],
  ['terapia', /^(terapia( consigliata| alla dimissione| domiciliare| in atto| prescritta)?|prescrizion[ei]|farmaci)$/],
  ['controlli', /^(si consiglia(no)?|controlli|indicazioni|programma|follow[ -]?up|consigli|raccomandazioni|prossimi controlli|piano)$/],
  ['obiettivo', /^(esame obiettivo|obiettivita'?|parametri( vitali)?|e\.?o\.?)$/],
  ['referto', /^(referto|descrizione|reperto|risultato)$/],
  ['anamnesi', /^(anamnesi( patologica)?( remota| prossima)?|motivo( della visita| del ricovero| dell'accesso)?|quesito( clinico| diagnostico)?|storia clinica)$/],
  ['decorso', /^(decorso( clinico)?|accertamenti|esami eseguiti|ecg|esami)$/],
];

function tipoSezione(testo: string): { tipo: string; titolo: string; resto: string } | null {
  const m = /^\s*([\p{L}' .\-]{2,45}?)\s*(?::\s*(.*))?$/u.exec(testo);
  if (!m) return null;
  const titolo = minuscolo(m[1]!).replace(/\s+/g, ' ').trim();
  for (const [tipo, re] of SEZIONI) if (re.test(titolo)) return { tipo, titolo: m[1]!.trim(), resto: (m[2] ?? '').trim() };
  return null;
}

/* ------------------------------------------------------------ valori di laboratorio */

const QUALITATIVI = /^(negativ[oaie]|positiv[oaie]|assent[ei]|present[ei]|tracce|normale|rar[ie]|scars[ie]|numeros[ie]|limpid[oa]|torbid[oa]|giallo( paglierino)?)$/i;
const RE_NUMERO = /^([<>≤≥]=?\s*)?(\d+(?:[.,]\d+)?)(?:\s*([*HL↑↓+-]{1,2}))?$/;

/** «12,7» «<0,5» «22 H» -> numero o esito; il segno di fuori intervallo si scarta. */
export function leggiValore(s: string): { valore: number | null; testo: string; malformato: boolean } | null {
  const t = s.trim();
  if (QUALITATIVI.test(t)) return { valore: null, testo: t.charAt(0).toUpperCase() + t.slice(1).toLowerCase(), malformato: false };
  const m = RE_NUMERO.exec(t.replace(/\s+(?=[*HL↑↓])/, ' '));
  if (!m) {
    /* un numero con lettere attaccate («9%», «s4L»): probabilmente un errore di lettura */
    return /\d/.test(t) && t.length <= 8 && !/[a-z]{3,}/i.test(t) ? { valore: null, testo: t, malformato: true } : null;
  }
  const n = Number(m[2]!.replace(',', '.'));
  if (m[1]) return { valore: null, testo: `${m[1].replace(/\s+/g, '')}${m[2]}`, malformato: false };
  return { valore: n, testo: '', malformato: false };
}

/** «70 - 100», «< 200», «> 40», «0,3- 1,2»: l'intervallo stampato, solo trascritto. */
export function leggiIntervallo(s: string): { min: number | null; max: number | null } | null {
  const n = (x: string) => Number(x.replace(',', '.'));
  const t = s.trim();
  let m = /^(\d+(?:[.,]\d+)?)\s*[-–÷]\s*(\d+(?:[.,]\d+)?)$/.exec(t);
  if (m) return { min: n(m[1]!), max: n(m[2]!) };
  m = /^(?:<|≤|<=|fino a|inferiore a)\s*(\d+(?:[.,]\d+)?)$/i.exec(t);
  if (m) return { min: null, max: n(m[1]!) };
  m = /^(?:>|≥|>=|superiore a|oltre)\s*(\d+(?:[.,]\d+)?)$/i.exec(t);
  if (m) return { min: n(m[1]!), max: null };
  return null;
}

const eUnita = (s: string) => Boolean(leggiUnita(s)) || /^(x?10\^?\d+\/\w+|[µu]?[gm]?\/?d?l|u\/l|ui\/l|mui\/l|mm\/h|%|mmol\/l|mg\/dl|g\/dl)$/i.test(s.trim());
const TITOLI_COLONNA: [string, RegExp][] = [
  ['nome', /^(esame|esami|analisi|test|parametro|prestazione|descrizione)$/i],
  ['valore', /^(risultato|esito|valore|risultati)$/i],
  ['um', /^(u\.?\s?m\.?|unit[aà]|unita' di misura|unità di misura)$/i],
  ['rif', /^(valori di riferimento|intervallo( di riferimento)?|riferimento|range|v\.?\s?r\.?|valori normali)$/i],
  ['metodo', /^(metodo|metodica)$/i],
];

function valoriLaboratorio(righe: Riga[], fonte: DocumentoLetto['fonte']): { valori: ValoreProposto[]; usate: Set<string> } {
  const valori: ValoreProposto[] = [];
  const usate = new Set<string>();
  let colonne: { tipo: string; x: number }[] | null = null;
  let sezione = '';
  for (const r of righe) {
    const tipi = r.celle.map((c) => TITOLI_COLONNA.find(([, re]) => re.test(c.testo.trim()))?.[0] ?? null);
    if (tipi.filter(Boolean).length >= 2) { colonne = r.celle.map((c, i) => ({ tipo: tipi[i] ?? '?', x: c.x })); usate.add(r.id); continue; }
    if (!colonne) continue;
    /* titolo di sezione: una sola cella, senza cifre, nella colonna dei nomi */
    if (r.celle.length === 1 && !/\d/.test(r.testo) && r.testo.length < 50 && !RE_MEDICO.test(r.testo) && !/:/.test(r.testo)) { sezione = r.testo.trim(); continue; }
    if (r.celle.length < 2) continue;
    const campi: Record<string, string> = {};
    for (const c of r.celle) {
      const vicina = colonne.reduce((a, b) => (Math.abs(b.x - c.x) < Math.abs(a.x - c.x) ? b : a));
      const k = Math.abs(vicina.x - c.x) < 0.06 ? vicina.tipo : null;
      /* senza una colonna vicina si riconosce dal contenuto */
      const tipo = k ?? (eUnita(c.testo) ? 'um' : leggiIntervallo(c.testo) ? 'rif' : leggiValore(c.testo) ? 'valore' : 'nome');
      campi[tipo] = campi[tipo] ? campi[tipo] + ' ' + c.testo : c.testo;
    }
    if (!campi.nome || !campi.valore || !/\p{L}{2}/u.test(campi.nome)) continue;
    /* unita' finita nella colonna dei riferimenti e viceversa (colonne strette) */
    if (campi.rif && !leggiIntervallo(campi.rif) && eUnita(campi.rif) && !campi.um) { campi.um = campi.rif; delete campi.rif; }
    const v = leggiValore(campi.valore);
    if (!v) continue;
    const rif = campi.rif ? leggiIntervallo(campi.rif) : null;
    let um = (campi.um ?? '').trim();
    const riparata = fonte === 'ocr' && um && !leggiUnita(um) ? riparaUnita(um) : null;
    if (riparata) um = riparata;
    const nome = campi.nome.trim();
    const incerta = fonte === 'ocr' && r.conf !== null && r.conf < 80;
    valori.push({
      nome_referto: nome, sezione, valore: v.valore, testo: v.testo, um, min: rif?.min ?? null, max: rif?.max ?? null,
      parametro: normalizza({ nome, um, sezione }, { fuzzy: true }), da: da(r),
      da_verificare: v.malformato ? `il valore «${campi.valore}» non sembra un numero: leggilo sul documento`
        : incerta ? `lettura poco sicura (${Math.round(r.conf!)}%): confronta numero, unita' e intervallo con il documento` : null,
    });
    usate.add(r.id);
  }
  return { valori, usate };
}

/**
 * Unita' storpiate dall'OCR: «/» letto come «I» o perso, «^» letto come «%».
 * Si accetta solo se UNA sola riparazione da' un'unita' riconosciuta; il valore resta comunque da verificare.
 */
export function riparaUnita(um: string): string | null {
  const candidati = new Set<string>();
  const s = um.replace(/(10)%(\d)/, '$1^$2');
  if (leggiUnita(s)) return s;
  for (let i = 1; i < s.length; i++) {
    candidati.add(s.slice(0, i) + '/' + s.slice(i));
    if (/[Il1|]/.test(s[i]!)) candidati.add(s.slice(0, i) + '/' + s.slice(i + 1));
  }
  const buoni = [...candidati].filter((c) => leggiUnita(c));
  const grandezze = new Set(buoni.map((c) => leggiUnita(c)!.grandezza + leggiUnita(c)!.fattore));
  return grandezze.size === 1 ? buoni[0]! : null;
}

/* parametri vitali scritti nel testo dell'esame obiettivo */
function valoriNelTesto(r: Riga, sezione: string): ValoreProposto[] {
  const out: ValoreProposto[] = [];
  /* il parametro si riconosce dal nome completo; sul foglio resta scritto com'era («PA 135/85 mmHg») */
  const aggiungi = (nome: string, stampato: string, valore: number, um: string) => out.push({
    nome_referto: stampato.trim(), sezione, valore, testo: '', um, min: null, max: null, parametro: normalizza({ nome, um }), da: da(r), da_verificare: null,
  });
  for (const m of r.testo.matchAll(/\b(?:PA|P\.A\.|pressione arteriosa)\s*:?\s*(\d{2,3})\s*\/\s*(\d{2,3})\s*(mm\s?Hg)?/gi)) {
    aggiungi('Pressione sistolica', m[0], +m[1]!, 'mmHg'); aggiungi('Pressione diastolica', m[0], +m[2]!, 'mmHg');
  }
  for (const m of r.testo.matchAll(/\b(?:FC|F\.C\.|frequenza cardiaca)\s*:?\s*(\d{2,3})\s*(bpm|b\/min|battiti)/gi)) aggiungi('Frequenza cardiaca', m[0], +m[1]!, 'bpm');
  for (const m of r.testo.matchAll(/\b(?:SpO2|Sat\.?\s?O2|saturazione)\s*:?\s*(\d{2,3})\s*%/gi)) aggiungi('Saturazione', m[0], +m[1]!, '%');
  for (const m of r.testo.matchAll(/\bpeso\s*:?\s*(\d{2,3}(?:[.,]\d)?)\s*kg/gi)) aggiungi('Peso', m[0], Number(m[1]!.replace(',', '.')), 'kg');
  return out;
}

/* ------------------------------------------------------------ testo libero */

const NEGATIVA = /^(non\b|nessun|assenza|assenti|negativ|esclus|senza\b|nei limiti|nella norma|normal[ei]\b|regolar[ei]\b|nulla|no\b)/i;
const NORMALE = /\b(nei limiti|nella norma|liberi|pervi[ae]?|conservat[oaie]|regolar[ei]|in sede|indenne|alitiasic[ao]|di normali dimensioni)\b/i;
const INCERTA = /\b(sospett[oaie]|probabil[ei]|possibil[ei]|verosimil[ei]|compatibil[ei] con|da confermare|da escludere|ipotesi di|\?)/i;

function diagnosiDa(r: Riga, frase: string): DiagnosiProposta | null {
  let t = pulito(frase);
  if (!t || t.length < 4 || NEGATIVA.test(t) || NORMALE.test(t)) return null;
  const certezza = INCERTA.test(t) ? 'da_confermare' : 'certo';
  t = t.replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\b(sospett[oaie]|probabil[ei]|possibil[ei]|verosimil[ei]|ipotesi di)\s+/gi, '')
    .replace(/\s+(in buon compenso|ben compensat[oa]|in compenso|stabile|nota da.*)$/i, '');
  t = pulito(t);
  return t ? { nome: t.charAt(0).toUpperCase() + t.slice(1), certezza, da: da(r) } : null;
}

const RE_FARMACO = /^([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'\-/ ]*?[A-Za-zÀ-ÿ])\s+(\d+(?:[.,]\d+)?(?:\s*\/\s*\d+(?:[.,]\d+)?)?\s*(?:mg|g|mcg|µg|ug|ml|UI|U|gtt|%|mg\/ml))\b\s*(.*)$/i;
function farmacoDa(r: Riga, frase: string): FarmacoProposto | null {
  const m = RE_FARMACO.exec(pulito(frase));
  if (!m) return null;
  const resto = m[3]!.trim();
  const durata = /\bper\s+\d+\s+(giorni|settimane|mesi)\b/i.exec(resto)?.[0] ?? '';
  return { nome: m[1]!.trim(), dosaggio: m[2]!.replace(/\s+/g, ' '), posologia: pulito(resto.replace(durata, '')), al_bisogno: /al bisogno|se necessario|\bsos\b/i.test(resto), durata, da: da(r) };
}

const IMAGING = /\b(rx|radiografi\w*|ecografi\w*|eco\b|ecocolordoppler|doppler|tac|tc\b|risonanza|rm\b|rmn|scintigrafi\w*|mammografi\w*|moc|densitometri\w*|pet)\b/i;
const ESAME = /\b(esam[ei]|ematic\w*|prelievo|ecocardiogramma|ecg|elettrocardiogramma|holter|elettromiografi\w*|emg|eeg|elettroencefalogramma|spirometri\w*|endoscopi\w*|gastroscopi\w*|colonscopi\w*|test|profilo|emocromo|biopsi\w*)\b/i;
const VISITA = /\b(visita|controllo|rivalutazione|consulenza|follow[ -]?up|valutazione)\b/i;

function controlliDa(r: Riga, frase: string, base: string | null): ControlloProposto[] {
  const t = pulito(frase);
  if (!t || NEGATIVA.test(t)) return [];
  const intervallo = /\b(tra|fra|entro|dopo|a distanza di)\s+(\d+|un|una|due|tre|quattro|sei|dodici)\s+(giorn[oi]|settiman[ae]|mes[ei]|ann[oi])\b/i.exec(t);
  const numeri: Record<string, number> = { un: 1, una: 1, due: 2, tre: 3, quattro: 4, sei: 6, dodici: 12 };
  let entro: string | null = null;
  if (intervallo && base) {
    const n = numeri[intervallo[2]!.toLowerCase()] ?? Number(intervallo[2]);
    const u = intervallo[3]!.toLowerCase().startsWith('giorn') ? 'giorni' : intervallo[3]!.toLowerCase().startsWith('settiman') ? 'settimane' : intervallo[3]!.toLowerCase().startsWith('mes') ? 'mesi' : 'anni';
    entro = aggiungi(base, n, u);
  }
  const condizione = /\b(se|qualora|in caso di)\b.*$/i.exec(t)?.[0] ?? '';
  /* «Controllo cardiologico tra 6 mesi con ecocardiogramma»: due impegni con la stessa finestra */
  const pezzi = t.replace(condizione, '').split(/\s*;\s*|\s+con\s+(?=(?:\w+\s+){0,2}(?:rx|eco|ecocardiogramma|ecg|esami|tac|risonanza|holter|emg))/i);
  const out: ControlloProposto[] = [];
  for (const p of pezzi) {
    const tipo = IMAGING.test(p) ? 'imaging' : ESAME.test(p) ? 'esame' : VISITA.test(p) ? 'visita' : null;
    if (!tipo) continue;
    const tit = pulito(p.replace(/\b(tra|fra|entro|dopo|a distanza di)\s+\S+\s+\S+/i, '').replace(/^(si consiglia|eseguire|ripetere|programmare|effettuare)\s+/i, ''));
    out.push({ tit: tit.charAt(0).toUpperCase() + tit.slice(1), tipo: tipo === 'esame' && /ecocardiogramma/i.test(p) ? 'esame' : tipo, entro, condizione: pulito(condizione), da: da(r) });
  }
  return out;
}

/* ------------------------------------------------------------------ ricette */

/**
 * Il valore di un'etichetta di modulo: dopo l'etichetta nella stessa cella («PRIORITA': B»),
 * oppure nella riga sotto, nella colonna dell'etichetta (promemoria della ricetta elettronica).
 */
/* ---------------------------------------------------------------- il paziente */

/** Le etichette con cui i referti scrivono di chi sono (18/12: «Nome Cognome:» non era riconosciuta). */
const ETICHETTA_PAZIENTE = /\b(?:nome\s+e\s+cognome|nome\s*[/,]?\s*cognome|cognome\s+e\s+nome|cognome\s*[/,]?\s*nome|nominativo|paziente|assistit[oa]|intestatari[oa]|sig\.?\s?(?:ra)?)\b(?!\s+del\s+medico)\s*[:.\-–]?\s*/i;
/** Dove finisce il nome: un'altra etichetta, un numero, una virgola, uno spazio largo. */
const DOPO_IL_NOME = /\s*(?:[,;(]|\s{2,}|\d|\b(?:nat[oa]|data|sesso|codice|c\.?\s?f\b|cf|et[aà]|nascita|indirizzo|residen\w*|tel\w*|n\.|nr|id|reparto|cartella|anni|sesso)\b)/i;
const PAROLA_NOME = /^(?:[A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ'’-]+|d[aei]|del(?:la)?|la|lo|van|von)$/;

/** Le parole del nome all'inizio di un testo: da 2 a 4, altrimenti niente. */
export function nomeInTesta(testo: string): string | null {
  const fine = DOPO_IL_NOME.exec(testo);
  const parole = (fine ? testo.slice(0, fine.index) : testo).trim().split(/\s+/).filter(Boolean);
  if (parole.length < 2 || parole.length > 4 || !parole.every((p) => PAROLA_NOME.test(p))) return null;
  return parole.join(' ');
}

/** Il nome del paziente: dopo l'etichetta nella stessa cella, nella cella accanto o nella riga sotto; oppure «Cognome:» e «Nome:» separati. */
export function trovaPaziente(righe: Riga[]): string | null {
  for (let i = 0; i < righe.length; i++) {
    const r = righe[i]!;
    const celle = r.celle.length ? r.celle : [{ testo: r.testo, x: 0, x2: 1 }];
    for (let k = 0; k < celle.length; k++) {
      const m = ETICHETTA_PAZIENTE.exec(celle[k]!.testo);
      if (!m) continue;
      const candidati = [celle[k]!.testo.slice(m.index + m[0].length), celle[k + 1]?.testo ?? '',
        ...righe.slice(i + 1, i + 2).flatMap((s) => s.celle.filter((c) => Math.abs(c.x - celle[k]!.x) < 0.04).map((c) => c.testo))];
      for (const c of candidati) { const n = nomeInTesta(c.trim()); if (n) return n; }
    }
  }
  /* «Cognome: ROSSI» e «Nome: MARIO» in due posti diversi */
  const solo = (re: RegExp) => {
    for (const r of righe) {
      const m = re.exec(r.testo);
      if (m) { const p = m[1]!.trim().split(/\s+/)[0]; if (p && /^[A-ZÀ-ÖØ-Þ]/.test(p)) return p; }
    }
    return null;
  };
  const cognome = solo(/\bcognome\s*[:.]\s*([A-Za-zÀ-ÿ'’-]+)/i), nome = solo(/(?<!cog)\bnome\s*[:.]\s*([A-Za-zÀ-ÿ'’-]+)/i);
  return cognome && nome ? `${nome} ${cognome}` : null;
}

export function valoreEtichetta(righe: Riga[], re: RegExp): { testo: string; riga: Riga } | null {
  for (let i = 0; i < righe.length; i++) {
    const r = righe[i]!;
    for (const c of r.celle) {
      const m = re.exec(c.testo);
      if (!m) continue;
      const dopo = c.testo.slice(m.index + m[0].length).replace(/^[\s:.\-–]+/, '').trim();
      if (dopo) return { testo: dopo, riga: r };
      /* la riga sotto, o quella dopo se in mezzo c'e' il seguito di un'altra etichetta: la prima cella allineata */
      for (const sotto of righe.slice(i + 1, i + 3)) {
        const cella = sotto.celle.find((x) => Math.abs(x.x - c.x) < 0.04);
        if (cella) return { testo: cella.testo.trim(), riga: sotto };
      }
      return null;
    }
  }
  return null;
}

const frase = (t: string) => { const l = pulito(t).toLowerCase(); return l.charAt(0).toUpperCase() + l.slice(1); };

function leggiRicetta(righe: Riga[], testo: string, data: string | null): RicettaLetta {
  const nre = /\b(\d{4}[A-Z])\s?(\d{10})\b/.exec(testo);
  const pr = valoreEtichetta(righe, /(?:classe di )?priorit[aà]'?(?: della prescrizione)?(?:\s*\(u,\s*b,\s*d,\s*p\))?/i);
  const priorita = (/^([UBDP])(?![A-Za-z0-9])/.exec(pr?.testo.trim() ?? '')?.[1] ?? '') as Priorita | '';
  const es = valoreEtichetta(righe, /\besenzione\b/i);
  const esenzione = es && !/non esente/i.test(es.testo) ? es.testo.split(/\s{2,}/)[0]!.trim() : '';
  const qu = valoreEtichetta(righe, /quesito diagnostico/i);
  const prestazioni: PrestazioneLetta[] = [];
  for (const r of righe) {
    const m = /^(\d{2}\.\d{1,2}(?:\.\d{1,2})?)\s+(\D.{2,})$/.exec(r.celle[0]?.testo.trim() ?? '');
    if (!m) continue;
    const descrizione = frase(m[2]!);
    const tipo = IMAGING.test(descrizione) ? 'imaging' : /\bvisita\b/i.test(descrizione) ? 'visita' : 'esame';
    const q = Number(/^\d{1,2}$/.exec(r.celle[1]?.testo.trim() ?? '')?.[0] ?? 1);
    prestazioni.push({ codice: m[1]!, descrizione, quantita: q, tipo, entro: priorita && data ? aggiungi(data, giorniPriorita(priorita, tipo), 'giorni') : null, da: da(r) });
  }
  return { nre: nre ? nre[1]! + nre[2]! : '', priorita, esenzione, quesito: qu ? frase(qu.testo) : '', prestazioni };
}

/* --------------------------------------------------------------------- tutto */

export function estrai(doc: DocumentoLetto): Estrazione {
  const righe = doc.righe;
  const avvisi = [...doc.avvisi];
  const testoMin = minuscolo(testoDi(doc));

  /* paziente: solo per il controllo «e' davvero di questa persona?» */
  const trovato = trovaPaziente(righe);
  let paziente: Estrazione['paziente'] = trovato ? { nome: maiuscoleGiuste(trovato), nascita: '' } : null;
  const eRicetta = /ricetta elettronica|promemoria per l.assistito|\bimpegnativa\b|\bnre\b|codice nre|ricetta dematerializzata/.test(testoMin);
  /* sulla ricetta l'assistito ha la sua etichetta: vale piu' della ricerca generica */
  if (eRicetta) {
    const ass = valoreEtichetta(righe, /cognome e nome(?:\s*\/\s*iniziali)? dell.assistito/i) ?? valoreEtichetta(righe, /^\s*assistito\b/i);
    const nome = ass ? pulito(ass.testo.split(/\s{2,}|\bcodice fiscale\b|\bc\.\s?f\./i)[0]!) : '';
    if (nome) paziente = { nome: maiuscoleGiuste(nome), nascita: paziente?.nascita ?? '' };
  }
  const date = trovaDate(righe);
  const nascita = date.find((d) => d.ruolo === 'nascita');
  if (paziente && nascita) paziente.nascita = nascita.data;

  /* intestazione: le righe sopra il titolo o i dati del paziente */
  const fineTesta = righe.findIndex((r) => /paziente|sig\.|nat[oa] il|cognome/i.test(r.testo));
  const testa = righe.slice(0, fineTesta > 0 ? fineTesta : 4).filter((r) => r.pagina === 1);
  const rigaStruttura = testa.find((r) => PAROLE_STRUTTURA.test(r.testo) && !RE_MEDICO.test(r.testo)) ?? null;
  const struttura = rigaStruttura ? maiuscoleGiuste(pulito(rigaStruttura.testo.split(/\s+[–-]\s+(?=via|viale|corso|piazza|tel)/i)[0]!)) : '';

  /* titolo: la prima riga che nomina il tipo di documento (non la struttura, non una sezione, non una tabella) */
  const sezioniTesto = righe.map((r) => tipoSezione(r.testo));
  const titoloRiga = righe.find((r, i) => r !== rigaStruttura && !sezioniTesto[i] && r.celle.length === 1 && r.testo.length < 70 && !/\d{2}[/.]\d{2}/.test(r.testo)
    && /visita|consulenza|ecografia|rx|radiografia|tac|risonanza|lettera|verbale|referto|esame|ecg|holter|certificato|ricetta|impegnativa/i.test(r.testo)) ?? null;
  let titolo = titoloRiga ? maiuscoleGiuste(pulito(titoloRiga.testo), true) : '';

  /* valori di laboratorio */
  const lab = valoriLaboratorio(righe, doc.fonte);

  /* in un referto di laboratorio le righe con «esame» sono titoli di sezione, non del documento */
  if (lab.valori.length >= 3 && titoloRiga && righe.indexOf(titoloRiga) > righe.findIndex((r) => lab.usate.has(r.id))) titolo = '';

  /* tipo di documento ed evento */
  const t = minuscolo(titolo + ' ' + testa.map((r) => r.testo).join(' '));
  const tipo_documento: TipoDocumentoLetto = eRicetta ? 'impegnativa' : /lettera di dimissione|dimissione ospedaliera/.test(testoMin) ? 'lettera_dimissione'
    : /\bricetta\b|\bnre\b/.test(t) ? 'ricetta' : /impegnativa/.test(t) ? 'impegnativa' : /certificat/.test(t) ? 'certificato' : 'referto';
  const tipo_evento: Estrazione['tipo_evento'] = eRicetta ? 'nota' : lab.valori.length >= 3 ? 'esame'
    : IMAGING.test(titolo) || /radiolog|diagnostica per immagini/.test(t) ? 'imaging'
      : /visita|consulenza|pronto soccorso|dimissione|ambulatorio/.test(t + ' ' + testoMin.slice(0, 600)) ? 'visita' : 'nota';

  /* disciplina: prima l'intestazione e il titolo, poi la firma */
  const firmaTesto = minuscolo(righe.slice(-4).map((r) => r.testo).join(' '));
  const disciplina = eRicetta ? '' : (lab.valori.length >= 3 ? 'Laboratorio' : '') || DISCIPLINE.find(([re]) => re.test(minuscolo(titolo)))?.[1]
    || DISCIPLINE.find(([re]) => re.test(minuscolo(testa.map((r) => r.testo).join(' '))))?.[1] || DISCIPLINE.find(([re]) => re.test(firmaTesto))?.[1] || '';

  /* medico: chi firma (in fondo), non il direttore in intestazione */
  let medico = '';
  const candidati = righe.map((r, i) => ({ r, i, m: RE_MEDICO.exec(r.testo) })).filter((x) => x.m);
  const firmatari = candidati.filter((x) => !RUOLO_DIREZIONE.test(x.r.testo) && !RUOLO_DIREZIONE.test(righe[x.i - 1]?.testo ?? '') && !testa.includes(x.r));
  const scelto = firmatari[firmatari.length - 1] ?? candidati[candidati.length - 1];
  if (scelto) medico = maiuscoleGiuste(scelto.m![1]!.trim());
  /* sul promemoria della ricetta: «COGNOME E NOME DEL MEDICO: ROSSI LUCIA» */
  const delMedico = eRicetta && !scelto ? valoreEtichetta(righe, /cognome e nome del medico|medico prescrittore/i) : null;
  if (delMedico) { const p = maiuscoleGiuste(pulito(delMedico.testo)).split(' '); medico = p.length === 2 ? `${p[1]} ${p[0]}` : p.join(' '); }

  /* data dell'evento, secondo il tipo */
  const utili = date.filter((d) => d.ruolo !== 'nascita');
  const prima = (...ruoli: RuoloData[]) => ruoli.map((k) => utili.find((d) => d.ruolo === k)).find(Boolean) ?? null;
  const scelta = eRicetta ? prima('altra', 'luogo_data', 'refertazione')
    : tipo_documento === 'lettera_dimissione' ? prima('ricovero_al', 'refertazione', 'luogo_data')
    : tipo_evento === 'esame' ? prima('prelievo', 'esame', 'refertazione')
      : prima('visita', 'esame', 'accesso', 'luogo_data', 'refertazione', 'altra');
  const dataEvento = scelta ?? utili[0] ?? null;
  if (!dataEvento) avvisi.push('Data del documento non trovata: scegli tu la data');

  const identificativo = /(?:n\.?\s*accettazione|accettazione n\.?|richiesta n\.?|n\.?\s*richiesta|n\.?\s*referto|referto n\.?|n\.?\s*pratica|n\.?\s*nosologico)\s*:?\s*([A-Z0-9][A-Z0-9\-/]{3,})/i.exec(testoDi(doc))?.[1] ?? '';
  const ricetta = eRicetta ? leggiRicetta(righe, testoDi(doc), dataEvento?.data ?? null) : null;
  if (ricetta?.prestazioni.length) titolo = `Ricetta: ${ricetta.prestazioni.map((p) => p.descrizione.toLowerCase()).join(', ')}`;
  else if (eRicetta) titolo = 'Ricetta';
  const rettifica = /rettificat|sostituisce il (precedente|referto)|referto integrativo|annulla e sostituisce/i.test(testoDi(doc));

  /* sezioni del testo libero */
  const sezioni: Estrazione['sezioni'] = [];
  const diagnosi: DiagnosiProposta[] = [];
  const farmaci: FarmacoProposto[] = [];
  const controlli: ControlloProposto[] = [];
  const valori = [...lab.valori];
  let corrente: { tipo: string; titolo: string; righe: Riga[] } | null = null;
  const chiudi = () => { if (corrente) sezioni.push({ titolo: corrente.titolo, tipo: corrente.tipo, testo: corrente.righe.map((r) => r.testo).join('\n') }); };
  const perRiga: { r: Riga; tipo: string; testo: string }[] = [];
  righe.forEach((r, i) => {
    if (lab.usate.has(r.id)) return;
    const s = sezioniTesto[i];
    if (s) { chiudi(); corrente = { tipo: s.tipo, titolo: s.titolo, righe: [] }; if (s.resto) { corrente.righe.push(r); perRiga.push({ r, tipo: s.tipo, testo: s.resto }); } return; }
    if (corrente && !RE_MEDICO.test(r.testo) && !/^(il|la)\s+(medico|cardiologo|radiologo|dirigente|specialista|neurologo)/i.test(r.testo)) { corrente.righe.push(r); perRiga.push({ r, tipo: corrente.tipo, testo: r.testo }); }
  });
  chiudi();

  const haDiagnosi = perRiga.some((x) => x.tipo === 'diagnosi');
  for (const x of perRiga) {
    const frasi = x.testo.split(/(?<=\.)\s+(?=[A-ZÀ-Ý])|\s*;\s*/);
    if (x.tipo === 'diagnosi' || (x.tipo === 'referto' && !haDiagnosi && tipo_evento === 'imaging')) {
      for (const f of frasi) { const d = diagnosiDa(x.r, f); if (d) diagnosi.push(d); }
    }
    if (x.tipo === 'terapia') for (const f of x.testo.split(/\s*;\s*/)) { const fm = farmacoDa(x.r, f); if (fm) farmaci.push(fm); }
    if (x.tipo === 'controlli') for (const f of frasi) controlli.push(...controlliDa(x.r, f, dataEvento?.data ?? null));
    if (x.tipo === 'obiettivo') valori.push(...valoriNelTesto(x.r, 'Esame obiettivo'));
  }

  for (const p of ricetta?.prestazioni ?? []) controlli.push({ tit: p.descrizione, tipo: p.tipo, entro: p.entro, condizione: '', da: p.da });
  if (eRicetta && !ricetta?.prestazioni.length) avvisi.push('È una ricetta, ma non trovo le prestazioni prescritte (codice e nome): per ora leggo le ricette per visite ed esami, non quelle dei farmaci');
  if (!eRicetta && !valori.length && !diagnosi.length && !farmaci.length && !controlli.length)
    avvisi.push('Di questo documento ho letto il testo, ma non so ancora riconoscerne il contenuto: per ora leggo referti di laboratorio, visite, dimissioni, pronto soccorso, immagini e ricette per prestazioni');
  if (paziente === null) avvisi.push('Non trovo il nome del paziente: controlla che il documento sia della persona giusta');
  if (valori.some((v) => v.da_verificare)) avvisi.push(`${valori.filter((v) => v.da_verificare).length} valori da controllare a occhio`);

  return {
    tipo_documento, tipo_evento, titolo, data: dataEvento?.data ?? null, ora: dataEvento?.ora ?? '', date,
    struttura, disciplina, medico, paziente, identificativo, rettifica, ricetta, sezioni, valori, diagnosi, farmaci, controlli,
    testo: testoDi(doc), avvisi,
  };
}
