/*
 * I legami fra visite ed esami (17/12/2026, canvas LG): chi ha chiesto un esame, chi l'ha guardato. Logica pura, prove in test/prima-dopo.test.ts.
 * Un esame può essere chiesto da due medici, di due percorsi, e guardato da tutti e due: è uno solo, con più fili.
 * Nel database non c'è niente di nuovo: «chiesto da» è «nasce da» dell'esame, «guardato da» è «nasce anche da» della visita,
 * o «va fatto prima di» se l'esame è ancora da fare.
 */
import type { Evento, Impegno } from '@quadro/shared';
import { staSotto } from './racconto';
import { servePer } from './rami';

export type Cosa = Evento | Impegno;
type D = { eventi: Evento[]; agenda: Impegno[] };
export type Filo = { da: string; a: string };
/** Un pezzo da salvare, e com'era prima (per tornare indietro). */
export type Pezzo = { cosa: 'eventi' | 'agenda'; id: string; corpo: Record<string, unknown>; prima: Record<string, unknown> };

/** Le tappe stanno sulla linea: visite, telefonate col medico, pronto soccorso, ricoveri, interventi. */
export const eTappa = (x: Cosa) => ['visita', 'sentito', 'pronto_soccorso', 'ricovero', 'intervento'].includes(x.genere) || (!x.genere && (x.tipo === 'visita' || x.tipo === 'sentire'));
export const eEsame = (x: Cosa) => x.tipo === 'esame' || x.tipo === 'imaging';

const origini = (x: Cosa) => [...new Set([...(x.origine_id ? [x.origine_id] : []), ...x.anche_da])];
const eventoDi = (d: D, id: string) => d.eventi.find((e) => e.id === id);
const impegnoDi = (d: D, id: string) => d.agenda.find((a) => a.id === id);
/** gli impegni che, una volta fatti, sono diventati questo evento: anche loro dicono per chi era l'esame */
const erano = (d: D, id: string) => d.agenda.filter((a) => a.evento_id === id);

/** Da dove viene una cosa: gli eventi da cui nasce, e gli esami che vanno fatti (o sono stati fatti) prima di lei. */
export function vieneDa(d: D, x: Cosa): string[] {
  const prima = d.agenda.filter((a) => servePer(a).includes(x.id)).flatMap((a) => (a.fatto ? (a.evento_id ? [a.evento_id] : []) : [a.id]));
  return [...new Set([...origini(x), ...prima])];
}
/** Le visite (fatte o in agenda) che guardano questo esame. */
export function guardatoDa(d: D, id: string): string[] {
  return [...d.eventi, ...d.agenda.filter((a) => !a.fatto)].filter((v) => eTappa(v) && v.id !== id && vieneDa(d, v).includes(id)).map((v) => v.id);
}

/** Ciò che sta prima di un passo (più d'uno, anche di altri percorsi), e ciò che sta dopo: come si vedono sulla linea. */
export function primaDi(d: D, x: Cosa): string[] {
  const su = staSotto(x, new Map(d.eventi.map((e) => [e.id, e])));
  return [...new Set([...(su ? [su] : []), ...vieneDa(d, x)])].filter((k) => k !== x.id && Boolean(eventoDi(d, k) ?? impegnoDi(d, k)));
}
export const dopoDi = (d: D, id: string): string[] => [...d.eventi, ...d.agenda.filter((a) => !a.fatto)].filter((y) => primaDi(d, y).includes(id)).map((y) => y.id);

/**
 * Un passo di un altro percorso compare anche in questo? Un esame chiesto, o anche solo guardato, da qui: sì. Una visita solo se l'ha chiesta anche
 * una visita di qui: se ha soltanto guardato un esame in comune resta nel suo percorso, se no due storie diverse si mescolano.
 */
export function ospite(x: Cosa, dentro: { has(id: string): boolean }, d: D): boolean {
  if (eEsame(x) && guardatoDa(d, x.id).some((v) => dentro.has(v) || dentro.has('s' + v))) return true;
  return x.anche_da.some((o) => dentro.has(o) && (!eTappa(x) || ((e) => Boolean(e && eTappa(e)))(eventoDi(d, o))));
}

/**
 * Cosa salvare per aggiungere e togliere dei fili. Ogni passo si scrive una volta sola.
 * `mosso` = il passo che si sposta o si stacca: il posto nuovo diventa il suo, e ciò che non porta con sé resta dov'era lui prima.
 */
