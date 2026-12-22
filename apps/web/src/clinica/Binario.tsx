/*
 * La pagina di un percorso come binario: i passi in ordine di tempo, dall'alto in basso, ognuno su
 * una riga intera (il nome non si taglia mai); a sinistra la linea della strada principale e i rami,
 * ciascuno che esce dal pallino del passo che l'ha chiesto. Niente riquadri e niente scorrimento di
 * lato: i rami usano corsie strette che si liberano quando il ramo finisce.
 *
 * Le righe hanno altezza libera (un nome lungo va a capo), quindi il disegno è fatto riga per riga:
 * ogni riga disegna i pezzi di linea che la attraversano, l'uscita dei rami che nascono lì
 * (un gomito dal pallino alla corsia) e l'arrivo dei rami che finiscono lì.
 *
 * Toccando un passo sale un foglio basso (senza velo: il binario resta visibile e toccabile) con
 * «come ci si è arrivati» e «cosa portare al medico». La catena resta accesa sul binario, il resto
 * si spegne; un passo da portare resta acceso anche se sta su un ramo. Il pannello del passo si apre
 * dal foglio («Apri il passo»).
 */
import { NEI_TOLTI, testoElimina } from './elimina';
import { chiedi } from './Conferma';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { antenati, daPortare } from './catena';
import { inBreve } from './cartellina';
import { DomandeMedico } from './QuadroClinico';
import { TIPI_EVENTO, corto, daFissare, gg, oggiIso, cortoEv, delEv, ilEv, eReferto } from './comuni';
import type { Farmaco, Seduta, Terapia } from '@quadro/shared';
import { aChePunto, delCiclo, giornoMese, nome as nomeTerapia, nomeS, sedutaDi } from './terapie';
import { comeSiPrende, faseIl, icoCura } from './scorte';
import type { Comuni } from './Quadro';
import { esitoAtteso } from './Esito';
import { albero, iconaNodo, passi, type Nodo, type Percorso } from './Percorsi';
import { azioni } from './dati';
import { FoglioNasceDa } from './Origini';
import { FoglioBasso, useTrascinaGiu } from './Telefono';
import { useTieniPremuto } from './premuto';

type Riga = {
  k: string;
  n: Nodo | null;          // null: la riga «oggi»
  padre: Riga | null;
  quando: string;          // per ordinare
  futuro: boolean;
  corsia: number;          // 0 = strada principale
  fino: Riga[];            // le visite che l'hanno guardato: il ramo rientra nella linea lì
  /** 0060: «Solo i cicli»: cosa c'è fra questo ciclo e il prossimo, chiuso in una riga */
  mezzo?: { k: string; testo: string };
  /** sta fra due cicli: niente linea dalla visita, e non si ripete da dove nasce */
  sciolto?: boolean;
  sed?: { t: Terapia; s: Seduta } | null;
};
/** Chi sta sulla linea, chi l'ha chiesto, chi l'ha guardato: gli stessi legami del disegno in orizzontale (`dividi` di rami.ts). */
export type Legame = { id: string; linea: boolean; da: string[]; a: string[] };

const PASSO = 30;          // distanza fra le corsie
const X0 = 18;             // centro della corsia principale
const DOT_Y = 18;          // centro del pallino dall'alto della riga

const colTipo = (t: string) => TIPI_EVENTO[t as keyof typeof TIPI_EVENTO]?.colore ?? 'var(--nota)';

/** Quando sta un passo, per metterlo in fila: gli eventi alla loro data, gli impegni al giorno fissato o alla scadenza. */
function quando(n: Nodo, padre: Riga | null): { q: string; futuro: boolean } {
  if (n.tipo === 'evento') return { q: n.ev.data, futuro: n.ev.data > oggiIso() };
  if (n.tipo === 'impegno') return { q: n.s.data ?? n.s.entro ?? '9999-12-31', futuro: true };
  if (n.tipo === 'prevista') return { q: n.s.data ?? `9999-${String(n.s.ciclo).padStart(3, '0')}`, futuro: true };
  if (n.tipo === 'terapia') return { q: padre?.quando ?? '0000', futuro: false };
  return { q: padre?.quando ?? '0000', futuro: false };
}

