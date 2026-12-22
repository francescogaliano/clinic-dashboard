/*
 * Aiuti comuni alle viste cliniche: date, icone e colori delle aree e dei tipi.
 * Riprendono la vecchia app (legacy/), che resta la specifica.
 *
 * Regola 5: qui non c'è nessuna funzione che giudica un valore (dentro/fuori,
 * migliora/peggiora). Si mostrano il dato e l'intervallo stampato dal laboratorio.
 */
import type { Area } from '@quadro/shared';

export const ICONA_AREA: Record<string, string> = {
  mente: '🧠', neuro: '⚡', cardio: '🫀', polmoni: '🫁', gastro: '🫙', ureno: '🫘', metab: '⚗️',
  sangue: '🩸', udito: '👂', vista: '👁️', ossa: '🦴', cute: '🩹', certif: '📑', generale: '🛡️',
};

export const TIPI_EVENTO: Record<string, { eti: string; colore: string; icona: string }> = {
  visita: { eti: 'Visita', colore: 'var(--visita)', icona: '🏥' },
  esame: { eti: 'Esame', colore: 'var(--esame)', icona: '🔬' },
  imaging: { eti: 'Imaging', colore: 'var(--imaging)', icona: '📡' },
  terapia: { eti: 'Terapia', colore: 'var(--terapia)', icona: '💊' },
  nota: { eti: 'Sintomo o nota', colore: 'var(--nota)', icona: '📝' },
  certificato: { eti: 'Certificato', colore: 'var(--nota)', icona: '📑' },
  vaccino: { eti: 'Vaccino', colore: 'var(--esame)', icona: '💉' },
  sentire: { eti: 'Sentire il medico', colore: 'var(--visita)', icona: '📞' },
  altro: { eti: 'Altro', colore: 'var(--nota)', icona: '📌' },
};

/** Visite, esami e vaccini si prenotano; una telefonata al medico, un certificato o un promemoria si fanno e basta. */
export const siPrenota = (x: { tipo: string; genere?: string }) => ['visita', 'esame', 'imaging', 'vaccino'].includes(x.tipo) || (x.tipo !== 'sentire' && Boolean(x.genere));
/** Come si dice quando non c'è ancora un giorno. */
export const daFissare = (x: { tipo: string; genere?: string }) => (siPrenota(x) ? 'da prenotare' : 'da fare');

/** Un documento che porta l'esito: il referto o la lettera di dimissione. Un'impegnativa, una ricetta o una fattura no (stessa regola in agenda.ts e percorsi.ts). */
export const eReferto = (x: { tipo_doc: string }) => x.tipo_doc === 'referto' || x.tipo_doc === 'lettera_dimissione';
type ConDoc = { id: string; allegati: { id: string; tipo_doc: string }[] };
export const haReferto = (e: ConDoc, d: { documenti: { evento_id: string | null; tipo_doc: string }[] }) => e.allegati.some(eReferto) || d.documenti.some((x) => x.evento_id === e.id && eReferto(x));

/** Mezzanotte locale di una data AAAA-MM-GG (o null). */
export function giorno(s: string | null | undefined): Date | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
  const [a, m, g] = s.slice(0, 10).split('-').map(Number) as [number, number, number];
  return new Date(a, m - 1, g);
}
/** Il giorno (AAAA-MM-GG) di un momento salvato in UTC, nel fuso del telefono: dopo mezzanotte resta oggi, non ieri.
 *  Una data senza ora resta com'è. Prova caregiver 14/12/2026 (esito «arrivato il 13» alle 00:27 del 14). */
