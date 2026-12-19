/*
 * Il tab «Percorsi», prima scheda: i percorsi aperti (ognuno con la sua linea della metro),
 * gli impegni fuori dai percorsi e i percorsi conclusi (li conclude chi li segue). Toccando un percorso
 * si apre la sua pagina: la linea in verticale, i passi fatti sopra, «oggi», i passi
 * da fare sotto. Il nome di un percorso è facoltativo.
 */
import { chiedi } from './Conferma';
import { esitoAtteso } from './Esito';
import { DiarioElenco, diarioDi, riassunto } from './Diario';

/** «8 ottobre», «7 febbraio 2027» se non è quest'anno */
/** «il 7 febbraio», «l'8 ottobre», «l'11 marzo» */
const ilGiorno = (x: string | null | undefined) => { const t = lungo(x); return /^(8|11|1) /.test(t) ? `l'${t}` : `il ${t}`; };
const lungo = (x: string | null | undefined) => { if (!x) return ''; const d = new Date(x.slice(0, 10) + 'T12:00:00'); return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }); };
import { inCima } from './Pannello';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { ICONE_MODALITA, type Condizione, type Evento, type Impegno } from '@quadro/shared';
import { TIPI_EVENTO, corto, fraQuanto, gg, mese, oggiIso, cortoEv, delEv, ilEv, daFissare } from './comuni';
import type { Comuni } from './Quadro';
import { Premibile, useMenuCosa } from './MenuCosa';
import { ultimoGiorno } from './passato';
import { azioni, type Dati } from './dati';
import { Percorsi, albero, nomeDi, percorsi, percorsoDi, tutti, coloreDi, type Percorso } from './Percorsi';
import { passoBreve } from './Agenda';
import { disponi, dividi, servePer, type PassoR } from './rami';
import { eEsame, eTappa, guardatoDa, ospite, vieneDa } from './legami';
import { staSotto } from './racconto';
import { etichetta, prossimaMossa } from './Passaggi';
import { Binario } from './Binario';
import { Data, FoglioBasso } from './Telefono';


/**
 * I passi di un percorso in ordine: eventi (fatti) per data, poi gli impegni aperti. Ci sono anche
 * i passi che stanno in un altro percorso ma nascono «anche» da questo (un esame chiesto da due
 * medici): un esame solo, in tutti e due i percorsi.
 */
export function passiDi(p: Percorso, d: Dati): { eventi: Evento[]; aperti: Impegno[] } {
  const dentro = new Set(p.membri.map((m) => m.ev.id));
  const nelTronco = tutti(albero(d, p.radice)).flatMap((n) => (n.tipo === 'impegno' ? [n.s] : []))
    .filter((s, i, a) => !s.fatto && a.findIndex((x) => x.id === s.id) === i)
    .sort((a, b) => ((a.data ?? a.entro ?? '9999') < (b.data ?? b.entro ?? '9999') ? -1 : 1));
  const qui = new Set([...dentro, ...nelTronco.map((s) => s.id)]), ospiti = d.eventi.filter((e) => !dentro.has(e.id) && ospite(e, qui, d));
  const eventi = [...p.membri.map((m) => m.ev), ...ospiti].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  // anche gli impegni aperti che nascono «anche» da un passo di qui (un controllo chiesto da due medici)
  const ospitiImp = d.agenda.filter((x) => !x.fatto && !nelTronco.some((y) => y.id === x.id) && ospite(x, qui, d));
  const aperti = [...nelTronco, ...ospitiImp].sort((a, b) => ((a.data ?? a.entro ?? '9999') < (b.data ?? b.entro ?? '9999') ? -1 : 1));
  return { eventi, aperti };
}

/**
 * Lo stato di un percorso. Quadro non lo chiude da solo: «in corso» se c'è qualcosa in programma,
 * «concluso» solo se l'ha detto chi lo segue, altrimenti «in attesa» (con il perché, se si sa:
 * per esempio un passaggio ancora da fare su un impegno già segnato come fatto).
 */
export type StatoP = { tipo: 'corso' | 'attesa' | 'concluso'; motivo?: string; concluso?: string };
export function statoDi(p: Percorso, d: Dati): StatoP {
  if (passiDi(p, d).aperti.length) return { tipo: 'corso' };
  const conc = d.statoPercorsi.conclusi.find((x) => x.radice_id === p.radice.id);
  if (conc) return { tipo: 'concluso', concluso: conc.concluso };
  const dentro = new Set(p.membri.map((m) => m.ev.id));
  for (const s of d.agenda) {
    if (!(s.origine_id && dentro.has(s.origine_id)) && !(s.evento_id && dentro.has(s.evento_id))) continue;
    // solo cio' che resta dopo il «fatto» (referto, riportato, fattura); per una visita il referto non si insegue
    const manca = s.fatto ? s.passaggi.find((x) => x.stato === 'da_fare' && ['referto', 'riportato', 'fattura'].includes(x.chiave) && !(x.chiave === 'referto' && s.tipo !== 'esame' && s.tipo !== 'imaging')) : undefined;
    if (manca) return { tipo: 'attesa', motivo: `per «${s.tit}» manca: ${etichetta(manca, s).toLowerCase()}` };
  }
  return { tipo: 'attesa', motivo: 'niente in programma' };
}

/**
 * Il gruppo di un percorso nella pagina (13/12/2026, mockup Epi0/Epi4). Calcolato: l'app non chiude e non apre
 * da sola, chiede. «chiuso» = l'ha chiuso chi lo segue; «continuo» = detto «continua nel tempo», o c'è una cura
 * in corso nata lì; «corso» = qualcosa da fare, o fatto negli ultimi 6 mesi; «fermo» = niente da fare né di nuovo
 * da 6 mesi (si chiede, una volta, «È finito?»).
 */
/** La prima frase di un testo, al massimo 90 caratteri. */
export const primaRiga = (t: string) => { const x = t.trim().split(/\n|(?<=\.)\s/)[0]?.trim() ?? ''; return x.length > 90 ? `${x.slice(0, 88)}…` : x; };
export const MESI_FERMO = 6;
export type Gruppo = 'chiuso' | 'continuo' | 'corso' | 'fermo';
export const cureInCorso = (p: Percorso) => [...new Map(p.ter.filter(({ f }) => !f.sospeso && (!f.fine || f.fine >= oggiIso())).map(({ f }) => [f.id, f])).values()];
export function gruppoDi(p: Percorso, d: Dati): { g: Gruppo; mesi: number } {
  const st = statoDi(p, d);
  if (st.tipo === 'concluso') return { g: 'chiuso', mesi: 0 };
  if (d.statoPercorsi.continui?.some((x) => x.radice_id === p.radice.id) || cureInCorso(p).length) return { g: 'continuo', mesi: 0 };
  if (st.tipo === 'corso' || (st.tipo === 'attesa' && st.motivo !== 'niente in programma')) return { g: 'corso', mesi: 0 };
  /* riaprirlo è una cosa nuova: per sei mesi non si richiede «È finito?» a chi ha appena detto di no */
  const riaperti = (d.statoPercorsi.riaperti ?? []).filter((x) => x.radice_id === p.radice.id).map((x) => x.riaperto.slice(0, 10));
  const ultima = [...p.membri.map((m) => m.ev.data), ...p.ter.map(({ f }) => f.sospeso?.data ?? f.fine ?? f.dal), ...riaperti].filter((x) => x && x <= oggiIso()).sort().at(-1);
  const mesi = ultima ? Math.floor(-gg(ultima) / 30.4) : 0;
  return mesi >= MESI_FERMO ? { g: 'fermo', mesi } : { g: 'corso', mesi };
}

/** Lo stato a parole nella pagina del percorso: lo stesso dell'etichetta nelle Linee, mai «in attesa» se là è «Fermo». */
export function statoInParole(p: Percorso, d: Dati): { cl: string; t: string } | null {
  const st = statoDi(p, d), gr = gruppoDi(p, d);
  if (st.tipo === 'concluso') return { cl: 'concluso', t: `✓ Concluso il ${corto(st.concluso)}` };
  if (gr.g === 'continuo') return { cl: 'continuo', t: '∞ Sempre aperto' };
  if (gr.g === 'fermo') return { cl: 'attesa', t: `Fermo: niente di nuovo da ${gr.mesi} mesi` };
  return st.tipo === 'corso' ? null : { cl: 'attesa', t: `⏳ In attesa: ${st.motivo}` };
}