/** Le righe in ordine e la corsia di ciascuna. Esportata per le prove. */
export type Cicli = { di: (n: Nodo) => Riga['sed']; soloCicli: boolean; aperti: ReadonlySet<string> };
export function righeBinario(radice: Nodo, legami: Legame[] = [], cicli?: Cicli): { righe: Riga[]; corsie: number } {
  const tutte: Riga[] = [];
  const giro = (n: Nodo, padre: Riga | null) => {
    const { q, futuro } = quando(n, padre);
    const r: Riga = { k: n.k, n, padre, quando: q, futuro, corsia: -1, fino: [] };
    tutte.push(r);
    // le cure nate da un passo sono rami anche loro; condizioni e altre etichette no
    for (const f of n.figli) if (f.tipo === 'evento' || f.tipo === 'impegno' || f.tipo === 'terapia' || f.tipo === 'prevista') giro(f, r);
  };
  giro(radice, null);
  /* un passo scende da chi l'ha chiesto, non dall'ultimo passo a cui è legato; un esame chiesto altrove e guardato qui non ha un inizio qui */
  const perId = new Map(tutte.flatMap((r) => (r.n?.tipo === 'evento' ? [[r.n.ev.id, r] as const] : r.n?.tipo === 'impegno' ? [[r.n.s.id, r] as const] : [])));
  const sali = (x: Riga | null, r: Riga): boolean => { for (let y = x, i = 0; y && i < 999; y = y.padre, i++) if (y === r) return true; return false; };
  for (const l of legami) { const r = perId.get(l.id); if (!r || l.linea) continue;
    const su = l.da.map((x) => perId.get(x)).find((x) => x && !sali(x, r)); if (su) r.padre = su; else if (l.a.length) r.padre = null;
    r.fino = l.a.map((x) => perId.get(x)).filter((x): x is Riga => Boolean(x) && x !== r); }
  // in ordine di tempo; a pari giorno il genitore prima del figlio (l'ordine della visita lo garantisce)
  const pos = new Map(tutte.map((r, i) => [r, i]));
  const ordinate = [...tutte].sort((a, b) => (a.quando < b.quando ? -1 : a.quando > b.quando ? 1 : pos.get(a)! - pos.get(b)!));
  // un figlio non sta mai sopra il genitore (date sbagliate): lo si sposta subito sotto. Fra due visite sulla linea vale la data: una
  // visita scritta dopo può essere venuta prima di quella che apre il percorso (17/12/2026), come nel disegno in orizzontale
  const inLinea = new Set(legami.filter((l) => l.linea).map((l) => perId.get(l.id)));
  for (let i = 0; i < ordinate.length; i++) {
    const r = ordinate[i]!, pi = r.padre ? ordinate.indexOf(r.padre) : -1;
    if (pi > i && !(inLinea.has(r) && inLinea.has(r.padre!))) { ordinate.splice(i, 1); ordinate.splice(pi, 0, r); i = -1; }
  }
  /* 0060: i cicli di una terapia stanno in fila sulla loro corsia: ognuno scende dal ciclo prima, non tutti dalla visita */
  if (cicli) {
    const prima = new Map<string, Riga>();
    for (const r of ordinate) { r.sed = r.n ? cicli.di(r.n) : null; if (!r.sed) continue; const p = prima.get(r.sed.t.id); if (p) r.padre = p; prima.set(r.sed.t.id, r); }
    /* ciò che sta fra un ciclo e l'altro è lì perché è successo in quei giorni: un pallino alla sua data, senza una linea che scende
       dalla visita (ne terrebbe una per esame) e senza una che parte dal ciclo (direbbe che un sintomo dipende dalla terapia) */
    const inizio = new Map<string, number>();
    ordinate.forEach((r, i) => { if (r.sed && !inizio.has(r.sed.t.origine_id ?? '')) inizio.set(r.sed.t.origine_id ?? '', i); });
    ordinate.forEach((r, i) => { const o = r.padre?.n?.tipo === 'evento' ? r.padre.n.ev.id : null;
      if (!r.sed && o && inizio.has(o) && i > inizio.get(o)! && !inLinea.has(r) && !tutte.some((x) => x.padre === r)) { r.padre = null; r.sciolto = true; } });
    if (cicli.soloCicli) {
      const NOMI: Record<string, [string, string]> = { visita: ['visita', 'visite'], esame: ['esame', 'esami'], imaging: ['esame', 'esami'], nota: ['sintomo', 'sintomi'], terapia: ['cura', 'cure'] };
      const fatte = ordinate.filter((r) => r.sed?.s.stato === 'fatta');
      fatte.slice(0, -1).forEach((a, i) => {
        const dentro = ordinate.slice(ordinate.indexOf(a) + 1, ordinate.indexOf(fatte[i + 1]!)).filter((r) => !r.sed);
        if (!dentro.length) return;
        const conta = new Map<string, number>();
        for (const r of dentro) { const t = r.n?.tipo === 'evento' ? r.n.ev.tipo : r.n?.tipo === 'impegno' ? r.n.s.tipo : 'terapia', k = NOMI[t] ? NOMI[t]![0] : 'cosa'; conta.set(k, (conta.get(k) ?? 0) + 1); }
        a.mezzo = { k: a.k, testo: [...conta].map(([k, n]) => `${n} ${n === 1 ? k : Object.values(NOMI).find((x) => x[0] === k)?.[1] ?? 'cose'}`).join(', ') };
        if (cicli.aperti.has(a.k)) return;
        const via = new Set(dentro);
        for (const r of ordinate) { while (r.padre && via.has(r.padre)) r.padre = r.padre.padre; r.fino = r.fino.filter((x) => !via.has(x)); }
        for (const r of dentro) ordinate.splice(ordinate.indexOf(r), 1);
      });
    }
  }
  // la strada principale: dalla radice al prossimo passo da fare (o all'ultimo passo, se non c'è niente da fare)
  const meta = ordinate.find((r) => r.n?.tipo === 'impegno') ?? ordinate.at(-1)!;
  const principale = new Set<Riga>();
  /* sulla linea solo le visite, come nel disegno in orizzontale; senza legami vale la strada verso il prossimo passo */
  if (legami.some((l) => l.linea)) { for (const l of legami) { const r = perId.get(l.id); if (r && l.linea) principale.add(r); } }
  else for (let x: Riga | null = meta; x; x = x.padre) principale.add(x);
  // la riga «oggi», prima del primo passo futuro
  const primoFuturo = ordinate.findIndex((r) => r.futuro);
  const righe: Riga[] = primoFuturo >= 0 && primoFuturo > 0
    ? [...ordinate.slice(0, primoFuturo), { k: 'oggi', n: null, padre: null, quando: oggiIso(), futuro: false, corsia: -1, fino: [] }, ...ordinate.slice(primoFuturo)]
    : ordinate;
  // corsie: la principale è la 0; ogni ramo occupa la sua corsia dal genitore fino a sé
  const occupate: { corsia: number; da: number; a: number }[] = [];
  let corsie = 1;
  righe.forEach((r, i) => {
    if (!r.n) return;
    if (principale.has(r)) { r.corsia = 0; return; }
    const da = r.padre ? righe.indexOf(r.padre) : i, a = Math.max(i, ...r.fino.map((x) => righe.indexOf(x)));
    // la stessa corsia del genitore, se è libera fino a qui (un ramo che continua dritto)
    const libera = (c: number) => c > 0 && !occupate.some((o) => o.corsia === c && o.a > da && o.da < a);
    let c = r.padre && r.padre.corsia > 0 && libera(r.padre.corsia) ? r.padre.corsia : 1;
    while (!libera(c)) c++;
    r.corsia = c;
    occupate.push({ corsia: c, da, a });
    corsie = Math.max(corsie, c + 1);
  });
  return { righe, corsie };
}