export function pezzi(d: D, piu: Filo[], meno: Filo[], mosso?: string): Pezzo[] {
  const out = new Map<string, Pezzo>();
  const pezzo = (cosa: Pezzo['cosa'], x: Cosa): Pezzo => { const p = out.get(x.id) ?? { cosa, id: x.id, corpo: {}, prima: {} }; out.set(x.id, p); return p; };
  const scrivi = (cosa: Pezzo['cosa'], x: Cosa, k: string, v: unknown) => { const p = pezzo(cosa, x); if (!(k in p.prima)) p.prima[k] = (x as unknown as Record<string, unknown>)[k]; p.corpo[k] = v; };
  const per = new Map(d.eventi.map((e) => [e.id, e]));
  const radice = (id: string) => { let k = id; for (let i = 0; i < 99; i++) { const e = per.get(k), su = e && staSotto(e, per); if (!su) break; k = su; } return k; };
  const ora = <T,>(x: Cosa, k: string): T => (out.get(x.id)?.corpo[k] ?? (x as unknown as Record<string, unknown>)[k]) as T;
  const perche = (a: Impegno, f: (l: string[]) => string[]) => { const l = f([...(ora<string | null>(a, 'per_id') && out.get(a.id)?.corpo.per_id !== null ? [ora<string>(a, 'per_id')] : []), ...ora<string[]>(a, 'anche_per')]); scrivi('agenda', a, 'per_id', l[0] ?? null); scrivi('agenda', a, 'anche_per', l.slice(1)); };
  const leggi = (x: Cosa) => { const p = out.get(x.id); return { pr: (p && 'origine_id' in p.corpo ? p.corpo.origine_id : x.origine_id) as string | null, an: ora<string[]>(x, 'anche_da') }; };
  for (const { da, a } of meno) {
    const figlio = eventoDi(d, a) ?? impegnoDi(d, a); if (!figlio) continue;
    const cosa = eventoDi(d, a) ? 'eventi' as const : 'agenda' as const, { pr, an } = leggi(figlio);
    if ((figlio.percorso_id === da || a === mosso) && figlio.percorso_id) scrivi(cosa, figlio, 'percorso_id', null);
    if (a === mosso && 'percorso_suo' in figlio && figlio.percorso_suo) scrivi(cosa, figlio, 'percorso_suo', false);
    if (pr === da || an.includes(da)) {
      const resta = an.filter((x) => x !== da);
      /* nessuno resta solo, e nessuno cambia percorso senza volerlo: prima un'altra origine dello stesso percorso, poi ciò che c'era
         sopra quella tolta, e solo alla fine un'origine di un altro percorso. Ciò che il passo mosso non porta con sé resta dov'era lui */
      const sopra = eventoDi(d, da)?.origine_id ?? null, su = a !== mosso && (eTappa(figlio) || da === mosso) && sopra !== a ? sopra : null;
      const stesso = resta.find((x) => radice(x) === radice(da)) ?? null;
      const nuovo = pr !== da ? pr : (da === mosso ? su ?? stesso : stesso ?? su) ?? resta[0] ?? null;
      if (nuovo !== pr) scrivi(cosa, figlio, 'origine_id', nuovo);
      scrivi(cosa, figlio, 'anche_da', resta.filter((x) => x !== nuovo));
    }
    for (const i of [impegnoDi(d, da), ...erano(d, da)]) if (i && servePer(i).includes(a)) perche(i, (l) => l.filter((x) => x !== a));
  }
  for (const { da, a } of piu) {
    const figlio = eventoDi(d, a) ?? impegnoDi(d, a); if (!figlio) continue;
    const futuro = impegnoDi(d, da);
    if (futuro && !futuro.fatto) { if (!servePer(futuro).includes(a)) perche(futuro, (l) => [...l, a]); continue; }
    const cosa = eventoDi(d, a) ? 'eventi' as const : 'agenda' as const, { pr, an } = leggi(figlio);
    if (pr === da || an.includes(da)) continue;
    /* un esame senza origine la prende; una visita che apre un percorso suo lo tiene, e guarda l'esame «anche» */
    if (a === mosso && 'percorso_suo' in figlio && figlio.percorso_suo) scrivi(cosa, figlio, 'percorso_suo', false);
    if (!pr && (!eTappa(figlio) || a === mosso)) scrivi(cosa, figlio, 'origine_id', da); else scrivi(cosa, figlio, 'anche_da', [...an, da]);
  }
  return [...out.values()];
}
/** I dati come sarebbero dopo: per far vedere il disegno prima di salvare. */
export function applica<T extends D>(d: T, l: Pezzo[]): T {
  const m = new Map(l.map((p) => [p.id, p.corpo]));
  return { ...d, eventi: d.eventi.map((e) => (m.has(e.id) ? { ...e, ...m.get(e.id) } : e)), agenda: d.agenda.map((a) => (m.has(a.id) ? { ...a, ...m.get(a.id) } : a)) };
}

/**
 * Chi l'ha guardato, o lo guarderà? Per un esame fatto che in questo percorso non risulta visto da nessuno: al massimo tre visite, dalla più
 * probabile, ognuna con il suo perché. Prima chi ha già guardato gli altri esami chiesti insieme, poi la prima visita venuta dopo, poi la
 * prossima in agenda. Sono proposte: sceglie chi scrive, e niente si salva da solo.
 */
export type Proposta = { v: Cosa; perche: 'insieme' | 'dopo' | 'agenda' };
export function chiGuarda(d: D, e: Evento, passi: Cosa[]): Proposta[] {
  const qui = new Set(passi.map((x) => x.id));
  if (!eEsame(e) || guardatoDa(d, e.id).some((x) => qui.has(x))) return [];
  const quando = (x: Cosa) => x.data ?? ('entro' in x ? x.entro : null) ?? '9999', inAgenda = (x: Cosa) => d.agenda.some((a) => a.id === x.id);
  const dopo = passi.filter((x) => eTappa(x) && quando(x) >= e.data && !origini(e).includes(x.id)).sort((a, b) => Number(inAgenda(a)) - Number(inAgenda(b)) || quando(a).localeCompare(quando(b)));
  const insieme = d.eventi.filter((x) => x.id !== e.id && eEsame(x) && qui.has(x.id) && origini(x).some((o) => origini(e).includes(o)));
  const voti = (v: Cosa) => insieme.filter((x) => guardatoDa(d, x.id).includes(v.id)).length;
  const meglio = dopo.reduce<Cosa | null>((m, v) => (voti(v) > (m ? voti(m) : 0) ? v : m), null), prima = dopo.find((v) => !inAgenda(v)), agenda = dopo.find(inAgenda);
  const out: Proposta[] = [];
  for (const [v, perche] of [[meglio, 'insieme'], [prima, 'dopo'], [agenda, 'agenda']] as const) if (v && !out.some((x) => x.v.id === v.id)) out.push({ v, perche });
  return out;
}