/** Quando è finito un percorso: il giorno del suo ultimo passo fatto, non quello in cui lo si chiude nell'app. */
export const finitoIl = (p: Percorso) => ultimoGiorno([...p.membri.map((m) => m.ev.data), ...p.ter.map(({ f }) => f.sospeso?.data ?? f.fine ?? f.dal)], oggiIso());
/** I passi di un percorso come li vuole rami.ts: chi è una tappa, da dove viene ognuno, cosa è ancora da fare. */
function nodiDi(p: Percorso, d: Dati) {
  const { eventi, aperti } = passiDi(p, d), oggi = oggiIso(), perEv = new Map(d.eventi.map((e) => [e.id, e]));
  const passo = new Map<string, Evento | Impegno>([...eventi, ...aperti].map((x) => [x.id, x])), futuri = new Set(aperti.map((x) => x.id)), errati = new Set(eventi.filter((e) => e.data > oggi).map((e) => e.id));
  const nodi: PassoR[] = [...eventi, ...aperti].map((x) => ({ id: x.id, su: staSotto(x, perEv), anche: vieneDa(d, x).filter((k) => passo.has(k)), data: x.data ?? (x as Impegno).entro ?? '9999', futuro: futuri.has(x.id) || errati.has(x.id), tappa: eTappa(x), area: x.aree[0] }));
  return { nodi, passo, futuri, errati };
}
/** Un esame in comune con un altro percorso: chiesto o guardato anche da una visita che qui non c'è. */
const condiviso = (x: Evento | Impegno, passo: Map<string, unknown>, d: Dati) => !eTappa(x) && [...vieneDa(d, x), ...guardatoDa(d, x.id)].some((k) => !passo.has(k));
const iconaPasso = (x: Evento | Impegno, c: Comuni) => ('modalita' in x && x.modalita && ICONE_MODALITA[x.modalita as keyof typeof ICONE_MODALITA]) || (x.aree[0] ? c.aree.icona(x.aree[0]) : TIPI_EVENTO[x.tipo]?.icona ?? '•');

/** Il disegno di un percorso per scegliere i collegamenti di `qui`: le fermate accese sono legate a lui, toccandole si lega e si slega. */
export function DisegnoLegami({ p, c, qui, accese, era, si: buone, tocca }: { p: Percorso; c: Comuni; qui: string; accese: string[]; /** collegate prima, adesso tolte */ era?: string[]; /** quali si possono toccare */ si?: Set<string>; tocca?: (id: string) => void }) {
  const { nodi, passo, futuri } = nodiDi(p, c.d), rete = useRef<HTMLSpanElement | null>(null), largo = useLargo(rete);
  const dis = disponi(dividi(nodi), largo, { primo: qui, piu: false, aperto: true });
  return <span className="ml-rete lg-rete" ref={rete} style={{ height: dis.h, ['--c' as string]: coloreDi(p, c) }}>
    <svg className="ml-binari" width={dis.w} height={dis.h} viewBox={`0 0 ${dis.w} ${dis.h}`} aria-hidden="true">{dis.tratti.map((t) => <path key={t.k} className={`${t.f ? 'f' : ''}${t.tenue ? ' tenue' : ''}`} d={t.d} />)}</svg>
    <span className="ml-oggi" style={{ left: dis.oggi }} />
    {dis.prima > 0 && <em className="ml-n" style={{ left: 18, top: dis.riga }}>…{dis.prima}</em>}
    {dis.posti.map((q) => { const x = passo.get(q.id); if (!x) return null; const si = Boolean(tocca && buone?.has(x.id)), on = accese.includes(x.id);
      return <i key={q.id} className={`${futuri.has(x.id) ? 'v' : ''}${x.id === qui ? ' io' : on ? ' on' : era?.includes(x.id) ? ' era' : si ? ' si' : tocca ? ' fuori' : ''}`} style={{ left: q.x, top: q.y, ['--s' as string]: TIPI_EVENTO[x.tipo]?.colore }}
        {...(si ? { role: 'checkbox', tabIndex: 0, 'aria-checked': on, 'aria-label': x.tit, onClick: () => tocca!(x.id) } : { 'aria-hidden': true })}>{iconaPasso(x, c)}</i>; })}
  </span>;
}

/**
 * La linea di un percorso, in orizzontale: i passi fatti (pallini pieni, colore del tipo), «oggi»
 * (tratteggio), il prossimo passo (cerchio giallo, rosso se in ritardo) e quelli dopo (vuoti).
 * Sotto: l'ultimo passo e il prossimo, così lo stato si legge senza aprire niente.
 */
