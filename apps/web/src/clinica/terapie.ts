/*
 * Le parole delle terapie a cicli (0060, doc 40, mockup TC1–TC7), senza React. I conti sul calendario stanno in packages/shared.
 * Si dice cosa è scritto e quando cade: mai se un sintomo dipende dalla terapia o se una seduta si può fare (regola 5).
 */
import { aggiungiGiorni, aperta, daDecidere, giornoDelCiclo, giorniTra, inOrdine, nomeSeduta, type EsitoScelta, type Farmaco, type Impegno, type Scelta, type Seduta, type Terapia } from '@quadro/shared';
import type { Dati } from './dati';
import { oggiIso } from './comuni';
import { quandoDopo } from './parole';
import { servePer } from './rami';

export const ICO_TERAPIA: Record<Terapia['genere'], string> = { chemio: '💧', immuno: '🛡️', radio: '☢️', infusione: '🩸', altro: '🏥' };
const data = (x: string, o: Intl.DateTimeFormatOptions) => new Date(`${x}T12:00:00`).toLocaleDateString('it-IT', o);
/** «14 dicembre»; con l'anno solo se non è questo o il prossimo a gennaio. */
export const giornoMese = (x: string) => { const altro = Math.abs(+x.slice(0, 4) - +oggiIso().slice(0, 4)) > 1; return data(x, { day: 'numeric', month: 'long', ...(altro ? { year: 'numeric' } : {}) }); };
export const giornoPieno = (x: string) => data(x, { weekday: 'long', day: 'numeric', month: 'long' });
const maiusc = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export const nome = (t: Pick<Terapia, 'nome'>) => maiusc(t.nome);
export const nomeS = (t: Pick<Terapia, 'ritmo'>, s: { ciclo: number; giorno: number }) => maiusc(nomeSeduta(t, s));

export const terapiaDi = (d: Dati, id: string) => d.terapie.find((t) => t.id === id);
/** La seduta di un impegno o di un passo dell'archivio, se è di una terapia. */
export function sedutaDi(d: Dati, x: { scadenza?: string; evento?: string; id?: string }): { t: Terapia; s: Seduta } | null {
  for (const t of d.terapie) { const s = t.lista.find((y) => (x.id && y.id === x.id) || (x.scadenza && y.scadenza_id === x.scadenza) || (x.evento && y.evento_id === x.evento)); if (s) return { t, s }; }
  return null;
}
/** Cicli finiti (tutte le loro sedute fatte o saltate) su quanti: «3 cicli su 6». */
export function aChePunto(t: Terapia): { fatti: number; parole: string; frazione: number | null } {
  const cicli = [...new Set(t.lista.map((s) => s.ciclo))], fatti = cicli.filter((c) => { const l = t.lista.filter((s) => s.ciclo === c); return l.some((s) => s.stato === 'fatta') && !l.some(aperta); }).length;
  const n = t.ritmo === 'feriali' ? ['seduta', 'sedute'] : ['ciclo', 'cicli'];
  return { fatti, parole: `${fatti} ${n[fatti === 1 ? 0 : 1]}${t.cicli ? ` su ${t.cicli}` : ' finora'}`, frazione: t.cicli ? Math.min(1, fatti / t.cicli) : null };
}
/** «dal 15 al 17 dicembre» */
export function tratto(dal: string, per: number): string {
  if (per <= 1) return `il ${giornoMese(dal)}`;
  const al = aggiungiGiorni(dal, per - 1);
  return `dal ${dal.slice(0, 7) === al.slice(0, 7) ? Number(dal.slice(8)) : giornoMese(dal)} al ${giornoMese(al)}`;
}

/** Il giorno del ciclo di un passo che non è una seduta (un sintomo, una visita): «giorno 5 del ciclo 3». */
export function delCiclo(d: Dati, e: { id: string; data: string; data_precisa?: string }): { t: Terapia; testo: string } | null {
  if (e.data_precisa === 'mese' || sedutaDi(d, { evento: e.id })) return null;
  for (const t of d.terapie) { const g = giornoDelCiclo(t, e.data); if (g) return { t, testo: `giorno ${g.giorno} del ciclo ${g.ciclo}` }; }
  return null;
}