export function giornoDi(x: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(x)) return x;
  const t = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(x) ? x : `${x.replace(' ', 'T')}Z`);
  return Number.isNaN(t.getTime()) ? x.slice(0, 10) : isoLocale(t);
}
export const isoLocale = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function oggiIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Giorni da oggi (negativi = passato). NaN se la data manca. */
export function gg(s: string | null | undefined): number {
  const d = giorno(s);
  if (!d) return NaN;
  const o = giorno(oggiIso())!;
  return Math.round((d.getTime() - o.getTime()) / 86_400_000);
}
/** 05/12/2026 */
export function corto(s: string | null | undefined): string {
  const d = giorno(s);
  return d ? d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
}
/** 0042: il giorno di una cosa, o solo il mese se del giorno non ci si ricorda. Il «primo del mese» salvato serve all'ordine, non si mostra. */
type ConData = { data: string | null; data_precisa?: string } | null | undefined;
const soloMese = (e: ConData) => e?.data_precisa === 'mese' && Boolean(e.data);
export const cortoEv = (e: ConData): string => (soloMese(e) ? mese(e!.data) : corto(e?.data));
/** «del 05/12/2026», «di giugno 2026» */
export const delEv = (e: ConData): string => (soloMese(e) ? `di ${mese(e!.data)}` : `del ${corto(e?.data)}`);
/** «il 05/12/2026», «a giugno 2026» */
export const ilEv = (e: ConData): string => (soloMese(e) ? `a ${mese(e!.data)}` : `il ${corto(e?.data)}`);
/** «marzo 2027» */
export function mese(s: string | null | undefined): string {
  const d = giorno(s);
  return d ? d.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }) : '';
}
export function fraQuanto(s: string | null | undefined): string {
  const n = gg(s);
  if (Number.isNaN(n)) return '';
  if (n === 0) return 'oggi';
  if (n === 1) return 'domani';
  if (n === -1) return 'ieri';
  if (n < 0) return `${-n} giorni fa`;
  if (n < 45) return `fra ${n} giorni`;
  return `fra circa ${Math.round(n / 30)} mesi`;
}
export function anni(nato: string | null | undefined): number | null {
  const d = giorno(nato);
  if (!d) return null;
  const o = new Date();
  let a = o.getFullYear() - d.getFullYear();
  if (o.getMonth() < d.getMonth() || (o.getMonth() === d.getMonth() && o.getDate() < d.getDate())) a--;
  return a;
}

/** Numero all'italiana, senza zeri inutili. */
export const numero = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v).replace('.', ','));

export function mappaAree(aree: Area[]) {
  const m = new Map(aree.map((a) => [a.id, a]));
  return {
    nome: (id: string | undefined) => (id ? m.get(id)?.nome ?? id : ''),
    colore: (id: string | undefined) => (id ? m.get(id)?.colore ?? 'var(--ink-3)' : 'var(--ink-3)'),
    icona: (id: string | undefined) => (id ? ICONA_AREA[id] ?? '◇' : '◇'),
    tutte: aree,
  };
}
export type Aree = ReturnType<typeof mappaAree>;

/** 100050 → «1.000,50 €» (in italiano anche le migliaia di quattro cifre hanno il punto) */
export const euro = (cent: number) => `${Math.trunc(cent / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${String(cent % 100).padStart(2, '0')} €`;

/** «ieri», «3 giorni fa», «21 mesi fa», «3 anni fa»: quanto tempo è passato, sempre per difetto (3 anni e 8 mesi non sono «4 anni»). */
export function quantoFa(iso: string, oggi = oggiIso()): string {
  const g = Math.round((Date.parse(oggi) - Date.parse(iso)) / 86_400_000);
  if (g <= 0) return 'oggi';
  if (g === 1) return 'ieri';
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number], [a2, m2, d2] = oggi.split('-').map(Number) as [number, number, number];
  const mesi = (a2 - a) * 12 + m2 - m - (d2 < d ? 1 : 0);
  if (mesi < 1) return `${g} giorni fa`;
  if (mesi < 24) return mesi === 1 ? 'un mese fa' : mesi === 12 ? 'un anno fa' : `${mesi} mesi fa`;
  return `${Math.floor(mesi / 12)} anni fa`;
}

/** Un link incollato senza «https://» davanti (www.ospedale.it/…) lo si completa. */
export const conHttps = (x: string) => { const t = x.trim(); return !t || /^https?:\/\//i.test(t) ? t : `https://${t}`; };