/** I passi della dose come scalini: passati, quello di oggi, futuri tratteggiati, poi «basta» (mockup Dose5). */
export function Scalini({ f }: { f: Farmaco }) {
  const oggi = oggiIso();
  const ora = faseIl(f, oggi);
  /* dal vecchio formato la dose iniziale può mancare e stare tutta nei cambi: allora non è un passo */
  const passi = [...(f.dose.trim() || !f.fasi.length ? [{ id: 'inizio', dal: f.dal, dose: f.dose, sospesa: false }] : []), ...[...f.fasi].sort((a, b) => (a.dal < b.dal ? -1 : 1))];
  if (passi.length < 2 && !f.fine) return null;
  const breve = (d: string) => { const m = /^([¼½¾]|\d+(?:[.,]\d+)?(?: ?[¼½¾])?)\s/.exec(d.trim()); return m ? m[1]! : d.trim() || '—'; };
  return <span className="bin-scalini" aria-label={`Dose: ${scalaDose(f)}`}>
    {passi.map((x, i) => { const st = x.dal > oggi ? 'poi' : (ora ? x.id === ora.id : x.id === 'inizio') ? 'ora' : 'prima';
      return <span key={x.id} className={`sc-${st}`} title={`${x.dal ? corto(x.dal) : ''} · ${x.dose}`}>{i > 0 && <i aria-hidden="true">→</i>}<em>{x.sospesa ? 'pausa' : breve(x.dose)}</em></span>; })}
    {f.fine && <span className={f.fine > oggi ? 'sc-poi sc-fine' : 'sc-prima sc-fine'}><i aria-hidden="true">→</i><em>basta</em></span>}
  </span>;
}
/** «1 compressa → ½ → ¼ → basta»: i passi della dose di una medicina, in ordine (13/12/2026). */
function scalaDose(f: Farmaco) {
  const passi = [...(f.dose.trim() || !f.fasi.length ? [f.dose] : []), ...[...f.fasi].sort((a, b) => (a.dal < b.dal ? -1 : 1)).map((x) => (x.sospesa ? 'pausa' : x.dose))].filter(Boolean);
  const senzaDoppi = passi.filter((x, i) => i === 0 || x !== passi[i - 1]);
  return [...senzaDoppi, ...(f.fine ? [`basta dal ${corto(f.fine)}`] : [])].join(' → ') || '—';
}
function titolo(n: Nodo): string {
  if (n.tipo === 'prevista') return `${nomeTerapia(n.t)}, ${nomeS(n.t, n.s).toLowerCase()}`;
  if (n.tipo === 'evento') return n.ev.tit;
  if (n.tipo === 'impegno') return n.s.tit;
  if (n.tipo === 'terapia' && (n.cure?.length ?? 0) > 1) return `${n.cure!.length} cure decise in questa visita`;
  if (n.tipo === 'terapia') return `${n.come === 'avvio' ? 'Inizia' : 'Cambia'} ${n.f.nome}${n.testo ? ` · ${n.testo}` : ''}`;
  return '';
}