/* ------------------------------------------------------------------ le cose legate a una seduta, dopo un rinvio */
/** Una cosa legata, com'era e com'è: la stessa forma prima di salvare (il rinvio) e dopo (le scelte rimaste da decidere). */
export type Legata = { k: string; cosa: Scelta['cosa']; rif: string; ico: string; tit: string; era: string; giornoEra: string | null; fissato: boolean; distanza: number; per: number; fatto: boolean };
export function legate(t: Terapia, s: Seduta, d: Dati): Legata[] {
  if (!s.scadenza_id) return [];
  const imp = d.agenda.find((x) => x.id === s.scadenza_id);
  const di = (cosa: Scelta['cosa'], rif: string) => s.scelte.find((x) => x.cosa === cosa && (x.farmaco_id ?? x.scadenza_id ?? '') === rif);
  return [
    ...d.agenda.filter((x) => servePer(x).includes(s.scadenza_id!) || s.scelte.some((y) => y.scadenza_id === x.id)).map((x) => legataImpegno(x, s, di('impegno', x.id))),
    ...t.medicine.flatMap((m) => { const f = d.farmaci.find((y) => y.id === m.farmaco_id), x = di('medicina', m.farmaco_id); return f ? [legataMedicina(f, m, s, x)] : []; }),
    ...(imp?.accompagna || di('accompagna', '') ? [{ k: 'accompagna:', cosa: 'accompagna' as const, rif: '', ico: '🚗', tit: `Chi accompagna: ${imp?.accompagna || t.accompagna}`, era: '', giornoEra: null, fissato: false, distanza: 0, per: 1, fatto: false }] : []),
  ];
}
function legataImpegno(x: Impegno, s: Seduta, sc?: Scelta): Legata {
  const era = x.data ?? x.entro ?? sc?.era ?? null, distanza = s.data && era ? giorniTra(s.data, era) : sc?.distanza ?? 0;
  return { k: `impegno:${x.id}`, cosa: 'impegno', rif: x.id, ico: x.tipo === 'esame' ? '🧪' : '📌', tit: x.tit, giornoEra: era, fissato: x.data || x.entro ? Boolean(x.data) : sc?.fissato ?? false, distanza, per: 1, fatto: x.fatto,
    era: x.fatto ? `già fatti${x.fatto_il ? ` il ${giornoMese(x.fatto_il)}` : ''}` : era ? `${x.data ? 'prenotati per' : 'entro'} il ${giornoMese(era)}` : 'senza un giorno' };
}
function legataMedicina(f: Farmaco, m: { dopo: number; per: number }, s: Seduta, sc?: Scelta): Legata {
  const era = sc ? sc.dal ?? sc.era : s.data ? aggiungiGiorni(s.data, m.dopo) : null;
  return { k: `medicina:${f.id}`, cosa: 'medicina', rif: f.id, ico: '💊', tit: f.nome, giornoEra: era, fissato: false, distanza: m.dopo, per: m.per, fatto: false, era: era ? tratto(era, m.per) : quandoDopo(m.dopo, m.per) };
}
export type Deciso = { esito: EsitoScelta; dal: string | null };
/** Com'è adesso, in una riga: «spostato al 19 dicembre», «da decidere». */
export function comeResta(l: Legata, x: Deciso, seduta: string | null): string {
  const g = (y: string) => (l.cosa === 'medicina' ? tratto(y, l.per) : `${l.fissato && x.esito !== 'distanza' ? 'il' : 'entro il'} ${giornoMese(y)}`);
  switch (x.esito) {
    case 'da_decidere': return 'Da decidere';
    case 'chiedere': return 'Da decidere: lo chiedo';
    case 'resta': return l.cosa === 'accompagna' ? 'Viene lo stesso' : l.giornoEra ? `Resta ${g(l.giornoEra)}` : 'Resta com’era';
    case 'distanza': return seduta ? `Si sposta: ${g(aggiungiGiorni(seduta, l.distanza))}` : 'Si sposta';
    case 'giorno': return x.dal ? `Si sposta: ${g(x.dal)}` : 'Un altro giorno';
    case 'non_serve': return l.cosa === 'accompagna' ? 'Non viene più' : 'Non serve più';
    case 'vale': return 'Valgono ancora';
    case 'rifare': return `Vanno rifatti${x.dal ? ` entro il ${giornoMese(x.dal)}` : ''}`;
  }
}
export const eDeciso = (x: Deciso) => x.esito !== 'da_decidere' && x.esito !== 'chiedere';

/** Tutto ciò che è rimasto da decidere, con la cosa a cui si riferisce. */
export const rimaste = (d: Dati) => d.terapie.flatMap((t) => daDecidere(t).flatMap(({ s, x }) => { const l = legate(t, s, d).find((y) => y.k === `${x.cosa}:${x.farmaco_id ?? x.scadenza_id ?? ''}`); return l ? [{ t, s, x, l }] : []; }));
/** La seduta dopo c'è ma non è ancora fra le cose da fare: si propone, non si mette da sola. */
export function daMettere(t: Terapia): Seduta | 'nuovo' | null {
  if (t.finita || t.lista.some((s) => s.stato === 'in_agenda')) return null;
  return [...t.lista].sort(inOrdine).find((s) => s.stato === 'prevista') ?? (t.cicli === null && t.lista.length ? 'nuovo' : null);
}