export function LineaMetro({ p, c, apri, spento, scelto }: { p: Percorso; c: Comuni; apri: (id: string) => void; spento?: boolean; scelto?: boolean }) {
  const { d } = c;
  const st = statoDi(p, d);
  const gr = gruppoDi(p, d);
  const cure = gr.g === 'continuo' ? cureInCorso(p) : [];
  const [fumetto, setFumetto] = useState<{ k: string; x: Evento | Impegno; futuro: boolean } | null>(null);
  /* col mouse il fumetto non sparisce subito: si fa in tempo ad arrivarci sopra e cliccarlo */
  const via = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tieni = () => { if (via.current) { clearTimeout(via.current); via.current = null; } };
  const lascia = () => { tieni(); via.current = setTimeout(() => setFumetto(null), 350); };
  useEffect(() => tieni, []);
  const puntatore = typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches;
  const { eventi, aperti } = passiDi(p, d);
  const nome = d.nomiPercorso.get(p.radice.id);
  /* un evento segnato fatto con una data futura è un errore: va dopo «oggi», segnalato, non come «ultimo» */
  const oggi = oggiIso();
  const sbagliati = eventi.filter((e) => e.data > oggi);
  const ultimo = eventi.filter((e) => e.data <= oggi).at(-1);
  const prossimo = aperti[0];
  const tardi = prossimo?.data ? gg(prossimo.data) < 0 : false;
  const giusti = eventi.filter((e) => e.data <= oggi);
  /* 16/12/2026 (canvas SC1–SC12): una metropolitana. Sulla linea le visite; sotto gli esami, che scendono da chi li ha chiesti e
     risalgono in chi li ha guardati. Chi sta dove lo decide rami.ts, qui si disegna e basta */
  const { nodi, passo, futuri, errati } = nodiDi(p, d);
  const puoAggiungere = c.puoScrivere && !spento && scelto === undefined;
  const rete = useRef<HTMLSpanElement | null>(null), largo = useLargo(rete), [tuttiRami, setTuttiRami] = useState(false);
  const chiaveNodi = JSON.stringify([nodi, largo, tuttiRami, puoAggiungere, prossimo?.id]);
  const dis = useMemo(() => disponi(dividi(nodi), largo, { primo: prossimo?.id, aperto: tuttiRami, piu: puoAggiungere }), [chiaveNodi]); // eslint-disable-line react-hooks/exhaustive-deps
  /* il ＋ in fondo alla linea aggiunge un passo dopo l'ultimo; da una fermata precisa si parte dal suo fumetto */
  const ultimoFatto = giusti.filter((e) => dis.posti.some((q) => q.id === e.id && q.linea)).at(-1)?.id ?? giusti.at(-1)?.id ?? p.radice.id;
  const di = percorsoDi(percorsi(d));
  /* gli incroci: passi in comune con altri percorsi (nasce anche da, o fa nascere anche lì) */
  const incroci = new Set<string>();
  // percorsi() rifa' gli oggetti a ogni chiamata: si confronta la radice, non l'oggetto
  const altro = (q?: Percorso): q is Percorso => Boolean(q && q.radice.id !== p.radice.id && q.membri.length > 1);
  for (const e of eventi) for (const o of [e.origine_id, ...e.anche_da]) { const q = o ? di.get(o) : undefined; if (altro(q)) incroci.add(nomeDi(q, d)); }
  for (const x of d.eventi) if (eventi.some((e) => x.anche_da.includes(e.id))) { const q = di.get(x.id); if (altro(q)) incroci.add(nomeDi(q, d)); }
  const quando = (x: Impegno) => (x.data ? `${cortoEv(x)} · ${gg(x.data) < 0 ? `in ritardo di ${-gg(x.data)} ${-gg(x.data) === 1 ? 'giorno' : 'giorni'}` : fraQuanto(x.data)}`
    : x.entro ? `entro ${corto(x.entro)} · ${daFissare(x)}` : daFissare(x));
  const colTipo = (t: string) => TIPI_EVENTO[t]?.colore ?? 'var(--ink-3)';
  const diario = diarioDi(p, c);
  const attese = eventi.map((e) => esitoAtteso(e, d)).filter((x): x is NonNullable<typeof x> => x !== null);
  /* lo stato in un'etichetta colorata: è la prima cosa che l'occhio cerca */
  const statoChip = st.tipo === 'concluso' ? { cl: 'chiuso', t: 'Concluso' }
    : tardi ? { cl: 'tardi', t: 'In ritardo' }
    : attese.length ? { cl: 'esito', t: 'Aspetta un esito' }
    : gr.g === 'continuo' ? { cl: 'continuo', t: 'Sempre aperto' }
    : gr.g === 'fermo' ? { cl: 'fermo', t: 'Fermo' }
    : st.tipo === 'attesa' ? { cl: 'attesa', t: '⏳ In attesa' }
    : { cl: 'ok', t: 'In corso' };
  /* ogni fermata ha la sua icona; toccandola (o passandoci sopra col mouse) si vede cos'è.
     Sul telefono non c'è «hover»: il tocco sulla fermata apre il fumetto, il tocco altrove apre il percorso */
  const scelta = scelto !== undefined;
  const premuto = useMenuCosa(c);
  const ico = (x: { aree: string[]; tipo: string; modalita?: string }) => (x.modalita && ICONE_MODALITA[x.modalita as keyof typeof ICONE_MODALITA]) || (x.aree[0] ? c.aree.icona(x.aree[0]) : TIPI_EVENTO[x.tipo]?.icona ?? '•');
  const fermata = (k: string, x: Evento | Impegno, cls: string, futuro: boolean, dove: CSSProperties) => (
    <i key={k} data-k={k} className={`${cls}${fumetto?.k === k ? ' su' : ''}`} style={{ ['--s' as string]: colTipo(x.tipo), ...dove }}
      role={scelta ? undefined : 'button'} tabIndex={scelta ? undefined : 0} aria-label={`${x.tit}, ${corto(futuro ? (x as Impegno).data ?? (x as Impegno).entro : (x as Evento).data)}`}
      {...(scelta ? {} : premuto.gesti({ tipo: futuro ? 'impegno' : 'evento', id: x.id }))}
      onClick={scelta ? undefined : (e) => { e.stopPropagation(); if (premuto.eraLungo()) return;
        // col mouse il fumetto c'è già (hover): il clic apre il passo; col dito il tocco apre/chiude il fumetto
        if (puntatore) { tieni(); setFumetto(null); c.vai(futuro ? 'agenda' : 'storia', x.id); } else setFumetto(fumetto?.k === k ? null : { k, x, futuro }); }}
      onMouseEnter={scelta || !puntatore ? undefined : () => { tieni(); setFumetto({ k, x, futuro }); }}
      onMouseLeave={scelta || !puntatore ? undefined : lascia}>{ico(x as Evento)}</i>
  );
  return (<>
    <div role="button" tabIndex={0} aria-pressed={scelto} className={`ml${spento ? ' spento' : ''}${scelto ? ' scelto' : ''}`} style={{ ['--c' as string]: coloreDi(p, c) }}
      onClick={() => apri(p.radice.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); apri(p.radice.id); } }}>
      {/* testata: banda nel colore del percorso, icona dell'area, titolo, stato a colpo d'occhio */}
      <span className="ml-banda">
        <span className="ml-area" aria-hidden="true">{p.radice.aree[0] ? c.aree.icona(p.radice.aree[0]) : TIPI_EVENTO[p.radice.tipo]?.icona}</span>
        <span className="ml-tt"><b>{nome ?? p.radice.tit}</b>
          <small>{[c.aree.nome(p.radice.aree[0] ?? '') || null, `${eventi.length + aperti.length} ${eventi.length + aperti.length === 1 ? 'passo' : 'passi'} da ${mese(p.dal)}`].filter(Boolean).join(' · ')}</small></span>
        {scelto !== undefined ? <small className={`ml-chip${scelto ? ' ok' : ''}`}>{scelto ? '✓ scelto' : 'tocca per sceglierlo'}</small>
          : <span className={`ml-chip ${statoChip.cl}`}>{statoChip.t}</span>}
      </span>
      {/* a sinistra di «oggi» il fatto, a destra il da fare, in tutte le righe; il prossimo passo lampeggia */}
      <span className="ml-rete" ref={rete} style={{ height: dis.h }}>
        <svg className="ml-binari" width={dis.w} height={dis.h} viewBox={`0 0 ${dis.w} ${dis.h}`} aria-hidden="true">
          {dis.tratti.map((t) => <path key={t.k} className={`${t.f ? 'f' : ''}${t.tenue ? ' tenue' : ''}`} d={t.d} />)}</svg>
        <span className="ml-oggi" style={{ left: dis.oggi }} />
        {dis.prima > 0 && <em className="ml-n" style={{ left: 18, top: dis.riga }}>…{dis.prima}</em>}
        {dis.posti.map((q) => { const dove = { left: q.x, top: q.y };
          if (q.altri) return <button key={q.id} type="button" className="ml-gr" style={dove} aria-label={`Mostra altri ${q.altri.length} passi`} onClick={(e) => { e.stopPropagation(); setTuttiRami(true); }}>+{q.altri.length}</button>;
          const x = passo.get(q.id)!, imp = futuri.has(q.id), att = !imp && !errati.has(q.id) && esitoAtteso(x as Evento, d);
          return <Fragment key={q.id}>{fermata(q.id, x, errati.has(q.id) ? 'rit' : !imp ? '' : q.id === prossimo?.id ? (tardi ? 'ora rit' : 'ora') : 'v', imp, dove)}
            {condiviso(x, passo, d) && <b className="ml-due" style={dove} title="In comune con un altro percorso" aria-label="in comune con un altro percorso">⇄</b>}
            {att && <b className="ml-esito" style={dove} title="Esito da ricevere" aria-label="esito da ricevere">📄</b>}</Fragment>; })}
        {dis.dopo > 0 && <em className="ml-n" style={{ left: dis.w - (puoAggiungere ? 50 : 16), top: dis.riga }}>+{dis.dopo}</em>}
        {puoAggiungere && <button type="button" className="ml-piu" style={{ left: dis.w - 27, top: dis.riga }} aria-label="Aggiungi un passo in fondo alla linea"
          onClick={(e) => { e.stopPropagation(); c.nuovo(`racconta:${ultimoFatto}`); }}>＋</button>}
      </span>
      {tuttiRami && <button type="button" className="ml-altri" onClick={(e) => { e.stopPropagation(); setTuttiRami(false); }}>mostra meno ›</button>}
      {fumetto && (() => {
        const x = fumetto.x, t = TIPI_EVENTO[x.tipo] ?? TIPI_EVENTO.altro!;
        const quandoF = fumetto.futuro ? quando(x as Impegno) : corto((x as Evento).data);
        return (
          <span className="ml-fumetto" role="status" onMouseEnter={tieni} onMouseLeave={puntatore ? lascia : undefined} onClick={(e) => e.stopPropagation()}>
            <span className="ml-f-ico" aria-hidden="true">{ico(x as Evento)}</span>
            <span className="ml-f-t"><b>{x.tit || t.eti}</b><small>{t.eti} · {quandoF}{(x as Evento).dove ? ` · ${(x as Evento).dove}` : ''}</small></span>
            <button type="button" className="tf-link" onClick={(e) => { e.stopPropagation(); setFumetto(null); c.vai(fumetto.futuro ? 'agenda' : 'storia', x.id); }}>apri ›</button>
            {/* 17/12/2026 (canvas LG): di un esame si legge chi l'ha chiesto e chi l'ha guardato; le proposte stanno in «collega, sposta o stacca» */}
            {!eTappa(x) && eEsame(x) && (() => { const nomi = (l: string[]) => l.map((k) => `«${(d.eventi.find((y) => y.id === k) ?? d.agenda.find((y) => y.id === k))?.tit ?? ''}»`).join(' e '), da = vieneDa(d, x), a = guardatoDa(d, x.id);
              return <><span className="ml-f-fili"><span><small>{fumetto.futuro ? 'lo chiede' : 'chiesto da'}</small> {da.length ? nomi(da) : 'non si sa'}</span><span><small>{fumetto.futuro ? 'serve a' : 'guardato da'}</small> {a.length ? nomi(a) : 'nessuno, per ora'}</span></span></>; })()}
            {puoAggiungere && <button type="button" className="ml-f-dopo" onClick={(e) => { e.stopPropagation(); setFumetto(null); c.modifica('collega', `${fumetto.futuro ? 's' : 'e'}:${x.id}:${p.radice.id}`); }}>🔗 collega, sposta o stacca ›</button>}
            {/* PI1: da una fermata già fatta si aggiunge un passo, anche in mezzo alla linea */}
            {puoAggiungere && !fumetto.futuro && <button type="button" className="ml-f-dopo" onClick={(e) => { e.stopPropagation(); setFumetto(null); c.nuovo(`racconta:${x.id}`); }}>＋ un passo dopo questo ›</button>}
          </span>
        );
      })()}
      {/* in fondo: una riga per cosa, ciascuna con la sua icona e il suo colore */}
      <span className="ml-righe">
        {ultimo && (() => { const att = attese.find((x) => x.e.id === ultimo.id); return (
          <span className="ml-r fatto"><i aria-hidden="true">✓</i><span><small>Ultimo</small><b>{ultimo.tit || TIPI_EVENTO[ultimo.tipo]?.eti}</b></span>
            <em>{(ultimo.data_precisa === 'mese' ? mese(ultimo.data) : lungo(ultimo.data))}{att && <><br /><span className={`ml-esito-t${att.ritardo ? ' tardi' : ''}`}>📄 {att.ritardo ? 'esito in ritardo' : 'aspetta l\'esito'}</span></>}</em></span>); })()}
        {/* 13/12/2026: la prima frase della conclusione dell'ultimo passo: si legge, non si gestisce */}
        {ultimo && ultimo.tipo !== 'nota' && primaRiga(ultimo.testo) && <span className="ml-concl">«{primaRiga(ultimo.testo)}»</span>}
        {sbagliati.map((e) => <span key={e.id} className="ml-r tardi"><i aria-hidden="true">⚠</i><span><small>Segnato fatto, ma la data è nel futuro</small><b>{e.tit || TIPI_EVENTO[e.tipo]?.eti}</b></span><em>{lungo(e.data)}<br />aprilo per sistemarlo</em></span>)}
        {attese.filter((a) => a.e.id !== ultimo?.id).map((a) => <span key={a.e.id} className={`ml-r esito${a.ritardo ? ' tardi' : ''}`}><i aria-hidden="true">📄</i><span><small>Esito da ricevere</small><b>{a.e.tit}</b></span><em>{a.ritardo ? 'in ritardo' : `da ${a.giorni} gg`}</em></span>)}
        {diario.length > 0 && (() => { const r = riassunto(diario); return (
          <span className="ml-r diario"><i aria-hidden="true">⚡</i><span><small>Diario</small>
            <b>{[r.ep ? `${r.ep} ${r.ep === 1 ? 'episodio' : 'episodi'}` : null, r.ter ? `${r.ter} ${r.ter === 1 ? 'cambio' : 'cambi'} di terapia` : null].filter(Boolean).join(' · ')}</b></span>
            <em>{r.ultimo ? <>l'ultimo<br />{lungo(r.ultimo.data)}</> : null}</em></span>); })()}
        {cure.length > 0 && <span className="ml-r cura"><i aria-hidden="true">💊</i><span><small>In corso</small><NomiCure nomi={cure.map((f) => f.nome)} /></span>
          <em>da {lungo(cure.map((f) => f.dal).filter(Boolean).sort()[0])}</em></span>}
        {gr.g === 'fermo' && !spento && !scelta && c.puoScrivere ? <DomandaFermo p={p} c={c} mesi={gr.mesi} />
        : prossimo ? <span className={`ml-r prossimo${tardi ? ' tardi' : ''}`}><i aria-hidden="true">{tardi ? '!' : '→'}</i><span><small>Prossimo</small><b>{prossimo.tit}</b></span>
          <em>{prossimo.data ? (tardi ? `in ritardo di ${-gg(prossimo.data)} gg` : <>{lungo(prossimo.data)}<br />{fraQuanto(prossimo.data)}</>) : prossimo.entro ? <>{daFissare(prossimo)}<br />entro {lungo(prossimo.entro)}</> : daFissare(prossimo)}</em></span>
          : st.tipo === 'concluso' ? <span className="ml-r chiuso"><i aria-hidden="true">■</i><span><small>Concluso</small><b>{lungo(st.concluso)}</b></span></span>
          : <span className="ml-r vuoto"><i aria-hidden="true">·</i><span><small>Prossimo</small><b>niente in programma</b></span></span>}
      </span>
      {(d.statoPercorsi.riaperti ?? []).filter((x) => x.radice_id === p.radice.id).slice(-1).map((x) => (
        <span key={x.riaperto} className="ml-inc ml-pausa"><i aria-hidden="true">↺</i> ripreso {ilGiorno(x.riaperto)} dopo una pausa {pausa(x.concluso, x.riaperto)}</span>))}
      {incroci.size > 0 && <span className="ml-inc"><i aria-hidden="true">⇄</i> incrocia {[...incroci].map((x) => `«${x}»`).join(', ')}</span>}
    </div>
    {premuto.menu}</>
  );
}

/** Quanto è larga la scheda: il disegno si rifà quando cambia. */
function useLargo(ref: { current: HTMLElement | null }): number {
  const [w, setW] = useState(() => Math.min(typeof window === 'undefined' ? 366 : window.innerWidth - 24, 900));
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const misura = () => { const n = Math.round(el.getBoundingClientRect().width); if (n > 0) setW(n); };
    misura();
    const o = new ResizeObserver(misura); o.observe(el); return () => o.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return w;
}

/** «2 anni e 9 mesi», «4 mesi»: quanto è durata una pausa. */
export function pausa(da: string, a: string) {
  const m = Math.max(0, Math.round((Date.parse(a) - Date.parse(da)) / (30.4 * 86400000)));
  const anni = Math.floor(m / 12), resto = m % 12;
  if (!anni) return `di ${m || 1} ${m === 1 ? 'mese' : 'mesi'}`;
  return `di ${anni} ${anni === 1 ? 'anno' : 'anni'}${resto ? ` e ${resto} ${resto === 1 ? 'mese' : 'mesi'}` : ''}`;
}

/** Un percorso fermo chiede, una volta: è finito, c'è un controllo da fare, o continua nel tempo. */
function DomandaFermo({ p, c, mesi }: { p: Percorso; c: Comuni; mesi: number }) {
  const ferma = (e: { stopPropagation: () => void }) => e.stopPropagation();
  const ultimo = [...p.membri].map((m) => m.ev).sort((a, b) => (a.data < b.data ? 1 : -1))[0];
  return <span className="ml-r fermo" onClick={ferma} role="group" aria-label="È finito?"><i aria-hidden="true">?</i>
    <span><small>Niente di nuovo da {mesi} mesi</small><b>È finito?</b>
      <span className="ml-dom">
        <button type="button" onClick={(e) => { ferma(e); void c.esegui(azioni.concludiPercorso(c.personaId, p.radice.id, true, finitoIl(p))); }}>Sì, è finito</button>
        <button type="button" onClick={(e) => { ferma(e); c.nuovo(`agenda:da:${ultimo?.id ?? p.radice.id}`); }}>C’è un controllo</button>
        <button type="button" onClick={(e) => { ferma(e); void c.esegui(azioni.continuoPercorso(c.personaId, p.radice.id, true)); }}>Continua nel tempo</button>
      </span></span></span>;
}

/** Un impegno che non sta in nessun percorso: quando, cosa manca (il prossimo passo). */
function RigaImpegno({ s, c }: { s: Impegno; c: Comuni }) {
  const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!;
  const g = s.data ? gg(s.data) : null;
  const passo = passoBreve(s);
  const quando = s.data ? (g! < 0 ? `in ritardo di ${-g!} ${g === -1 ? 'giorno' : 'giorni'}` : [s.ora, s.dove].filter(Boolean).join(' · ') || fraQuanto(s.data))
    : s.entro ? `${daFissare(s)}, entro ${corto(s.entro)}` : daFissare(s);
  return (
    <Premibile cosa={{ tipo: 'impegno', id: s.id }} c={c} className="tf-riga" style={{ ['--c' as string]: g !== null && g < 0 ? 'var(--male)' : t.colore }} onClick={() => c.vai('agenda', s.id)}>
      {s.data ? <Data iso={s.data} rosso={g! < 0} /> : <span className="tf-ico" aria-hidden="true">{t.icona}</span>}
      <span className="tf-t"><b>{s.tit}</b>
        <small>{t.eti} · {g !== null && g < 0 ? <span style={{ color: 'var(--male)' }}>{quando}</span> : quando}</small>
        {passo && <span className="tf-passo">Prossimo passo: <b>{passo}</b></span>}</span>
      <span className="tf-vai" aria-hidden="true">›</span>
    </Premibile>
  );
}

/** La scheda «Percorsi»: le linee della metropolitana; «Mappa» è la vista d'insieme di prima. */
export type ModoPercorsi = 'linee' | 'cascata' | 'metro';
export function PercorsiElenco({ c, apri, modo, scegli }: { c: Comuni; apri: (radice: string) => void; modo: ModoPercorsi; scegli: (m: ModoPercorsi) => void }) {
  const { d } = c;
  const [aperta, setAperta] = useState<null | 'chiusi' | 'passate'>(null);
  const [tuttiFuori, setTuttiFuori] = useState(false);
  const [tuttiSciolti, setTuttiSciolti] = useState(false);
  /* 13/12/2026: un percorso è una catena. Un passo da solo (anche con le sue cure) non è un percorso:
     sta in una diagnosi o fra le cose a sé (diario) */
  const ps = percorsiVeri(d);
  const conG = ps.map((p) => ({ p, ...gruppoDi(p, d) }));
  const di = (g: Gruppo) => conG.filter((x) => x.g === g).map((x) => x.p);
  const corso = di('corso'), continui = di('continuo'), fermi = di('fermo'), chiusi = di('chiuso');
  const aperti = [...corso, ...continui, ...fermi];
  const diag = diagnosiFuori(d, ps);
  const passate = d.condizioni.filter((x) => x.stato === 'risolto').sort((a, b) => ((a.risolta_il ?? '') < (b.risolta_il ?? '') ? 1 : -1));
  const aSe = coseASe(d);
  /* gli impegni che non stanno in nessun percorso: stanno nel «Calendario» e qui sotto */
  const dentro = new Set(ps.flatMap((p) => passiDi(p, d).aperti.map((x) => x.id)));
  const quando = (x: Impegno) => x.data ?? x.entro ?? '9999';
  const fuori = d.agenda.filter((x) => !x.fatto && !dentro.has(x.id)).sort((a, b) => (quando(a) < quando(b) ? -1 : 1));
  const anni = [...new Set(chiusi.map((p) => (d.statoPercorsi.conclusi.find((x) => x.radice_id === p.radice.id)?.concluso ?? p.al).slice(0, 4)))].sort().reverse();
  if (modo !== 'linee') return <><div className="leg-riga con-linee"><button type="button" className="tf-link ml-vista" onClick={() => scegli('linee')}>‹ Linee</button><Legenda c={c} /></div><div className="cammino-insieme"><Percorsi {...c} modo={modo} /></div></>;
  const sez = (t: string, n: number, cl: string, dx?: ReactNode) => <div className={`tf-sez gr-${cl}`}><span className="tf-lab">{t} · {n}</span>{dx}</div>;
  return (
    <>
    <div className="tf cammino">
      {!aperti.length && !diag.length && <section><div className="tf-sez ml-primo"><span className="tf-lab">Percorsi</span></div>
        <p className="empty">Nessun percorso aperto. Un percorso nasce quando un passo «nasce da» un altro: per esempio un esame prescritto da una visita.</p></section>}
      {corso.length > 0 && <section>{sez('In corso', corso.length, 'corso')}
        {corso.map((p) => <LineaMetro key={p.radice.id} p={p} c={c} apri={apri} />)}</section>}
      {continui.length > 0 && <section>{sez('Sempre aperti', continui.length, 'continuo')}
        {continui.map((p) => <LineaMetro key={p.radice.id} p={p} c={c} apri={apri} />)}</section>}
      {fermi.length > 0 && <section>{sez('Fermi · da guardare', fermi.length, 'fermo')}
        {fermi.map((p) => <LineaMetro key={p.radice.id} p={p} c={c} apri={apri} />)}</section>}
      {diag.length > 0 && <section>{sez('Diagnosi attive', diag.length, 'diagnosi')}
        {diag.map((x) => <CartaDiagnosi key={x.id} cond={x} c={c} />)}</section>}
      {/* 18/12/2026 (canvas RL7): le cose senza percorso hanno la loro linea tratteggiata, con «collega» su ognuna */}
      {aSe.length > 0 && <section className="gr-sciolti">{sez('Senza percorso', aSe.length, 'sciolti')}
        <p className="sc-perche">esami, visite e chiamate che non nascono da nient’altro: stanno qui finché non li colleghi</p>
        <div className="sc-linea">
          {aSe.slice(0, tuttiSciolti ? undefined : 5).map((e) => (
            <div key={e.id} className="sc-fermata" style={{ ['--c' as string]: TIPI_EVENTO[e.tipo]?.colore }}>
              <button type="button" className="sc-apri" onClick={() => c.vai('storia', e.id)}>
                <span className="sc-ico" aria-hidden="true">{TIPI_EVENTO[e.tipo]?.icona ?? '•'}</span>
                <span className="sc-t"><b>{e.tit || TIPI_EVENTO[e.tipo]?.eti}</b><small>{[cortoEv(e), e.dove].filter(Boolean).join(' · ')}</small></span></button>
              {c.puoScrivere && <button type="button" className="sc-collega" onClick={() => c.modifica('eventi', e.id)}>collega ›</button>}
            </div>))}
        </div>
        {aSe.length > 5 && !tuttiSciolti && <button type="button" className="tf-riga tf-fatti" onClick={() => setTuttiSciolti(true)}><span className="tf-t"><b>Mostra le altre {aSe.length - 5}</b></span><span className="tf-vai" aria-hidden="true">▾</span></button>}
      </section>}
      <section className="gr-raccolte">
        {chiusi.length > 0 && <>
          <button type="button" className="tf-riga tf-fatti" aria-expanded={aperta === 'chiusi'} onClick={() => setAperta(aperta === 'chiusi' ? null : 'chiusi')}>
            <span className="tf-ico" aria-hidden="true">✓</span><span className="tf-t"><b>Chiusi · {chiusi.length}</b>
              <small>{anni.map((a) => `${a}: ${chiusi.filter((p) => (d.statoPercorsi.conclusi.find((x) => x.radice_id === p.radice.id)?.concluso ?? p.al).startsWith(a)).length}`).join(' · ')} · si possono riaprire</small></span>
            <span className="tf-vai" aria-hidden="true">{aperta === 'chiusi' ? '▾' : '›'}</span></button>
          {aperta === 'chiusi' && anni.map((a) => <div key={a} className="gr-anno"><p className="tf-lab">{a}</p>
            {chiusi.filter((p) => (d.statoPercorsi.conclusi.find((x) => x.radice_id === p.radice.id)?.concluso ?? p.al).startsWith(a)).map((p) => <LineaMetro key={p.radice.id} p={p} c={c} apri={apri} spento />)}</div>)}
        </>}
        {passate.length > 0 && <>
          <button type="button" className="tf-riga tf-fatti" aria-expanded={aperta === 'passate'} onClick={() => setAperta(aperta === 'passate' ? null : 'passate')}>
            <span className="tf-ico" aria-hidden="true">⚕</span><span className="tf-t"><b>Diagnosi passate · {passate.length}</b>
              <small>{(() => { const piu = [...passate].sort((a, b) => b.volte.length - a.volte.length)[0]!; return `${piu.nome}${piu.volte.length ? ` · ${piu.volte.length + 1} volte` : ''}${piu.risolta_il ? ` · l’ultima ${mese(piu.risolta_il)}` : ''}`; })()}</small></span>
            <span className="tf-vai" aria-hidden="true">{aperta === 'passate' ? '▾' : '›'}</span></button>
          {aperta === 'passate' && passate.map((x) => (
            <button key={x.id} type="button" className="tf-riga gr-passata" onClick={() => c.vai('condizione', x.id)}>
              <span className="tf-ico" aria-hidden="true">{c.aree.icona(x.area)}</span>
              <span className="tf-t"><b>{x.nome}</b><small>{[x.volte.length ? `${x.volte.length + 1} volte` : null, x.risolta_il ? `passata ${ilGiorno(x.risolta_il)}` : 'passata'].filter(Boolean).join(' · ')}</small></span>
              <span className="tf-vai" aria-hidden="true">›</span></button>))}
        </>}
        <button type="button" className="tf-riga tf-fatti" onClick={() => c.vai('diario', 'sciolto')}>
          <span className="tf-ico" aria-hidden="true">📓</span><span className="tf-t"><b>Diario · {aSe.length} {aSe.length === 1 ? 'cosa' : 'cose'} a sé</b>
            <small>{aSe.length ? `per mese · l’ultima ${ilGiorno(aSe[0]!.data)}` : 'le cose che non stanno in un percorso o in una diagnosi'}</small></span><span className="tf-vai" aria-hidden="true">›</span></button>
      </section>
      {fuori.length > 0 && <section>
        <div className="tf-sez"><span className="tf-lab">Fuori dai percorsi · {fuori.length}</span></div>
        {fuori.slice(0, tuttiFuori ? undefined : 6).map((x) => <RigaImpegno key={x.id} s={x} c={c} />)}
        {fuori.length > 6 && !tuttiFuori && <button type="button" className="tf-riga tf-fatti" onClick={() => setTuttiFuori(true)}>
          <span className="tf-t"><b>Mostra gli altri {fuori.length - 6}</b></span><span className="tf-vai" aria-hidden="true">▾</span></button>}
      </section>}
    </div></>
  );
}

/** I percorsi veri: catene (più di un passo, o un passo con qualcosa in programma). */
/** Un percorso vero: più di un passo, un passo in attesa, o una visita con cure ancora in corso (13/12/2026: senza
 *  quest'ultima, una visita che ha prescritto una terapia spariva dai Percorsi e finiva nel Diario). */
export const conSeguito = (p: Percorso) => p.membri.length > 1 || p.attesa.length > 0 || cureInCorso(p).length > 0;
export const percorsiVeri = (d: Dati) => percorsi(d).filter(conSeguito);

/** Le diagnosi attive che non stanno già dentro un percorso (lì si vedono già): la sinusite di una telefonata. */
export function diagnosiFuori(d: Dati, ps: Percorso[] = percorsiVeri(d)) {
  const nei = new Set(ps.flatMap((p) => p.membri.map((m) => m.ev.id)));
  return d.condizioni.filter((x) => x.stato === 'attivo' && !x.referti.some((r) => nei.has(r)) && !(x.origine_id && nei.has(x.origine_id)));
}

/** Le cose a sé: passi che non sono in una catena né in una diagnosi. Dalla più recente. */
export function coseASe(d: Dati) {
  const ps = percorsi(d);
  const soli = new Set(ps.filter((p) => !conSeguito(p)).map((p) => p.radice.id));
  const inDiagnosi = new Set(d.condizioni.flatMap((x) => [...x.referti, ...(x.origine_id ? [x.origine_id] : [])]));
  return d.eventi.filter((e) => soli.has(e.id) && !inDiagnosi.has(e.id) && e.data <= oggiIso()).sort((a, b) => (a.data < b.data ? 1 : -1));
}

/** Una diagnosi attiva fuori dai percorsi: stessa scheda delle linee (testata, righe), senza rotaia. */
function CartaDiagnosi({ cond, c }: { cond: Condizione; c: Comuni }) {
  const { d } = c;
  const passi = d.eventi.filter((e) => cond.referti.includes(e.id) || e.id === cond.origine_id).sort((a, b) => (a.data < b.data ? 1 : -1));
  const ultimo = passi.find((e) => e.data <= oggiIso());
  const ids = new Set(passi.map((e) => e.id));
  const cure = d.farmaci.filter((f) => !f.sospeso && (!f.fine || f.fine >= oggiIso()) && (f.condizione_id === cond.id || (f.origine_id && ids.has(f.origine_id))));
  return (
    <div role="button" tabIndex={0} className="ml ml-diagnosi" style={{ ['--c' as string]: 'var(--diagnosi, #E58FA8)' }} onClick={() => c.vai('condizione', cond.id)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c.vai('condizione', cond.id); } }}>
      <span className="ml-banda">
        <span className="ml-area" aria-hidden="true">⚕</span>
        <span className="ml-tt"><b>{cond.nome}</b><small>{['diagnosi', cond.dal ? `dal ${lungo(cond.dal)}` : null, cond.volte.length ? `${cond.volte.length + 1}ª volta` : null].filter(Boolean).join(' · ')}</small></span>
        <span className="ml-chip diagnosi">Attiva</span>
      </span>
      <span className="ml-righe">
        {ultimo && <span className="ml-r fatto"><i aria-hidden="true">{TIPI_EVENTO[ultimo.tipo]?.icona ?? '✓'}</i><span><small>Ultimo</small><b>{ultimo.tit || TIPI_EVENTO[ultimo.tipo]?.eti}</b></span><em>{(ultimo.data_precisa === 'mese' ? mese(ultimo.data) : lungo(ultimo.data))}</em></span>}
        {cure.length > 0 && <span className="ml-r cura"><i aria-hidden="true">💊</i><span><small>In corso</small><NomiCure nomi={cure.map((f) => f.nome)} /></span>
          <em>{cure.every((f) => f.fine) ? `fino ${ilGiorno(cure.map((f) => f.fine!).sort().at(-1))}` : ''}</em></span>}
        {!ultimo && !cure.length && <span className="ml-r vuoto"><i aria-hidden="true">·</i><span><small>Dentro</small><b>niente ancora</b></span></span>}
      </span>
    </div>
  );
}

/** La pagina di un percorso: nome, linea verticale, «oggi», «＋ prossimo passo». */
export function PercorsoPagina({ c, radice, chiudi, nelPannello }: { c: Comuni; radice: string; chiudi: () => void; nelPannello?: boolean }) {
  const { d, vai, modifica, esegui, puoScrivere } = c;
  const ps = percorsi(d);
  const p = ps.find((x) => x.radice.id === radice);
  const [nome, setNome] = useState<string | null>(null);
  useEffect(() => { inCima(); }, [radice]);
  if (!p) return <div className="tf tf-pagina"><button type="button" className="tf-link" onClick={chiudi}>‹ Percorsi</button><p className="empty">Questo percorso non c'è più.</p></div>;
  const di = percorsoDi(ps);
  const { eventi, aperti } = passiDi(p, c.d);
  const dato = d.nomiPercorso.get(p.radice.id);
  const col = coloreDi(p, c);

  async function salva(ev: FormEvent) {
    ev.preventDefault();
    if (nome === null) return;
    await esegui(azioni.nomePercorso(d.profilo.id, p!.radice.id, nome.trim()));
    setNome(null);
  }
  const ultimo = eventi.at(-1);
  const detto = statoInParole(p, d), st = statoDi(p, d), chiusoIl = st.tipo === 'concluso' ? (st.concluso ?? '').slice(0, 10) : '';
  /* unioni ancora separabili in cui questo percorso è il tronco */
  const unioni = d.statoPercorsi.unioni.filter((u) => u.tronco_id === p.radice.id && u.separabile);
  const titoloDi = (id: string) => d.nomiPercorso.get(id) ?? d.eventi.find((e) => e.id === id)?.tit ?? '?';

  return (
    <div className="tf tf-pagina perc-pag" style={{ ['--c' as string]: col }}>
      {nelPannello ? (nome === null && <div className="pp-meta">
        {detto ? <span className={`perc-stato ${detto.cl}`}>{detto.t}</span> : <span />}
        <span className="pp-meta-az">
          {puoScrivere && <button type="button" className="tf-link" onClick={() => setNome(dato ?? '')}>✎ {dato ? 'nome' : 'dai un nome'}</button>}
          <button type="button" className="tf-link tf-grigio" onClick={() => vai('percorsi', 'vista:mappa')}>🗺 mappa</button>
        </span>
      </div>) : <>
        <div className="tf-pagina-testa">
        {!nelPannello && <button type="button" className="tf-link" onClick={chiudi}>‹ Percorsi</button>}
        <button type="button" className="tf-link tf-grigio" onClick={() => vai('percorsi', 'vista:mappa')}>sulla mappa</button>
      </div>
      <span className="tf-lab">Percorso · {eventi.length + aperti.length} passi · dal {corto(p.dal)}</span>
      {nome === null ? <>
        <h2 className="tf-titolo">{dato ?? p.radice.tit}</h2>
        {!dato && <p className="tf-nota" style={{ marginTop: 0 }}>senza nome: si presenta con il passo da cui parte</p>}
        {puoScrivere && <button type="button" className="tf-link" onClick={() => setNome(dato ?? '')}>✎ {dato ? 'cambia nome' : 'dai un nome'}</button>}
      </> : (
        <form onSubmit={salva} className="perc-nome">
          <label className="tf-lab" htmlFor="perc-nome">Nome del percorso (facoltativo)</label>
          <input id="perc-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={80} placeholder={`es. Spalla destra, Memoria — se vuoto: «${p.radice.tit}»`} autoFocus />
          <div className="perc-nome-az"><button className="mini primary">Salva</button><button type="button" className="mini" onClick={() => setNome(null)}>Annulla</button></div>
        </form>
      )}
      </>}
      {nelPannello && nome !== null && <form onSubmit={salva} className="perc-nome">
        <label className="tf-lab" htmlFor="perc-nome">Nome del percorso (facoltativo)</label>
        <input id="perc-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={80} placeholder={`es. Spalla destra, Memoria — se vuoto: «${p.radice.tit}»`} autoFocus />
        <div className="perc-nome-az"><button className="mini primary">Salva</button><button type="button" className="mini" onClick={() => setNome(null)}>Annulla</button></div>
      </form>}
      {!nelPannello && detto && <p className={`perc-stato ${detto.cl}`}>{detto.t}</p>}

      {(() => {
        /* in cima, sempre: cosa c'è da fare adesso e chi l'ha chiesto */
        const s = aperti[0];
        if (!s) return null;
        const m = prossimaMossa(s);
        const da = s.origine_id ? d.eventi.find((e) => e.id === s.origine_id) : undefined;
        return (
          <button type="button" className="bin-adesso" onClick={() => vai('agenda', s.id)}>
            <span className="tf-lab">Adesso</span>
            <b>{s.tit}</b>
            <small>{s.data ? `${ilEv(s)}` : s.entro ? `entro il ${corto(s.entro)}` : daFissare(s)}{da ? ` · chiesto ${da.tipo === 'visita' ? 'alla visita' : `da «${da.tit}»`} ${delEv(da)}` : ''}</small>
            {m && !m.titolo.startsWith('«') && <small className="bin-adesso-m">{m.titolo}</small>}
            <span className="tf-vai" aria-hidden="true">›</span>
          </button>
        );
      })()}
      <Binario p={p} c={c} legami={dividi(nodiDi(p, c.d).nodi)} />
      <DiarioElenco voci={diarioDi(p, c)} dal={p.dal} />
      {puoScrivere && <button type="button" className="tf-riga perc-piu" onClick={() => modifica('riunisci:' + p.radice.id, ultimo?.id ?? '')}>
        <span className="tf-ico" aria-hidden="true">＋</span><span className="tf-t"><b>Prossimo passo</b><small>una visita, un esame, «ho sentito il medico»…</small></span>
      </button>}

      {puoScrivere && <section className="perc-az">
        <span className="tf-lab">Il percorso</span>
        <button type="button" className="tf-riga" onClick={() => vai('percorsi', `collega:${p.radice.id}`)}>
          <span className="tf-ico" aria-hidden="true">⇄</span><span className="tf-t"><b>Collega a un altro percorso</b><small>sono lo stesso percorso, oppure hanno un passo in comune</small></span><span className="tf-vai" aria-hidden="true">›</span>
        </button>
        {unioni.map((u) => (
          <button key={u.id} type="button" className="tf-riga" onClick={() => {
            void chiedi('Separare di nuovo?', `«${titoloDi(u.ramo_id)}» torna un percorso a sé, com'era prima dell'unione.`, { si: 'Separa' }).then((ok) => { if (ok) void esegui(azioni.separaPercorsi(u.id)); });
          }}>
            <span className="tf-ico" aria-hidden="true">↶</span><span className="tf-t"><b>Separa di nuovo «{titoloDi(u.ramo_id)}»</b><small>unito il {corto(u.creato)}; si può separare per 30 giorni</small></span><span className="tf-vai" aria-hidden="true">›</span>
          </button>
        ))}
        {chiusoIl && <label className="tf-riga perc-fine"><span className="tf-ico" aria-hidden="true">📅</span><span className="tf-t"><b>Finito il</b><small>se è un altro giorno, cambialo qui</small></span>
          <input type="date" aria-label="Il giorno in cui è finito" key={chiusoIl} defaultValue={chiusoIl} max={oggiIso()} onBlur={(e) => { const il = e.target.value; if (il && il <= oggiIso() && il !== chiusoIl) void esegui(azioni.concludiPercorso(d.profilo.id, p.radice.id, true, il)); }} /></label>}
        {st.tipo === 'concluso'
          ? <button type="button" className="tf-riga" onClick={() => void esegui(azioni.concludiPercorso(d.profilo.id, p.radice.id, false))}>
              <span className="tf-ico" aria-hidden="true">↺</span><span className="tf-t"><b>Riapri il percorso</b><small>torna fra quelli aperti</small></span></button>
          : st.tipo === 'attesa' && <button type="button" className="tf-riga" onClick={() => void esegui(azioni.concludiPercorso(d.profilo.id, p.radice.id, true, finitoIl(p)))}>
              <span className="tf-ico" aria-hidden="true">✓</span><span className="tf-t"><b>Il percorso è concluso</b><small>finito {ilGiorno(finitoIl(p))}, con l'ultimo passo; si potrà riaprire</small></span></button>}
      </section>}
    </div>
  );
}

/**
 * «Collega a un altro percorso». Due casi diversi: sono lo stesso percorso (diventano uno solo,
 * in ordine di data: il percorso che comincia dopo nasce dall'ultimo passo dell'altro che viene
 * prima), oppure restano due ma hanno un passo in comune (quel passo nasce «anche» dall'altro).
 */
export function CollegaPercorso({ c, radice, chiudi }: { c: Comuni; radice: string; chiudi: () => void }) {
  const { d, vai, esegui, modifica } = c;
  const ps = percorsi(d).filter((x) => x.membri.length > 1 || x.attesa.length > 0 || x.ter.length > 0 || x.radice.id === radice);
  const p = ps.find((x) => x.radice.id === radice);
  const [altro, setAltro] = useState<string | null>(null);
  const [modo, setModo] = useState<'stesso' | 'comune' | null>(null);
  const [fase, setFase] = useState<'scegli' | 'avanti'>('scegli');
  const [nome, setNome] = useState<string>('');
  const [libero, setLibero] = useState('');
  const [errore, setErrore] = useState<string>();
  useEffect(() => { inCima(); }, [fase]);
  if (!p) return <div className="tf tf-pagina"><button type="button" className="tf-link" onClick={chiudi}>‹ indietro</button><p className="empty">Questo percorso non c'è più.</p></div>;
  const q = ps.find((x) => x.radice.id === altro);
  const titolo = (x: Percorso) => d.nomiPercorso.get(x.radice.id) ?? `${x.radice.tit} (senza nome)`;
  const testa = (
    <>
      {fase === 'avanti' && <div className="tf-pagina-testa"><button type="button" className="tf-link" onClick={() => setFase('scegli')}>‹ indietro</button></div>}
    </>
  );

  if (fase === 'scegli') {
    const altri = ps.filter((x) => x.radice.id !== radice);
    return (
      <div className="tf tf-pagina cp">
        {testa}
        <h2 className="tf-titolo">Collega a un altro percorso</h2>
        <p className="tf-nota" style={{ marginTop: 0 }}>«{titolo(p)}» · dal {corto(p.dal)}</p>
        <div className="tf-sez"><span className="tf-lab">1 · Con quale? Tocca la sua linea</span></div>
        {!altri.length && <p className="empty">Non ci sono altri percorsi.</p>}
        {altri.map((x) => <LineaMetro key={x.radice.id} p={x} c={c} apri={(id) => { setAltro(id); setErrore(undefined); }} scelto={altro === x.radice.id} />)}
        <div className="tf-sez"><span className="tf-lab">2 · Come sono legati?</span></div>
        <div className="cp-modi" role="radiogroup" aria-label="Come sono legati">
          <button type="button" role="radio" aria-checked={modo === 'stesso'} onClick={() => { setModo('stesso'); setErrore(undefined); }}>
            <i aria-hidden="true" /><span><b>Sono lo stesso percorso</b><small>Diventano uno solo, in ordine di data: per esempio una visita ortopedica e una fisiatrica per la stessa spalla.</small></span></button>
          <button type="button" role="radio" aria-checked={modo === 'comune'} onClick={() => { setModo('comune'); setErrore(undefined); }}>
            <i aria-hidden="true" /><span><b>Restano due, ma hanno un passo in comune</b><small>Per esempio un esame chiesto da tutti e due i medici, o un controllo dopo i risultati di entrambi.</small></span></button>
        </div>
        {errore && <p className="alrt" role="alert">{errore}</p>}
        <div className="cp-piede"><button type="button" className="primary" onClick={() => {
          /* mai un bottone muto: se manca qualcosa, lo dice */
          if (!altro || !modo) { setErrore(!altro && !modo ? 'Scegli il percorso da collegare (tocca la sua linea) e come sono legati.' : !altro ? 'Scegli il percorso da collegare: tocca la sua linea qui sopra.' : 'Scegli come sono legati.'); return; }
          setErrore(undefined);
          if (modo === 'stesso' && q) { const tronco = p.radice.data <= q.radice.data ? p : q; setNome(d.nomiPercorso.get(tronco.radice.id) ?? d.nomiPercorso.get((tronco === p ? q : p).radice.id) ?? ''); }
          setFase('avanti');
        }}>Avanti ›</button></div>
      </div>
    );
  }
  if (!q) return null;

  if (modo === 'stesso') {
    /* la stessa regola dell'API: il ramo (che comincia dopo) nasce dall'ultimo passo del tronco che non viene dopo */
    const [tronco, ramo] = p.radice.data <= q.radice.data ? [p, q] : [q, p];
    const attacco = [...tronco.membri].map((m) => m.ev).filter((e) => e.data <= ramo.radice.data).sort((a, b) => (a.data < b.data ? 1 : -1))[0] ?? tronco.radice;
    const passiT = [...tronco.membri].map((m) => m.ev).sort((a, b) => (a.data < b.data ? -1 : 1));
    const passiR = [...ramo.membri].map((m) => m.ev).sort((a, b) => (a.data < b.data ? -1 : 1));
    const dopo = [...passiT, ...passiR].sort((a, b) => (a.data < b.data ? -1 : 1));
    const nomi = [...new Set([d.nomiPercorso.get(tronco.radice.id), d.nomiPercorso.get(ramo.radice.id)].filter((x): x is string => Boolean(x)))];
    const Riga = ({ e, colore, nota }: { e: Evento; colore: string; nota?: string }) => (
      <div className="cp-p" style={{ ['--c' as string]: colore }}><i /><span><b>{e.tit}</b><small>{cortoEv(e)}{nota ? ` · ${nota}` : ''}</small></span></div>
    );
    async function unisci() {
      const finale = nome === '\u0000' ? libero.trim() : nome;
      await esegui(azioni.unisciPercorsi(d.profilo.id, tronco.radice.id, ramo.radice.id, finale));
      vai('percorso', tronco.radice.id);
    }
    return (
      <div className="tf tf-pagina cp">
        {testa}
        <h2 className="tf-titolo">Diventano un percorso solo</h2>
        <p className="tf-nota" style={{ marginTop: 0 }}>Si uniscono in ordine di data: «{titolo(ramo)}» continua da «{attacco.tit}» {delEv(attacco)}.</p>
        <div className="cp-prima"><span className="tf-lab">Prima</span><span className="tf-lab">Dopo</span></div>
        <div className="cp-col">
          <div>{passiT.map((e) => <Riga key={e.id} e={e} colore={coloreDi(tronco, c)} />)}<hr />{passiR.map((e) => <Riga key={e.id} e={e} colore={coloreDi(ramo, c)} />)}</div>
          <div>{dopo.map((e) => <Riga key={e.id} e={e} colore={coloreDi(tronco, c)} nota={e.id === ramo.radice.id ? `nasce da «${attacco.tit}»` : undefined} />)}</div>
        </div>
        <div className="tf-sez"><span className="tf-lab">Che nome tiene?</span></div>
        <div className="cp-modi" role="radiogroup" aria-label="Nome">
          {nomi.map((n) => <button key={n} type="button" role="radio" aria-checked={nome === n} onClick={() => setNome(n)}><i aria-hidden="true" /><span><b>{n}</b></span></button>)}
          <button type="button" role="radio" aria-checked={nome === ''} onClick={() => setNome('')}><i aria-hidden="true" /><span><b>Senza nome</b><small>si presenta con «{tronco.radice.tit}»</small></span></button>
          <button type="button" role="radio" aria-checked={nome === '\u0000'} onClick={() => setNome('\u0000')}><i aria-hidden="true" /><span><b>Un altro nome…</b></span></button>
          {nome === '\u0000' && <input value={libero} onChange={(e) => setLibero(e.target.value)} maxLength={80} placeholder="es. Spalla destra" autoFocus />}
        </div>
        <p className="tf-nota">Si può annullare: «Separa di nuovo» resta nella pagina del percorso per 30 giorni.</p>
        <div className="cp-piede"><button type="button" className="primary" onClick={() => void unisci()}>Unisci i due percorsi</button></div>
      </div>
    );
  }

  /* un passo in comune: uno già registrato (nasce «anche» dall'altro percorso) o uno nuovo */
  const ultimoPrima = (x: Percorso, data: string | null) => [...x.membri].map((m) => m.ev).filter((e) => !data || e.data <= data).sort((a, b) => (a.data < b.data ? 1 : -1))[0];
  const candidati: { cosa: 'evento' | 'impegno'; id: string; tit: string; data: string | null; di: Percorso; anche: string[] }[] = [
    ...[p, q].flatMap((x) => [...x.membri].map((m) => ({ cosa: 'evento' as const, id: m.ev.id, tit: m.ev.tit, data: m.ev.data, di: x, anche: m.ev.anche_da }))),
    ...[p, q].flatMap((x) => passiDi(x, d).aperti.map((s) => ({ cosa: 'impegno' as const, id: s.id, tit: s.tit, data: s.data ?? null, di: x, anche: s.anche_da }))),
  ].sort((a, b) => ((a.data ?? '9999') < (b.data ?? '9999') ? 1 : -1));
  async function comune(x: (typeof candidati)[number]) {
    const altroP = x.di.radice.id === p!.radice.id ? q! : p!;
    const da = ultimoPrima(altroP, x.data);
    if (!da) { setErrore(`«${titolo(altroP)}» comincia dopo «${x.tit}»: non può esserne l'origine.`); return; }
    await esegui(azioni.modifica(x.cosa === 'evento' ? 'eventi' : 'agenda', x.id, { anche_da: [...new Set([...x.anche, da.id])] }));
    vai('percorso', p!.radice.id);
  }
  return (
    <div className="tf tf-pagina cp">
      {testa}
      <h2 className="tf-titolo">Quale passo hanno in comune?</h2>
      <p className="tf-nota" style={{ marginTop: 0 }}>Il passo resterà dov'è e comparirà anche nell'altro percorso.</p>
      {errore && <p className="alrt" role="alert">{errore}</p>}
      <button type="button" className="tf-riga cp-nuovo" onClick={() => {
        const a = ultimoPrima(p, null), b = ultimoPrima(q, null);
        modifica('riunisci:', [a?.id, b?.id].filter(Boolean).join(','));
      }}>
        <span className="tf-ico" aria-hidden="true">＋</span><span className="tf-t"><b>Un passo nuovo</b><small>nasce da tutti e due: una visita, un esame, «ho sentito il medico»…</small></span><span className="tf-vai" aria-hidden="true">›</span>
      </button>
      <div className="tf-sez"><span className="tf-lab">Oppure un passo che c'è già</span></div>
      {candidati.map((x) => (
        <button key={x.id} type="button" className="tf-riga" style={{ ['--c' as string]: coloreDi(x.di, c) }} onClick={() => void comune(x)}>
          {x.data ? <Data iso={x.data} /> : <span className="tf-ico" aria-hidden="true">📅</span>}
          <span className="tf-t"><b>{x.tit}</b><small>{x.cosa === 'impegno' ? 'da fare · ' : ''}in «{titolo(x.di)}»</small></span>
          <span className="tf-vai" aria-hidden="true">›</span>
        </button>
      ))}
    </div>
  );
}

/** Che cosa vogliono dire colori, icone e segni delle Linee e della Mappa: un link piccolo, un foglio dal basso. */
function Legenda({ c }: { c: Comuni }) {
  const [aperta, setAperta] = useState(false);
  /* solo le aree che compaiono davvero nei percorsi */
  const usate = new Set([...c.d.eventi, ...c.d.agenda].flatMap((x) => x.aree.slice(0, 1)));
  const aree = c.aree.tutte.filter((a) => usate.has(a.id));
  const tipo = (t: string) => TIPI_EVENTO[t]?.colore ?? 'var(--ink-3)';
  const area0 = aree[0];
  return (
    <>
      <button type="button" className="leg-btn" onClick={() => setAperta(true)} aria-haspopup="dialog">ⓘ legenda</button>
      {aperta && <FoglioBasso titolo="Come si legge" chiudi={() => setAperta(false)}>
        <div className="leg">
          <h4>Il riquadro</h4>
          <div className="leg-r"><span className="leg-banda" style={{ ['--c' as string]: area0 ? c.aree.colore(area0.id) : 'var(--visita)' }}>{area0 ? c.aree.icona(area0.id) : '🧭'}</span>
            <span>La <b>banda in alto</b> ha il colore dell'area del percorso, con la sua icona. Ogni percorso ha sempre lo stesso colore, anche nella Mappa.</span></div>

          <h4>Lo stato, a destra della banda</h4>
          <div className="leg-r"><span className="ml-chip ok">In corso</span><span>c'è un prossimo passo e niente è in ritardo</span></div>
          <div className="leg-r"><span className="ml-chip esito">Aspetta un esito</span><span>un esame è fatto, il risultato non è ancora arrivato</span></div>
          <div className="leg-r"><span className="ml-chip attesa">⏳ In attesa</span><span>fermo finché non fai qualcosa (impegnativa, prenotazione…)</span></div>
          <div className="leg-r"><span className="ml-chip tardi">In ritardo</span><span>il prossimo passo doveva già esserci</span></div>
          <div className="leg-r"><span className="ml-chip chiuso">Concluso</span><span>chiuso da te; si può riaprire</span></div>

          <h4>Le righe in fondo</h4>
          <div className="leg-r"><span className="ml-r fatto leg-ico-r"><i>✓</i></span><span><b>Ultimo</b>: l'ultima cosa fatta, con la data</span></div>
          <div className="leg-r"><span className="ml-r prossimo leg-ico-r"><i>→</i></span><span><b>Prossimo</b>: la prossima cosa da fare, con la data e fra quanto</span></div>
          <div className="leg-r"><span className="ml-r prossimo tardi leg-ico-r"><i>!</i></span><span>il prossimo passo è <b>in ritardo</b>: la riga diventa rossa</span></div>
          <div className="leg-r"><span className="ml-esito-t">📄</span><span><b>Esito da ricevere</b>: tratteggiato finché aspetti, pieno se è in ritardo</span></div>
          <div className="leg-r"><span className="leg-ico leg-inc">⇄</span><span>il percorso <b>incrocia</b> un altro: hanno un passo in comune</span></div>

          <h4>La linea</h4>
          <div className="leg-r"><span className="leg-linea"><i style={{ ['--s' as string]: tipo('visita') }} /><u /><i style={{ ['--s' as string]: tipo('esame') }} /><u className="f" /><i className="ora" /></span>
            <span>a sinistra il passato (linea piena), a destra il futuro (tratteggiata)</span></div>
          <div className="leg-r"><i className="leg-f" style={{ ['--s' as string]: tipo('visita') }} /><span>passo fatto; il bordo dice che cos'è: <b style={{ color: tipo('visita') }}>visita</b>, <b style={{ color: tipo('esame') }}>esame</b>, <b style={{ color: tipo('imaging') }}>immagine</b></span></div>
          <div className="leg-r"><i className="leg-f v" style={{ ['--s' as string]: tipo('visita') }} /><span>passo da fare (bordo tratteggiato)</span></div>
          <div className="leg-r"><i className="leg-f ora" /><span>il prossimo passo (giallo; rosso se è in ritardo)</span></div>
          <div className="leg-r"><span className="leg-ico leg-oggi">OGGI</span><span>la riga di oggi</span></div>
          <div className="leg-r"><span className="leg-ico">👆</span><span>tocca una fermata per vedere cos'è; tocca il riquadro per aprire il percorso</span></div>

          {aree.length > 0 && <><h4>L'icona nella fermata: l'area</h4>
            <div className="leg-aree">{aree.map((a) => <span key={a.id} className="leg-r"><span className="leg-banda piccola" style={{ ['--c' as string]: c.aree.colore(a.id) }}>{c.aree.icona(a.id)}</span><span>{a.nome}</span></span>)}</div></>}
        </div>
      </FoglioBasso>}
    </>
  );
}

/** 18/12/2026 (appunto di Francesco): le cure in corso di un percorso, due in vista e le altre dietro «e altre N», che si apre e si richiude. */
function NomiCure({ nomi }: { nomi: string[] }) {
  const [tutte, setTutte] = useState(false);
  if (nomi.length <= 2) return <b>{nomi.join(', ')}</b>;
  return <b>{(tutte ? nomi : nomi.slice(0, 2)).join(', ')}{' '}
    <button type="button" className="ml-altre" aria-expanded={tutte} onClick={(e) => { e.stopPropagation(); setTutte(!tutte); }}>{tutte ? 'chiudi ▴' : `e altre ${nomi.length - 2} ▾`}</button></b>;
}