const nomi = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l.at(-1)!}`);
/** Da dove nasce, con il nome di tutti i passi: «dalla visita del…» non diceva quale, e ne diceva uno solo (17/12/2026). */
function daDove(r: Riga, c: Comuni): string | undefined {
  const n = r.n!, pn = r.padre?.n, ids = originiDi(n);
  const l = ids.map((id) => c.d.eventi.find((x) => x.id === id)).filter((x): x is NonNullable<typeof x> => Boolean(x));
  if (l.length === 1) return `da «${l[0]!.tit}» ${delEv(l[0]!)}`;
  if (l.length) return `da ${nomi(l.map((x) => `«${x.tit}»`))}`;
  return pn?.tipo === 'evento' ? `da «${pn.ev.tit}» ${delEv(pn.ev)}` : pn?.tipo === 'impegno' ? `da «${pn.s.tit}»` : undefined;
}
const originiDi = (n: Nodo): string[] => (n.tipo === 'evento' ? [n.ev.origine_id, ...n.ev.anche_da] : n.tipo === 'impegno' ? [n.s.origine_id, ...n.s.anche_da] : n.tipo === 'terapia' ? [n.f.origine_id] : [])
  .filter((x, i, a): x is string => Boolean(x) && a.indexOf(x) === i);

/** Il nodo di un passo nell'albero. */
function cercaNodo(n: Nodo, id: string): Nodo | null { if (n.tipo === 'evento' && n.ev.id === id) return n; for (const f of n.figli) { const x = cercaNodo(f, id); if (x) return x; } return null; }

/** La riga sotto il nome: tipo, giorno, stato, e da dove viene. */
function sotto(r: Riga, c: Comuni): { testo: string; da?: string; stato?: string } {
  const n = r.n!;
  /* un ciclo: solo quando; che viene dalla visita e dal ciclo prima lo dice la linea */
  if (r.sed && r.sed.s.stato !== 'saltata') { const { s, t } = r.sed;
    if (s.stato === 'fatta') return { testo: `${s.data ? giornoMese(s.data) : ''} · fatto` };
    if (s.stato === 'prevista') return { testo: s.data ? `previsto il ${giornoMese(s.data)}` : 'previsto, giorno da confermare' };
    return { testo: `${s.data ? giornoMese(s.data) : 'giorno da sapere'}${n.tipo === 'impegno' && n.s.ora ? `, ore ${n.s.ora}` : ''} · la prossima`, stato: s.data && gg(s.data) < 0 ? 'com’è andata?' : undefined, ...(t.sedute === 'tutte' ? { testo: `${s.data ? giornoMese(s.data) : 'giorno da sapere'} · in agenda` } : {}) }; }
  const da = r.sciolto ? undefined : daDove(r, c);
  if (n.tipo === 'evento') {
    const t = TIPI_EVENTO[n.ev.tipo]?.eti.toLowerCase() ?? '';
    const att = esitoAtteso(n.ev, c.d);
    const g = delCiclo(c.d, n.ev);
    return { testo: `${t} · ${cortoEv(n.ev)}${g ? ` · ${g.testo}` : ''}`, da, stato: n.ev.data > oggiIso() ? 'data nel futuro' : att ? 'esito da ricevere' : undefined };
  }
  if (n.tipo === 'impegno') {
    const s = n.s, t = TIPI_EVENTO[s.tipo]?.eti.toLowerCase() ?? '';
    const q = s.data ? `${gg(s.data) < 0 ? 'era il' : 'il'} ${cortoEv(s)}` : s.entro ? `entro il ${corto(s.entro)}` : daFissare(s);
    return { testo: `${t} · ${q}`, da, stato: s.data && gg(s.data) < 0 ? 'in ritardo' : undefined };
  }
  if (n.tipo === 'terapia') return { testo: 'cura', da };
  return { testo: '' };
}

const ePasso = (r: Riga) => r.n?.tipo === 'evento' || r.n?.tipo === 'impegno';
/** Una visita (fatta o da fare) o una telefonata al medico: è lì che si portano gli esiti. */
const eVisita = (r: Riga) => (r.n?.tipo === 'evento' && r.n.ev.tipo === 'visita') || (r.n?.tipo === 'impegno' && (r.n.s.tipo === 'visita' || r.n.s.tipo === 'sentire'));
const colNodo = (n: Nodo) => (n.tipo === 'terapia' || n.tipo === 'prevista' ? 'var(--terapia)' : colTipo(n.tipo === 'evento' ? n.ev.tipo : n.tipo === 'impegno' ? n.s.tipo : ''));

/** L'esito di un passo chiesto, così com'è registrato: mai un giudizio (regola 5). */
function esitoDi(n: Nodo, c: Comuni): { testo?: string; nota: string; aperto?: boolean } {
  if (n.tipo === 'impegno') return { nota: n.s.data ? `ancora da fare · ${ilEv(n.s)}` : n.s.entro ? `ancora da fare · entro il ${corto(n.s.entro)}` : daFissare(n.s) === 'da fare' ? 'ancora da fare' : 'ancora da fare · da prenotare', aperto: true };
  if (n.tipo !== 'evento') return { nota: '' };
  const e = n.ev, d = c.d;
  if (e.data > oggiIso()) return { nota: 'data nel futuro', aperto: true };
  const docs = [...e.allegati, ...d.documenti.filter((x) => x.evento_id === e.id && !e.allegati.some((a) => a.id === x.id))].filter((x) => e.tipo === 'visita' || eReferto(x));
  const valori = d.misure.filter((m) => m.evento_id === e.id).length;
  const parti = [
    docs.length ? (docs.length === 1 ? `documento: ${docs[0]!.etichetta || docs[0]!.nome_file}` : `${docs.length} documenti`) : null,
    valori ? `${valori} ${valori === 1 ? 'valore registrato' : 'valori registrati'}` : null,
  ].filter(Boolean);
  if (esitoAtteso(e, d)) return { nota: 'esito da ricevere', aperto: true };
  return { testo: e.testo.trim() || undefined, nota: parti.join(' · ') || (e.testo.trim() ? '' : 'nessun esito registrato') };
}

/** Il foglio del passo: basso e senza velo, così la catena accesa sul binario si vede ancora. */
function FoglioPasso({ r, catena, diretti, visite, chiesti, c, zona, scegli, apri, chiudi, azioni: az }: {
  r: Riga; catena: Riga[]; /** da chi nasce proprio lui */ diretti: Riga[]; visite: Riga[]; chiesti: Riga[]; c: Comuni; /** l'area del percorso */ zona: string | undefined;
  scegli: (k: string) => void; apri: (n: Nodo) => void; chiudi: () => void;
  azioni: { menu: () => void; sposta: () => void } | null;
}) {
  useEffect(() => {
    const tasto = (e: KeyboardEvent) => { if (e.key === 'Escape') chiudi(); };
    window.addEventListener('keydown', tasto);
    window.addEventListener('foglio-indietro', chiudi);
    return () => { window.removeEventListener('keydown', tasto); window.removeEventListener('foglio-indietro', chiudi); };
  }, [chiudi]);
  const n = r.n!;
  const s = sotto(r, c);
  const dove = n.tipo === 'evento' ? n.ev.dove : n.tipo === 'impegno' ? n.s.dove : '';
  /* «Scritto da te»: i documenti da portare segnati sull'impegno (anche su quello che la visita ha chiuso) */
  const imp = n.tipo === 'impegno' ? n.s : n.tipo === 'evento' ? c.d.agenda.find((x) => x.evento_id === n.ev.id) : undefined;
  const tuoi = imp ? [inBreve(imp, c.d)].filter(Boolean) : [];
  const daFare = n.tipo === 'impegno' || r.futuro;
  const prima = nomi(visite.map((x) => `«${titolo(x.n!)}»${x.n!.tipo === 'evento' ? ` ${delEv(x.n!.ev)}` : ''}`));
  const portare = eVisita(r) && (visite.length > 0 || tuoi.length > 0);
  /* i gesti del pannello sotto (di lato, giù) non partono da qui */
  const ferma = (e: { stopPropagation: () => void }) => e.stopPropagation();
  const api = percorsoApi(n);
  const trascina = useTrascinaGiu(chiudi, '.tf-maniglia, .bin-f-testa');
  const fai = (p: Promise<unknown>) => { chiudi(); void c.esegui(p); };
  const nomeApri = n.tipo === 'terapia' ? 'Apri la cura' : (n.tipo === 'evento' ? n.ev.tipo : n.tipo === 'impegno' ? n.s.tipo : '') === 'visita' ? 'Apri la visita' : 'Apri il passo';
  return createPortal(
    <div className="tf-foglio bin-foglio" ref={trascina.ref} {...trascina.tocco} style={{ ['--col' as string]: colNodo(n) } as CSSProperties} role="dialog" aria-label={titolo(n)} onTouchStart={ferma} onTouchMove={ferma} onTouchEnd={ferma}>
      <div className="tf-maniglia" aria-hidden="true" />
      {/* chi è: colore e icona del tipo, poi giorno, posto e stato in etichette */}
      <div className="bin-f-testa">
        <span className="bin-f-pal" aria-hidden="true">{n.tipo === 'terapia' ? (n.cure?.length ?? 1) > 1 ? '💊' : icoCura((n.cure ?? [n])[0]!.f) : iconaNodo(n, c, zona)}</span>
        <span className="bin-f-tt"><small>{s.testo.split(' · ')[0]}</small><h2>{titolo(n)}</h2></span>
        <button type="button" className="icon bin-f-x" onClick={chiudi} aria-label="chiudi">✕</button>
      </div>
      <div className="bin-f-chip">
        {s.testo.split(' · ').slice(1).map((x) => <span key={x}>📅 {x}</span>)}
        {dove && <span>📍 {dove}</span>}
        <span className={s.stato ? 'att' : daFare ? 'fare' : 'ok'}>{s.stato ?? (daFare ? 'da fare' : n.tipo === 'terapia' ? 'cura' : '✓ fatto')}</span>
      </div>

      {n.tipo === 'terapia' && <section className="bin-f-sez">
        <span className="tf-lab">{(n.cure?.length ?? 1) > 1 ? 'Le cure decise' : 'La cura'}</span>
        {(n.cure ?? [n]).map((x) => (
          <button type="button" key={x.f.id} className="bin-port" onClick={() => { chiudi(); c.vai('farmaco', x.f.id); }}>
            <span className="bin-port-t"><b>{x.come === 'avvio' ? '' : 'Cambia '}{x.f.nome}</b>
              <span className="bin-scala"><Scalini f={x.f} /></span>
              <small>{comeSiPrende(x.f, c.d.farmaci)}</small></span>
            <span className="tf-vai" aria-hidden="true">›</span></button>))}
      </section>}

      <section className="bin-f-sez">
        <span className="tf-lab">Da dove nasce</span>
        {catena.length === 1 ? <p className="bin-f-nota">Il percorso parte da qui: non nasce da un altro passo.</p> : (
          <ol className="bin-cat">
            {catena.map((x, i) => { const ult = i === catena.length - 1; return (
              <li key={x.k} className={ult ? 'qui' : undefined} style={{ ['--col' as string]: colNodo(x.n!) } as CSSProperties}>
                <button type="button" onClick={() => scegli(x.k)} aria-current={ult ? 'step' : undefined}>
                  <i aria-hidden="true" />
                  <span><b>{titolo(x.n!)}</b><small>{sotto(x, c).testo}{ult ? ' · questo passo' : diretti.length < 2 ? '' : diretti.includes(x) ? ' · porta qui' : ' · prima ancora'}</small></span>
                </button>
              </li>); })}
          </ol>)}
      </section>

      {portare && (
        <section className="bin-f-sez">
          <span className="tf-lab">{daFare ? 'Cosa portare al medico' : 'Cosa c\'era da portare'}</span>
          {prima && chiesti.length > 0 && <p className="bin-f-nota">Gli esiti dei passi chiesti da {prima}</p>}
          {chiesti.map((x) => { const e = esitoDi(x.n!, c); return (
            <button type="button" key={x.k} className="bin-port" onClick={() => apri(x.n!)}>
              <span className="bin-port-t"><b>{titolo(x.n!)}</b>
                {e.testo && <span className="bin-port-esito">«{e.testo}»</span>}
                {e.nota && <small className={e.aperto ? 'bin-stato' : undefined}>{e.nota}</small>}</span>
              <span className="tf-vai" aria-hidden="true">›</span>
            </button>); })}
          {prima && !chiesti.length && <p className="bin-f-nota">Da {prima} non è nato nessun altro passo.</p>}
          {tuoi.length > 0 && <p className="bin-f-tuoi"><small>Scritto da te</small>{tuoi.join(' · ')}</p>}
          {daFare && <DomandeMedico c={c} chiudi={chiudi} />}
          {daFare && <button type="button" className="bin-port" onClick={() => { chiudi(); c.vai('riepilogo'); }}>
            <span className="bin-port-t"><b>Riepilogo per il medico</b><small>diagnosi, cure e ultimi 30 giorni, da leggere o mostrare</small></span>
            <span className="tf-vai" aria-hidden="true">›</span></button>}
        </section>
      )}

      {/* un pulsante grande per aprirlo, poi le azioni a icona */}
      <div className="bin-f-az"><button type="button" className="bin-f-apri" onClick={() => apri(n)}>{nomeApri}</button></div>
      {az && (
        <div className="bin-rapide" role="group" aria-label="Azioni">
          <button type="button" style={{ ['--a' as string]: 'var(--imaging)' } as CSSProperties} onClick={az.sposta}><i aria-hidden="true">{n.tipo === 'terapia' ? '↪' : '🔗'}</i>{n.tipo === 'terapia' ? 'Cambia da dove nasce' : 'Collega, sposta o stacca'}</button>
          <button type="button" style={{ ['--a' as string]: 'var(--visita)' } as CSSProperties} onClick={() => (n.tipo === 'terapia' ? (chiudi(), modificaNodo(n, c)) : (chiudi(), n.tipo === 'impegno' ? c.modifica('agenda:quando', n.s.id) : n.tipo === 'evento' && c.modifica('eventi:quando', n.ev.id)))}><i aria-hidden="true">✎</i>{n.tipo === 'terapia' ? 'Modifica' : 'Quando e dove'}</button>
          {n.tipo === 'impegno' && !n.s.fatto ? <button type="button" style={{ ['--a' as string]: 'var(--esame)' } as CSSProperties} onClick={() => { chiudi(); c.nuovo(`andata:${n.s.id}`); }}><i aria-hidden="true">✓</i>Com’è andata?</button>
            : n.tipo === 'evento' ? <button type="button" style={{ ['--a' as string]: 'var(--terapia)' } as CSSProperties} onClick={() => { void chiedi('Torna da fare?', `«${n.ev.tit || 'Questo passo'}» torna da fare in agenda: la registrazione si toglie dall'archivio.`, { si: 'Sì, torna da fare' }).then((ok) => { if (ok) fai(azioni.daFare(n.ev.id)); }); }}><i aria-hidden="true">↺</i>Segna da fare</button>
            : <button type="button" style={{ ['--a' as string]: 'var(--nota)' } as CSSProperties} onClick={az.menu}><i aria-hidden="true">⋯</i>Altro</button>}
          {api ? <button type="button" style={{ ['--a' as string]: 'var(--male, #DE8168)' } as CSSProperties} onClick={() => { void chiedi(`Eliminare «${titolo(n)}»?`, n.tipo === 'evento' ? testoElimina(n.ev, c.d) : `Usalo solo per una cosa inserita per errore. ${NEI_TOLTI}`, { si: 'Elimina', rosso: true }).then((ok) => { if (ok) fai(azioni.elimina(api[0]!, api[1]!)); }); }}><i aria-hidden="true">🗑</i>Elimina</button>
            : <button type="button" style={{ ['--a' as string]: 'var(--nota)' } as CSSProperties} onClick={az.menu}><i aria-hidden="true">⋯</i>Altro</button>}
        </div>)}
    </div>,
    document.body,
  );
}

export function Binario({ p, c, legami }: { p: Percorso; c: Comuni; legami?: Legame[] }) {
  const [scelto, setScelto] = useState<string | null>(null);
  /* 21/12/2026 (mockup CP9–CP10): con più di 2 cure decise nella stessa visita se ne vedono 2, le altre si aprono */
  const [curePiene, setCurePiene] = useState<Set<string>>(new Set());
  /* tenendo premuto un passo: il menu delle azioni; «Sposta»: da quale passo nasce */
  const [menu, setMenu] = useState<string | null>(null);
  const [sposta, setSposta] = useState<string | null>(null);
  /* 0060 (mockup TC6–TC7): «Tutto» o «Solo i cicli», con ciò che sta in mezzo da aprire sul posto */
  const [soloCicli, setSoloCicli] = useState(false), [mezzi, setMezzi] = useState<Set<string>>(new Set());
  const lista = useRef<HTMLOListElement>(null);
  /* un altro percorso: il foglio si chiude */
  useEffect(() => { setScelto(null); }, [p.radice.id]);
  /* il passo scelto resta in vista sopra il foglio */
  useEffect(() => {
    if (!scelto) return;
    const fermo = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    lista.current?.querySelector('.bin-r.bin-qui')?.scrollIntoView({ block: 'nearest', behavior: fermo ? 'auto' : 'smooth' });
  }, [scelto]);
  const radice = albero(c.d, p.radice);
  if (!passi(radice).length && !radice.figli.some((f) => f.tipo === 'terapia') && !c.d.terapie.some((t) => t.origine_id === p.radice.id)) return null;
  /* 0060: le terapie che passano di qui, con le sedute solo previste attaccate alla visita (o alla prima seduta) da cui nascono */
  const qui = c.d.terapie.filter((t) => { const da = t.origine_id ?? t.lista.find((s) => s.evento_id)?.evento_id, n = da ? cercaNodo(radice, da) : null;
    if (n && !t.finita) for (const s of t.lista) if (s.stato === 'prevista') n.figli.push({ k: 'p' + s.id, tipo: 'prevista', t, s, figli: [] });
    return Boolean(n); });
  const diSeduta = (n: Nodo) => (n.tipo === 'prevista' ? { t: n.t, s: n.s } : n.tipo === 'evento' ? sedutaDi(c.d, { evento: n.ev.id }) : n.tipo === 'impegno' ? sedutaDi(c.d, { scadenza: n.s.id }) : null);
  const { righe, corsie } = righeBinario(radice, legami, qui.length ? { di: diSeduta, soloCicli, aperti: mezzi } : undefined);
  const passo = Math.min(PASSO, Math.floor(96 / Math.max(1, corsie - 1)));
  const xDi = (corsia: number) => X0 + corsia * passo;
  const larga = xDi(corsie - 1) + 18;
  const ultimaPrincipale = righe.map((r) => r.corsia === 0 && r.n !== null).lastIndexOf(true);
  const prossimo = righe.find((r) => r.n?.tipo === 'impegno');
  /* il passo scelto, la sua catena e cosa portare */
  const sel = scelto ? righe.find((r) => r.k === scelto && r.n !== null) ?? null : null;
  const menuR = menu ? righe.find((r) => r.k === menu) ?? null : null;
  const spostaR = sposta ? righe.find((r) => r.k === sposta) ?? null : null;
  const perId = new Map(righe.flatMap((r) => (r.n?.tipo === 'evento' ? [[r.n.ev.id, r] as const] : r.n?.tipo === 'impegno' ? [[r.n.s.id, r] as const] : [])));
  const su = (r: Riga): Riga[] => { const l = originiDi(r.n!).map((x) => perId.get(x)).filter((x): x is Riga => Boolean(x)); return l.length ? l : r.padre ? [r.padre] : []; };
  const avi = sel ? antenati(sel, su) : new Set<Riga>();
  const catena = sel ? [...righe.filter((r) => avi.has(r)), sel] : [];
  const dentro = new Set(catena);
  /* un altro medico solo se si sa: senza il nome vale la visita prima */
  const chi = (r: Riga) => (r.n?.tipo === 'evento' ? r.n.ev : r.n?.tipo === 'impegno' ? r.n.s : null);
  const altro = (a: Riga, b: Riga) => { const x = chi(a), y = chi(b); return Boolean(x && y && ((x.medico_id && y.medico_id && x.medico_id !== y.medico_id) || (x.disciplina && y.disciplina && x.disciplina !== y.disciplina))); };
  const { visite, chiesti } = sel && eVisita(sel) ? daPortare(righe, sel, eVisita, ePasso, altro, (x, r) => x.fino.some((y) => y !== r && righe.indexOf(y) < righe.indexOf(r))) : { visite: [] as Riga[], chiesti: [] as Riga[] };
  /* la strada principale è accesa fino all'ultimo passo della catena che ci sta sopra */
  const selI = Math.max(-1, ...catena.filter((r) => r.corsia === 0).map((r) => righe.indexOf(r)));
  /* una porta sola per cambiare prima e dopo; le medicine hanno solo la visita che le ha decise */
  const muovi = (r: Riga) => { const n = r.n!; if (n.tipo === 'evento' || n.tipo === 'impegno') { setScelto(null); c.modifica('collega', `${n.tipo === 'evento' ? `e:${n.ev.id}` : `s:${n.s.id}`}:${p.radice.id}`); } else setSposta(r.k); };
  const apri = (n: Nodo) => {
    if (n.tipo === 'evento') c.vai('storia', n.ev.id);
    else if (n.tipo === 'impegno') c.vai('agenda', n.s.id);
    else if (n.tipo === 'terapia') c.vai('cure', n.f.id);
    else if (n.tipo === 'prevista') c.vai('terapia', n.t.id);
  };

  return (
    <>
    {qui.length > 0 && <div className="tc-schede" role="tablist" aria-label="Cosa vedere">{([[false, 'Tutto', 'visite, esami, sintomi'], [true, 'Solo i cicli', qui.map((t) => aChePunto(t).parole).join(' · ')]] as const).map(([v, t, s]) =>
      <button key={t} type="button" role="tab" aria-selected={soloCicli === v} onClick={() => { setSoloCicli(v); setScelto(null); }}><b>{t}</b><small>{s}</small></button>)}</div>}
    <ol ref={lista} className={`bin${sel ? ' bin-sel' : ''}`} style={{ ['--bin-w' as string]: `${larga}px` } as CSSProperties} aria-label="I passi del percorso, in ordine di tempo">
      {righe.map((r, i) => {
        /* i pezzi di linea di questa riga */
        const pezzi: ReactNode[] = [];
        // strada principale: dalla prima riga all'ultima della corsia 0
        if (i <= ultimaPrincipale) {
          const futuro = righe.slice(0, i + 1).some((x) => x.k === 'oggi'); // dopo «oggi» la linea è tratteggiata
          const cl = (acceso: boolean) => `bin-v principale${futuro ? ' futuro' : ''}${acceso ? '' : ' bin-buio'}`;
          /* sopra e sotto il pallino sono due pezzi: la catena può finire proprio qui */
          if (r.corsia !== 0) pezzi.push(<i key="p" className={cl(!sel || i < selI)} style={{ left: xDi(0), top: 0, bottom: 0 }} />);
          else {
            if (i > 0) pezzi.push(<i key="pa" className={cl(!sel || i <= selI)} style={{ left: xDi(0), top: 0, height: DOT_Y }} />);
            if (i < ultimaPrincipale) pezzi.push(<i key="pb" className={cl(!sel || i < selI)} style={{ left: xDi(0), top: DOT_Y, bottom: 0 }} />);
          }
        }
        // i rami: chi passa di qui, chi nasce qui, chi arriva qui
        righe.forEach((b, j) => {
          if (!b.n || b.corsia <= 0) return;
          const da = b.padre ? righe.indexOf(b.padre) : j;
          const col = b.n.tipo === 'terapia' || b.n.tipo === 'prevista' ? 'var(--terapia)' : colTipo(b.n.tipo === 'evento' ? b.n.ev.tipo : b.n.tipo === 'impegno' ? b.n.s.tipo : '');
          const buio = sel && !dentro.has(b) ? ' bin-buio' : '';
          const cls = `bin-v${b.futuro ? ' futuro' : ''}${buio}`;
          const st = { ['--col' as string]: col } as CSSProperties;
          /* dopo di lui il ramo va avanti fino a chi l'ha guardato, e rientra nella linea */
          const mete = b.fino.map((x) => righe.indexOf(x)).filter((x) => x > j), ult = Math.max(-1, ...mete);
          if (ult > 0 && i >= j && i <= ult) { const f2 = b.futuro || righe.slice(0, i + 1).some((x) => x.k === 'oggi'), cl2 = `${f2 ? ' futuro' : ''}${buio}`, x1 = xDi(b.corsia);
            if (i === j) pezzi.push(<i key={'d' + b.k} className={`bin-v${cl2}`} style={{ ...st, left: x1, top: DOT_Y, bottom: 0 }} />);
            else { if (i < ult) pezzi.push(<i key={'d' + b.k} className={`bin-v${cl2}`} style={{ ...st, left: x1, top: 0, bottom: 0 }} />);
              if (mete.includes(i)) pezzi.push(<i key={'r' + b.k} className={`bin-rientro${cl2}`} style={{ ...st, left: xDi(0), width: x1 - xDi(0), top: 0, height: DOT_Y }} />); } }
          if (!b.padre) return;
          if (i === da) {
            const x0 = xDi(b.padre.corsia), x1 = xDi(b.corsia);
            if (x1 === x0) pezzi.push(<i key={'n' + b.k} className={cls} style={{ ...st, left: x1, top: DOT_Y, bottom: 0 }} />);
            else pezzi.push(<i key={'n' + b.k} className={`bin-gomito${b.futuro ? ' futuro' : ''}${buio}`} style={{ ...st, left: x0, width: x1 - x0, top: DOT_Y, bottom: 0 }} />);
          } else if (i > da && i < j) pezzi.push(<i key={'t' + b.k} className={cls} style={{ ...st, left: xDi(b.corsia), top: 0, bottom: 0 }} />);
          else if (i === j) pezzi.push(<i key={'a' + b.k} className={cls} style={{ ...st, left: xDi(b.corsia), top: 0, height: DOT_Y }} />);
        });

        if (!r.n) return (
          <li key="oggi" className={`bin-r bin-oggi${sel ? ' bin-buio' : ''}`} aria-label="oggi">
            <span className="bin-rotaia" aria-hidden="true">{pezzi}</span>
            <span className="bin-oggi-t">oggi</span>
          </li>
        );
        const n = r.n;
        const s = sotto(r, c);
        const aperto = n.tipo === 'impegno' || r.futuro;
        const ilProssimo = r === prossimo;
        const col = colNodo(n);
        const eScelto = r === sel, daPort = chiesti.includes(r);
        const spento = sel !== null && !dentro.has(r) && !daPort;
        return (
          <li key={r.k} className={`bin-r${ilProssimo ? ' prossimo' : ''}${eScelto ? ' bin-qui' : ''}${spento ? ' bin-buio' : ''}`}>
            <TastoPasso premuto={eScelto} tocco={() => (n.tipo === 'prevista' ? c.vai('terapia', n.t.id) : setScelto(eScelto ? null : r.k))} lungo={() => c.puoScrivere && n.tipo !== 'prevista' && setMenu(r.k)}>
              <span className="bin-rotaia" aria-hidden="true">
                {pezzi}
                <span className={`bin-pallino${aperto ? ' aperto' : ''}${ilProssimo ? ' grande' : ''}`} style={{ left: xDi(r.corsia), ['--col' as string]: ilProssimo ? 'var(--terapia)' : col } as CSSProperties}>
                  {r.sed ? r.sed.s.ciclo : n.tipo === 'terapia' ? (n.cure?.length ?? 1) > 1 ? '💊' : icoCura((n.cure ?? [n])[0]!.f) : iconaNodo(n, c, p.radice.aree[0])}
                </span>
              </span>
              <span className="bin-t">
                <b>{r.sed ? `${qui.length > 1 ? `${nomeTerapia(r.sed.t)}, ${nomeS(r.sed.t, r.sed.s).toLowerCase()}` : nomeS(r.sed.t, r.sed.s)}${r.sed.t.cicli ? ` di ${r.sed.t.cicli}` : ''}` : titolo(n)}</b>
                <small>
                  {s.testo}
                  {s.stato && <em className="bin-stato"> · {s.stato}</em>}
                  {s.da && <em className="bin-da" style={{ ['--col' as string]: col } as CSSProperties}> · {s.da}</em>}
                </small>
                {daPort && <small className="bin-porta">da portare alla visita</small>}
                {n.tipo === 'terapia' && (() => {
                  const tutte = n.cure ?? [n], piene = curePiene.has(r.k), corte = tutte.length > 2 && !piene;
                  const gira = (ev: { stopPropagation: () => void }) => { ev.stopPropagation(); setCurePiene((x) => { const y = new Set(x); if (piene) y.delete(r.k); else y.add(r.k); return y; }); };
                  return <span className="bin-cure">{(corte ? tutte.slice(0, 2) : tutte).map((x) => (
                    <span key={x.f.id} className="bin-cura"><b>{x.f.nome}</b><small>{comeSiPrende(x.f, c.d.farmaci)}</small><Scalini f={x.f} /></span>))}
                    {tutte.length > 2 && <span className="bin-cure-piu" onClick={gira}>{corte
                      ? <>e altre {tutte.length - 2}: {tutte.slice(2, 4).map((x) => x.f.nome).join(', ')}{tutte.length > 4 ? '…' : ''} · <u>Mostra tutte ▾</u></>
                      : <u>Mostra meno ▴</u>}</span>}</span>;
                })()}
              </span>
            </TastoPasso>
            {r.mezzo && <button type="button" className="tc-mezzo" style={{ paddingLeft: larga + 8 }} aria-expanded={mezzi.has(r.k)} onClick={() => { setScelto(null); setMezzi((x) => { const y = new Set(x); if (y.has(r.k)) y.delete(r.k); else y.add(r.k); return y; }); }}>in mezzo: {r.mezzo.testo} {mezzi.has(r.k) ? '▴' : '▾'}</button>}
            {r.mezzo && <span className="tc-mezzo-l" aria-hidden="true">
              {i < ultimaPrincipale && <i className="bin-v principale" style={{ left: xDi(0), top: 0, bottom: 0 }} />}
              {righe.map((b, j) => { const da = b.padre ? righe.indexOf(b.padre) : j; return b.n && b.corsia > 0 && da <= i && i < j ? <i key={b.k} className={`bin-v${b.futuro ? ' futuro' : ''}`} style={{ ['--col' as string]: colNodo(b.n), left: xDi(b.corsia), top: 0, bottom: 0 } as CSSProperties} /> : null; })}</span>}
          </li>
        );
      })}
    </ol>
    {sel && !menu && !sposta && <FoglioPasso r={sel} catena={catena} diretti={su(sel)} visite={visite} chiesti={chiesti} c={c} zona={p.radice.aree[0]} scegli={setScelto} apri={apri} chiudi={() => setScelto(null)}
      azioni={c.puoScrivere ? { menu: () => setMenu(sel.k), sposta: () => muovi(sel) } : null} />}
    {menuR?.n && <MenuAzioni n={menuR.n} c={c} chiudi={() => setMenu(null)} apri={() => { setMenu(null); apri(menuR.n!); }}
      sposta={() => { setMenu(null); muovi(menuR); }} />}
    {spostaR?.n && <Sposta r={spostaR} p={p} c={c} chiudi={() => setSposta(null)} />}
    </>
  );
}

/* -------------------------------------------------------- azioni su un passo */

/** Il pulsante di un passo: tocco = foglio; tenendo premuto (o tasto destro) = menu delle azioni. */
function TastoPasso({ premuto, tocco, lungo, children }: { premuto: boolean; tocco: () => void; lungo: () => void; children: ReactNode }) {
  const g = useTieniPremuto(lungo);
  const { eraLungo, ...gesti } = g;
  return <button type="button" aria-pressed={premuto} {...gesti} onClick={() => { if (!eraLungo()) tocco(); }}>{children}</button>;
}

const percorsoApi = (n: Nodo) => (n.tipo === 'evento' ? ['eventi', n.ev.id] : n.tipo === 'impegno' ? ['agenda', n.s.id] : n.tipo === 'terapia' ? ['farmaci', n.f.id] : null);
function modificaNodo(n: Nodo, c: Comuni) {
  const x = percorsoApi(n);
  if (x) c.modifica(x[0]!, x[1]!);
}

/** Il menu di tutte le azioni possibili su un passo, tenendolo premuto. */
function MenuAzioni({ n, c, chiudi, apri, sposta }: { n: Nodo; c: Comuni; chiudi: () => void; apri: () => void; sposta: () => void }) {
  const x = percorsoApi(n);
  const fai = (p: Promise<unknown>) => { chiudi(); void c.esegui(p); };
  const voci: { ico: string; t: string; s?: string; f: () => void; rosso?: boolean }[] = [
    n.tipo === 'terapia' ? { ico: '↪', t: 'Da dove nasce', s: 'la visita che l’ha decisa', f: sposta } : { ico: '🔗', t: 'Collega, sposta o stacca', s: 'cosa c’è prima e cosa c’è dopo, anche in altri percorsi', f: sposta },
    { ico: '✎', t: 'Modifica tutto', s: 'rivedi ogni risposta, una per una', f: () => { chiudi(); modificaNodo(n, c); } },
    ...(n.tipo === 'impegno' && !n.s.fatto ? [{ ico: '✓', t: 'Com’è andata?', s: 'quando è stato fatto, rimandato, non si farà più', f: () => { chiudi(); c.nuovo(`andata:${n.s.id}`); } }] : []),
    ...(n.tipo === 'evento' ? [{ ico: '↩', t: n.ev.tipo === 'visita' ? 'Non è stata fatta' : 'Non è stato fatto', s: 'torna da fare, in agenda',
      f: () => { void chiedi('Torna da fare?', `«${n.ev.tit || 'Questo passo'}» torna da fare in agenda: la registrazione si toglie dall'archivio.`, { si: 'Sì, torna da fare' }).then((ok) => { if (ok) fai(azioni.daFare(n.ev.id)); }); } }] : []),
    { ico: '›', t: 'Apri il passo', s: 'tutto quello che c’è, anche «è un doppione»', f: apri },
    ...(x ? [{ ico: '🗑', t: 'Elimina', s: 'chiede conferma', rosso: true, f: () => { void chiedi(`Eliminare «${titolo(n)}»?`, n.tipo === 'evento' ? testoElimina(n.ev, c.d) : `Usalo solo per una cosa inserita per errore. ${NEI_TOLTI}`, { si: 'Elimina', rosso: true }).then((ok) => { if (ok) fai(azioni.elimina(x[0]!, x[1]!)); }); } }] : []),
  ];
  return (
    <FoglioBasso titolo={titolo(n)} chiudi={chiudi}>
      <p className="tf-foglio-sotto">Cosa vuoi fare?</p>
      <div className="bin-menu">
        {voci.map((v) => (
          <button key={v.t} type="button" className={v.rosso ? 'rosso' : undefined} onClick={v.f}>
            <span className="bin-menu-i" aria-hidden="true">{v.ico}</span><span><b>{v.t}</b>{v.s && <small>{v.s}</small>}</span>
          </button>))}
      </div>
    </FoglioBasso>
  );
}

/** «Sposta»: da dove nasce, a scelta multipla (lo stesso foglio della scheda del passo). */
function Sposta({ r, p, c, chiudi }: { r: Riga; p: Percorso; c: Comuni; chiudi: () => void }) {
  const n = r.n!;
  const x = percorsoApi(n)!;
  const ora = n.tipo === 'evento' ? [n.ev.origine_id, ...n.ev.anche_da] : n.tipo === 'impegno' ? [n.s.origine_id, ...n.s.anche_da] : n.tipo === 'terapia' ? [n.f.origine_id] : [];
  const tutte = [...new Set(ora.filter((o): o is string => Boolean(o)))];
  return <FoglioNasceDa d={c.d} titolo={`Da dove nasce «${titolo(n)}»?`}
    ico={n.tipo === 'terapia' ? '💊' : TIPI_EVENTO[n.tipo === 'evento' ? n.ev.tipo : n.tipo === 'impegno' ? n.s.tipo : '']?.icona ?? '📌'} ora={tutte} escludi={n.tipo === 'evento' ? n.ev.id : null}
    data={n.tipo === 'evento' ? n.ev.data : null} primo={p.radice.id} chiudi={chiudi}
    salva={(o) => void c.esegui(azioni.modifica(x[0]!, x[1]!, n.tipo === 'terapia' ? { origine_id: o[0] ?? null } : { origine_id: o[0] ?? null, anche_da: o.slice(1) }))} />;
}
