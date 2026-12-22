/*
 * Percorsi di cura (vecchia app: _percorsi, vistaPercorsi): ogni percorso parte
 * da un evento senza origine e raccoglie cio' che ne è derivato tramite
 * «nasce da», più gli impegni prescritti, le condizioni emerse e le terapie
 * avviate. Protetto dai giri (A nasce da B che nasce da A) e dalla profondita'.
 */
import { guardatoDa, ospite } from './legami';
import { staSotto } from './racconto';
import { PassoEsito, esitoAtteso } from './Esito';
import { statoDi, statoInParole } from './Cammino';
import { Punti } from './Passaggi';
import { useEffect, useRef, useState } from 'react';
import { prossimaMossa } from './Passaggi';
import { iconaFermata } from './fermata';
import { ICONE_MODALITA, NOMI_MODALITA, type Condizione, type Evento, type Farmaco, type Impegno, type Seduta, type Terapia } from '@quadro/shared';
import { TIPI_EVENTO, corto, oggiIso, cortoEv, daFissare } from './comuni';
import type { Comuni } from './Quadro';
import type { Dati } from './dati';

export type Percorso = { radice: Evento; membri: { ev: Evento; liv: number }[]; attesa: Impegno[]; cond: Condizione[]; ter: { f: Farmaco; tipo: 'avvio' | 'variazione'; testo: string }[]; dal: string; al: string };

/* Albero a cascata: ogni nodo sta sotto cio' da cui è nato. Impegni in attesa, terapie e condizioni
   si attaccano al passo che li ha generati. Gli «incroci» sono i collegamenti manuali fra eventi. */
export type Nodo =
  | { k: string; tipo: 'evento'; ev: Evento; figli: Nodo[]; ospite?: boolean }
  | { k: string; tipo: 'impegno'; s: Impegno; figli: Nodo[]; ospite?: boolean }
  | { k: string; tipo: 'terapia'; f: Farmaco; come: 'avvio' | 'variazione'; testo: string; figli: Nodo[];
      /** 13/12/2026: le cure decise nella stessa visita stanno in UNA fermata; i cambi di dose dentro la loro medicina */
      cure?: { f: Farmaco; come: 'avvio' | 'variazione'; testo: string }[] }
  /** 0060: una seduta solo prevista: non è ancora fra le cose da fare, sulla linea è tratteggiata */
  | { k: string; tipo: 'prevista'; t: Terapia; s: Seduta; figli: Nodo[] }
  | { k: string; tipo: 'condizione'; c: Condizione; figli: Nodo[] };

const perId = (d: Dati) => new Map(d.eventi.map((e) => [e.id, e]));

export function albero(d: Dati, radice: Evento): Nodo {
  const figliEv = new Map<string, Evento[]>();
  const per = perId(d);
  d.eventi.forEach((e) => { const su = staSotto(e, per); if (su) figliEv.set(su, [...(figliEv.get(su) ?? []), e]); });
  const visti = new Set<string>();
  const nodo = (ev: Evento, liv: number): Nodo => {
    visti.add(ev.id);
    const figli: Nodo[] = [];
    if (liv < 12) {
      for (const f of [...(figliEv.get(ev.id) ?? [])].sort((a, b) => (a.data < b.data ? -1 : 1))) if (!visti.has(f.id)) figli.push(nodo(f, liv + 1));
    }
    d.agenda.filter((s) => !s.evento_id && !s.fatto && staSotto(s, per) === ev.id).forEach((s) => figli.push({ k: 's' + s.id, tipo: 'impegno', s, figli: [] }));
    const cure: { f: Farmaco; come: 'avvio' | 'variazione'; testo: string }[] = [];
    d.farmaci.forEach((f) => {
      if (f.origine_id === ev.id) cure.push({ f, come: 'avvio', testo: [f.dose, f.freq].filter(Boolean).join(' ') });
      /* un cambio di dose della stessa visita, per una medicina che nasce qui, sta dentro la medicina: non è un'altra cura */
      else if (f.fasi.some((fa) => fa.origine_id === ev.id)) { const fa = f.fasi.find((x) => x.origine_id === ev.id)!; cure.push({ f, come: 'variazione', testo: [fa.dose, fa.freq].filter(Boolean).join(' ') }); }
    });
    if (cure.length) figli.push({ k: cure.length === 1 ? `f${cure[0]!.f.id}${cure[0]!.come === 'variazione' ? `:${ev.id}` : ''}` : 'cure' + ev.id, tipo: 'terapia', ...cure[0]!, cure, figli: [] });
    d.condizioni.filter((c) => c.origine_id === ev.id).forEach((c) => figli.push({ k: 'c' + c.id, tipo: 'condizione', c, figli: [] }));
    return { k: 'e' + ev.id, tipo: 'evento', ev, figli };
  };
  const r = nodo(radice, 0);
  /* i passi in comune con altri percorsi («ospiti»): stanno nel loro percorso ma nascono «anche» da un
     passo di questo; compaiono qui come fermata, attaccati all'ultimo passo di qui da cui nascono */
  const qui = new Map<string, Nodo>();
  const giro = (n: Nodo) => { if (n.tipo === 'evento') qui.set(n.ev.id, n); if (n.tipo === 'impegno') qui.set('s' + n.s.id, n); n.figli.forEach(giro); };
  giro(r);
  const attacca = (anche: string[], nuovo: Nodo, id: string) => {
    const ancore = (anche.some((x) => qui.has(x)) ? anche : guardatoDa(d, id)).map((id) => qui.get(id)).filter((n): n is Extract<Nodo, { tipo: 'evento' }> => n?.tipo === 'evento')
      .sort((a, b) => (a.ev.data < b.ev.data ? 1 : -1));
    ancore[0]?.figli.push(nuovo);
  };
  for (const e of d.eventi) if (!qui.has(e.id) && ospite(e, qui, d)) attacca(e.anche_da, { k: 'o' + e.id, tipo: 'evento', ev: e, figli: [], ospite: true }, e.id);
  for (const x of d.agenda) if (!x.fatto && !x.evento_id && !qui.has('s' + x.id) && ospite(x, qui, d)) attacca(x.anche_da, { k: 'os' + x.id, tipo: 'impegno', s: x, figli: [], ospite: true }, x.id);
  return r;
}

export function percorsi(d: Dati): Percorso[] {
  const per = new Map(d.eventi.map((e) => [e.id, e]));
  const figli = new Map<string, Evento[]>();
  const suDi = new Map(d.eventi.map((e) => [e.id, staSotto(e, per)]));
  d.eventi.forEach((e) => { const su = suDi.get(e.id); if (su && per.has(su)) figli.set(su, [...(figli.get(su) ?? []), e]); });
  // radici: senza origine; in un giro senza ingresso si parte dal più vecchio, così nessun evento si perde
  const radici = d.eventi.filter((e) => { const su = suDi.get(e.id); return !su || !per.has(su); });
  const visti = new Set<string>();
  const costruisci = (r: Evento): Percorso => {
    const membri: Percorso['membri'] = [];
    const raccogli = (ev: Evento, liv: number) => {
      if (visti.has(ev.id) || liv > 12) return;
      visti.add(ev.id);
      membri.push({ ev, liv });
      [...(figli.get(ev.id) ?? [])].sort((a, b) => (a.data < b.data ? -1 : 1)).forEach((f) => raccogli(f, liv + 1));
    };
    raccogli(r, 0);
    const ids = new Set(membri.map((m) => m.ev.id));
    const ter: Percorso['ter'] = [];
    d.farmaci.forEach((f) => {
      if (f.origine_id && ids.has(f.origine_id)) ter.push({ f, tipo: 'avvio', testo: [f.dose, f.freq].filter(Boolean).join(' ') });
      f.fasi.forEach((fa) => { if (fa.origine_id && ids.has(fa.origine_id)) ter.push({ f, tipo: 'variazione', testo: [fa.dose, fa.freq].filter(Boolean).join(' ') }); });
    });
    const date = membri.map((m) => m.ev.data).sort();
    return {
      radice: r, membri, ter, dal: date[0] ?? '', al: date.at(-1) ?? '',
      attesa: d.agenda.filter((s) => { const su = staSotto(s, per); return su !== null && ids.has(su) && !s.evento_id && !s.fatto; }),
      cond: d.condizioni.filter((p) => p.origine_id && ids.has(p.origine_id)),
    };
  };
  const out = radici.map(costruisci);
  for (const e of [...d.eventi].sort((a, b) => (a.data < b.data ? -1 : 1))) if (!visti.has(e.id)) out.push(costruisci(e));
  return out.sort((a, b) => (a.al < b.al ? 1 : -1));
}

/* Vista dei percorsi: «cascata» (schede annidate, per il telefono) o «metro» (linee con fermate e
   diramazioni, per lo schermo largo). Si parte da quella adatta allo schermo; l'interruttore la cambia. */
export type VistaP = 'cascata' | 'metro';
const VISTA_P = 'quadro-vista-percorsi';

/** La vista d'insieme: tutti i percorsi a schede (cascata) o a linee della metro (con gli incroci). */
/** Lo stato in parole, per le testate di schede e mappa. */
function testoStato(p: Percorso, d: Dati, daFare: number): string {
  if (daFare) return `${daFare} da fare`;
  return (statoInParole(p, d)?.t ?? 'in corso');
}

export function Percorsi(c: Comuni & { modo?: VistaP }) {
  const { d, modifica, puoScrivere, modo } = c;
  const [vistaP, setVista] = useState<VistaP>(() => {
    try { const v = localStorage.getItem(VISTA_P); if (v === 'cascata' || v === 'metro') return v; } catch { /* nessuna preferenza */ }
    return window.innerWidth >= 900 ? 'metro' : 'cascata';
  });
  /* chi la mette in pagina può decidere il modo (la scheda «Percorsi» ha un interruttore suo) */
  const vista = modo ?? vistaP;
  const scegli = (v: VistaP) => { setVista(v); try { localStorage.setItem(VISTA_P, v); } catch { /* solo in memoria */ } };
  const [aperto, setAperto] = useState<string | null>(null);
  const ps = percorsi(d);
  const tutti0 = ps.filter((p) => p.membri.length > 1 || p.attesa.length || p.ter.length);
  /* come nelle linee: i conclusi (chiusi da chi segue) in fondo, a parte */
  const multi = tutti0.filter((p) => statoDi(p, d).tipo !== 'concluso');
  const conclusi = tutti0.filter((p) => statoDi(p, d).tipo === 'concluso');
  const [vediConclusi, setVediConclusi] = useState(false);
  const soli = ps.filter((p) => !tutti0.includes(p));
  const prima = multi[0]?.radice.id ?? null;
  return (
    <>
      {!modo && <div className="vista-scelta" role="tablist" aria-label="Come vedere i percorsi">
        <button role="tab" aria-selected={vista === 'cascata'} onClick={() => scegli('cascata')}>🗂 Schede</button>
        <button role="tab" aria-selected={vista === 'metro'} onClick={() => scegli('metro')}>🚇 Linee</button>
      </div>}
      {!multi.length && <p className="empty">Nessun percorso ancora. Apri un referto e imposta «nasce da», oppure da una visita usa «＋ cosa ha prescritto».</p>}
      {vista === 'metro'
        ? multi.map((p) => <Metro key={p.radice.id} p={p} c={c} />)
        : multi.map((p) => <Cascata key={p.radice.id} p={p} c={c} aperto={(aperto ?? prima) === p.radice.id} gira={() => setAperto((aperto ?? prima) === p.radice.id ? '' : p.radice.id)} />)}
      {conclusi.length > 0 && <>
        <button type="button" className="tf-riga tf-fatti conclusi-btn" aria-expanded={vediConclusi} onClick={() => setVediConclusi(!vediConclusi)}>
          <span className="tf-ico" aria-hidden="true">✓</span><span className="tf-t"><b>Conclusi · {conclusi.length}</b><small>chiusi da te; si possono riaprire</small></span><span className="tf-vai" aria-hidden="true">{vediConclusi ? '▾' : '›'}</span>
        </button>
        {vediConclusi && (vista === 'metro'
          ? conclusi.map((p) => <Metro key={p.radice.id} p={p} c={c} />)
          : conclusi.map((p) => <Cascata key={p.radice.id} p={p} c={c} aperto={aperto === p.radice.id} gira={() => setAperto(aperto === p.radice.id ? '' : p.radice.id)} />))}
      </>}
      {soli.length > 0 && <>
        <p className="lead" style={{ marginTop: 22 }}>Eventi non ancora in un percorso ({soli.length})</p>
        <div className="box" style={{ padding: 0, overflow: 'hidden' }}><div className="righe" style={{ padding: 0 }}>
          {soli.map((p) => (
            <div key={p.radice.id} className="r" style={{ padding: '9px 14px' }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: TIPI_EVENTO[p.radice.tipo]?.colore, flex: 'none' }} />
              <span className="w" style={{ fontSize: 12, minWidth: 74 }}>{cortoEv(p.radice)}</span>
              <span className="m">{p.radice.tit}</span>
              {puoScrivere && <button className="mini" onClick={() => modifica('eventi', p.radice.id)}>collega</button>}
            </div>
          ))}
        </div></div>
      </>}
    </>
  );
}

/* ------------------------------------------------------------ comuni alle due viste */
/** Il nome del percorso, se gliel'hanno dato; altrimenti il titolo del passo da cui parte. */
export function nomeDi(p: Percorso, d: Dati): string { return d.nomiPercorso.get(p.radice.id) ?? p.radice.tit; }
/** Il percorso (la sua radice) di ogni evento. */
export function percorsoDi(ps: Percorso[]): Map<string, Percorso> {
  const m = new Map<string, Percorso>();
  for (const p of ps) for (const x of p.membri) m.set(x.ev.id, p);
  return m;
}
export function coloreDi(p: Percorso, c: Comuni): string {
  const a = p.radice.aree[0];
  return a ? c.aree.colore(a) : TIPI_EVENTO[p.radice.tipo]?.colore ?? 'var(--ink-3)';
}
export function iconaDi(p: Percorso, c: Comuni): string {
  const a = p.radice.aree[0];
  return a ? c.aree.icona(a) : TIPI_EVENTO[p.radice.tipo]?.icona ?? '•';
}
/** Il nome del percorso a cui appartiene un passo in comune (quello del suo «nasce da» principale). */
const mioDi = (id: string, c: Comuni) => percorsoDi(percorsi(c.d)).get(id)?.radice.id ?? '';
/** Per un passo di questo percorso: gli altri percorsi da cui nasce «anche» (passo in comune). */
function anchePercorsi(anche: string[], mio: string, c: Comuni): string[] {
  const di = percorsoDi(percorsi(c.d));
  return [...new Set(anche.map((id) => di.get(id)).filter((q): q is Percorso => Boolean(q && q.radice.id !== mio)).map((q) => nomeDi(q, c.d)))];
}
function inComune(id: string, origine: string | null, c: Comuni): string {
  const di = percorsoDi(percorsi(c.d));
  const q = di.get(id) ?? (origine ? di.get(origine) : undefined);
  return q ? nomeDi(q, c.d) : 'un altro percorso';
}

/** La fermata di un passo; `zona` è l'area del percorso (vedi fermata.ts). */
export function iconaNodo(n: Nodo, c: Comuni, zona: string | undefined): string {
  return n.tipo === 'evento' ? iconaFermata(n.ev, zona, c.aree.icona) : n.tipo === 'impegno' ? iconaFermata(n.s, zona, c.aree.icona) : '•';
}
/* passi = eventi e impegni (fatti o da fare); il resto sono etichette */
export function passi(n: Nodo): Nodo[] { return n.figli.filter((f) => f.tipo === 'evento' || f.tipo === 'impegno'); }
export function tutti(n: Nodo): Nodo[] { return passi(n).flatMap((f) => [f, ...tutti(f)]); }
export function stato(p: Percorso, n: Nodo) {
  const lista = [n, ...tutti(n)];
  const daFare = lista.filter((x) => x.tipo === 'impegno').length;
  return { totale: lista.length, daFare, fatti: lista.length - daFare };
}
export function mossaDi(n: Nodo): { s: Impegno; testo: string } | null {
  for (const x of [n, ...tutti(n)]) if (x.tipo === 'impegno') { const m = prossimaMossa(x.s); if (m) return { s: x.s, testo: m.titolo }; }
  return null;
}

/* ------------------------------------------------------------ cascata (telefono) */
function Cascata({ p, c, aperto, gira }: { p: Percorso; c: Comuni; aperto: boolean; gira: () => void }) {
  const col = coloreDi(p, c);
  const radice = albero(c.d, p.radice);
  const st = stato(p, radice);
  const m = mossaDi(radice);
  const cond = p.cond.map((x) => x.nome);
  return (
    <div className={`casc${aperto ? ' on' : ''}`} style={{ ['--c' as string]: col }}>
      <button className="casc-testa" onClick={gira} aria-expanded={aperto}>
        <span className="casc-ico">{iconaDi(p, c)}</span>
        <span className="casc-t">
          <b>{nomeDi(p, c.d)}</b>
          <small>dal {corto(p.dal)} · {st.totale} {st.totale === 1 ? 'passo' : 'passi'} · {testoStato(p, c.d, st.daFare)}{cond.length > 0 && ` · ⚕ ${cond.join(', ')}`}</small>
          <span className="casc-barra"><i style={{ width: `${Math.round((st.fatti / st.totale) * 100)}%` }} /></span>
        </span>
        <span className="casc-giu" aria-hidden="true">{aperto ? '▲' : '▼'}</span>
      </button>
      {aperto && <div className="casc-corpo">
        <Passo n={radice} c={c} zona={p.radice.aree[0]} primo />
        <Seguiti n={radice} c={c} zona={p.radice.aree[0]} />
        {m && <button className="casc-mossa" onClick={() => c.vai('agenda', m.s.id)}><b>Prossimo passo:</b> {m.testo}</button>}
        <button className="riunisci-btn" onClick={() => c.vai('percorso', p.radice.id)}>Apri il percorso ›</button>
      </div>}
    </div>
  );
}

/** I passi di un percorso come nelle Schede (annidati), per la pagina del percorso. */
export function PassiAnnidati({ p, c }: { p: Percorso; c: Comuni }) {
  const radice = albero(c.d, p.radice), zona = p.radice.aree[0];
  return <div className="casc-corpo casc-pag"><Passo n={radice} c={c} zona={zona} primo /><Seguiti n={radice} c={c} zona={zona} /></div>;
}

function Seguiti({ n, c, zona }: { n: Nodo; c: Comuni; zona: string | undefined }) {
  const figli = passi(n);
  const [aperto, setAperto] = useState(true);
  if (!figli.length) return null;
  const eti = n.tipo === 'evento' && n.ev.tipo === 'visita' ? 'ha prescritto' : 'poi';
  return (
    <div className="casc-ramo">
      <button className="casc-grp" onClick={() => setAperto(!aperto)} aria-expanded={aperto}>↳ {eti} <i>{figli.length}</i> <span>{aperto ? '▾' : '▸'}</span></button>
      {aperto && <div className="casc-rami">{figli.map((f) => <div key={f.k}><Passo n={f} c={c} zona={zona} /><Seguiti n={f} c={c} zona={zona} /></div>)}</div>}
    </div>
  );
}

function Passo({ n, c, zona, primo = false }: { n: Nodo; c: Comuni; zona: string | undefined; primo?: boolean }) {
  const { d, vai } = c;
  const etichette = n.figli.filter((f) => f.tipo === 'terapia' || f.tipo === 'condizione');
  const extra = etichette.map((f) => f.tipo === 'terapia'
    ? <span key={f.k} className="casc-et ter">💊 {f.come === 'avvio' ? 'avvia' : 'cambia'} {f.f.nome}</span>
    : f.tipo === 'condizione' ? <span key={f.k} className="casc-et cond">⚕ {f.c.nome}</span> : null);
  if (n.tipo === 'evento') {
    const ev = n.ev, t = TIPI_EVENTO[ev.tipo];
    const valori = d.misure.filter((m) => m.evento_id === ev.id).length;
    const docs = d.documenti.filter((x) => x.evento_id === ev.id).length;
    const att = esitoAtteso(ev, d);
    return (<>
      <button className={`casc-st${primo ? ' primo' : ''}`} style={{ ['--t' as string]: t?.colore }} onClick={() => vai('storia', ev.id)}>
        <span className="casc-pin" aria-hidden="true">{iconaNodo(n, c, zona)}</span>
        <span className="q"><b>{t?.eti}</b>{ICONE_MODALITA[ev.modalita] && ` ${NOMI_MODALITA[ev.modalita]}`} · {cortoEv(ev)}{ev.dove && ` · ${ev.dove}`}</span>
        <span className="tt">{ICONE_MODALITA[ev.modalita] && `${ICONE_MODALITA[ev.modalita]} `}{ev.tit}</span>
        {n.ospite ? <span className="casc-anche comune">⇄ in comune con «{inComune(ev.id, ev.origine_id, c)}»</span>
          : anchePercorsi(ev.anche_da, mioDi(ev.id, c), c).length > 0 ? <span className="casc-anche comune">⇄ in comune con {anchePercorsi(ev.anche_da, mioDi(ev.id, c), c).map((x) => `«${x}»`).join(', ')}</span>
          : ev.anche_da.length > 0 && <span className="casc-anche">⤚ nasce anche da {ev.anche_da.map((id) => d.eventi.find((x) => x.id === id)?.tit).filter(Boolean).join(', ')}</span>}
        {(valori > 0 || docs > 0 || extra.length > 0) && <span className="ee">{docs > 0 && <span className="casc-et">📎 {docs}</span>}{valori > 0 && <span className="casc-et">📊 {valori} valori</span>}{extra}</span>}
      </button>
      {att && <div className="esito-sotto"><PassoEsito a={att} c={c} /></div>}
    </>);
  }
  if (n.tipo === 'impegno') {
    const s = n.s, t = TIPI_EVENTO[s.tipo];
    return (
      <button className="casc-st fut" style={{ ['--t' as string]: t?.colore ?? 'var(--terapia)' }} onClick={() => vai('agenda', s.id)}>
        <span className="casc-pin" aria-hidden="true">{iconaNodo(n, c, zona)}</span>
        <span className="q"><b>{t?.eti ?? 'Impegno'}</b> · {s.data ? cortoEv(s) : s.entro ? `entro ${corto(s.entro)}` : daFissare(s)}{s.priorita && ` · priorità ${s.priorita}`}</span>
        <span className="tt">{s.tit}</span>
        {n.ospite ? <span className="casc-anche comune">⇄ in comune con «{inComune(s.id, s.origine_id, c)}»</span>
          : s.anche_da.length > 0 && <span className="casc-anche">⤚ nasce anche da {s.anche_da.map((id) => d.eventi.find((x) => x.id === id)?.tit).filter(Boolean).join(', ')}</span>}
        <span className="ee"><Punti s={s} /></span>
      </button>
    );
  }
  return null;
}

/* ------------------------------------------------------------ metro (schermo largo) */
type Fermata = { n: Nodo; x: number; y: number; da?: { x: number; y: number }; fut: boolean };
const PX = 200, PY = 84, M0 = 90;
function layout(radice: Nodo): { f: Fermata[]; w: number; h: number } {
  /* colonna di ogni passo: dopo il genitore e, per i passi che confluiscono, dopo l'ultima delle loro origini */
  const genitore = new Map<Nodo, Nodo>(), perEvento = new Map<string, Nodo>();
  const visita = (n: Nodo) => { if (n.tipo === 'evento') perEvento.set(n.ev.id, n); passi(n).forEach((x) => { genitore.set(x, n); visita(x); }); };
  visita(radice);
  const colonne = new Map<Nodo, number>();
  const colonna = (n: Nodo, giro = 0): number => {
    const g = colonne.get(n);
    if (g !== undefined) return g;
    if (giro > 40) return 0;
    const altre = (n.tipo === 'evento' ? n.ev.anche_da : n.tipo === 'impegno' ? n.s.anche_da : []).map((id) => perEvento.get(id)).filter((x): x is Nodo => Boolean(x));
    const p = genitore.get(n);
    const v = Math.max(p ? colonna(p, giro + 1) + 1 : 0, ...altre.map((o) => colonna(o, giro + 1) + 1));
    colonne.set(n, v);
    return v;
  };
  const f: Fermata[] = [];
  let traccia = 0;
  const posa = (n: Nodo, riga: number, da?: { x: number; y: number }) => {
    const x = M0 + colonna(n) * PX, y = 50 + riga * PY;
    // futuro: da fare, o (per errore) segnato fatto con una data che deve ancora venire
    f.push({ n, x, y, da, fut: n.tipo === 'impegno' || (n.tipo === 'evento' && n.ev.data > oggiIso()) });
    passi(n).forEach((figlio, i) => {
      const r = i === 0 ? riga : ++traccia;  // il primo seguito continua la linea; gli altri si diramano sotto
      posa(figlio, r, { x, y });
    });
  };
  posa(radice, 0);
  return { f, w: Math.max(...f.map((x) => x.x)) + PX, h: 50 + (traccia + 1) * PY + 10 };
}

function Metro({ p, c }: { p: Percorso; c: Comuni }) {
  const col = coloreDi(p, c);
  const radice = albero(c.d, p.radice);
  const st = stato(p, radice);
  const m = mossaDi(radice);
  const grezzo = layout(radice);
  /* «oggi» sta sulle date, non sulle colonne: un passo da fare su un ramo corto finirebbe a sinistra di
     oggi, fra le cose fatte. Si sposta subito dopo l'ultimo passo fatto (e chi parte da lui lo segue). */
  const passatoX = grezzo.f.filter((x) => !x.fut).map((x) => x.x);
  const limite = passatoX.length ? Math.max(...passatoX) : -Infinity;
  const spostati = new Map<string, number>();
  const daSpostare = grezzo.f.filter((x) => x.fut && x.x <= limite);
  const primo = daSpostare.length ? Math.min(...daSpostare.map((x) => x.x)) : 0; // le distanze fra loro restano
  const f = grezzo.f.map((x) => (x.fut && x.x <= limite ? (spostati.set(`${x.x}|${x.y}`, limite + PX + x.x - primo), { ...x, x: limite + PX + x.x - primo }) : x))
    .map((x) => (x.da && spostati.has(`${x.da.x}|${x.da.y}`) ? { ...x, da: { x: spostati.get(`${x.da.x}|${x.da.y}`)!, y: x.da.y } } : x));
  const w0 = Math.max(grezzo.w, ...f.map((x) => x.x + PX)), h = grezzo.h;
  const w = w0 + 40; // spazio per il (+) in fondo
  const pos = new Map(f.map((x) => [x.n.tipo === 'evento' ? x.n.ev.id : x.n.k, x]));
  /* le origini in più (passi che confluiscono): una linea da ciascuna, se sta in questo percorso */
  // (i passi in comune con un altro percorso hanno già il loro tratto a puntini: niente confluenza piena)
  const confluenze = f.flatMap((x) => ((x.n.tipo === 'evento' || x.n.tipo === 'impegno') && x.n.ospite ? [] : x.n.tipo === 'evento' ? x.n.ev.anche_da : x.n.tipo === 'impegno' ? x.n.s.anche_da : [])
    .map((da) => pos.get(da)).filter((a): a is Fermata => Boolean(a)).map((a) => ({ a, x })));
  const corto20 = (t: string) => (t.length > 24 ? `${t.slice(0, 23)}…` : t);
  /* «oggi»: fra l'ultimo passo fatto e il primo da fare (o subito dopo l'ultimo fatto, se non c'è futuro) */
  const fattiX = f.filter((x) => !x.fut).map((x) => x.x), futX = f.filter((x) => x.fut).map((x) => x.x);
  const ultimoX = fattiX.length ? Math.max(...fattiX) : M0 - PX / 2;
  const dopo = futX.filter((x) => x > ultimoX);
  const oggiX = dopo.length ? (ultimoX + Math.min(...dopo)) / 2 : ultimoX + PX / 2;
  /* il prossimo passo (lampeggia): il primo da fare in ordine di data */
  const prossimoK = f.filter((x) => x.fut && x.n.tipo === 'impegno').sort((a, b) => {
    const da = a.n.tipo === 'impegno' ? a.n.s.data ?? a.n.s.entro ?? '9' : '9', db = b.n.tipo === 'impegno' ? b.n.s.data ?? b.n.s.entro ?? '9' : '9';
    return da < db ? -1 : 1; })[0]?.n.k;
  /* all'apertura la tela scorre per avere «oggi» al centro: si vede subito dove si è */
  const tela = useRef<HTMLDivElement>(null);
  useEffect(() => { const t = tela.current; if (t) t.scrollLeft = Math.max(0, oggiX - t.clientWidth / 2); }, [oggiX]);
  const W = Math.max(w, oggiX + 420); // spazio a destra perché «oggi» possa stare al centro
  return (
    <div className="metro" style={{ ['--c' as string]: col }}>
      <div className="metro-testa">
        <span className="casc-ico">{iconaDi(p, c)}</span>
        <span className="casc-t"><b>{nomeDi(p, c.d)}</b>
          <small>dal {corto(p.dal)} · {st.totale} {st.totale === 1 ? 'passo' : 'passi'} · {testoStato(p, c.d, st.daFare)}</small></span>
        {m && <button className="metro-mossa" onClick={() => c.vai('agenda', m.s.id)}><b>prossimo passo</b><span>{m.testo}</span></button>}
        <button className="riunisci-btn" onClick={() => c.vai('percorso', p.radice.id)}>Apri ›</button>
      </div>
      <div className="metro-tela" ref={tela}>
        <svg width={W} height={h + 16} role="img" aria-label={`Linea del percorso ${p.radice.tit}`}>
          <g className="metro-oggi" aria-hidden="true">
            <line x1={oggiX} x2={oggiX} y1={4} y2={h + 2} />
            <text x={oggiX} y={h + 14} textAnchor="middle">OGGI</text>
          </g>
          {f.filter((x) => x.da).map((x) => {
            // le diramazioni scendono a metà strada fra le due fermate, lontano dalle scritte
            const a = x.da!, sx = a.x + PX / 2;
            const curva = a.y === x.y ? `M${a.x} ${a.y} H${x.x}` : `M${a.x} ${a.y} H${sx - 16} Q${sx} ${a.y} ${sx} ${a.y + 16} V${x.y - 16} Q${sx} ${x.y} ${sx + 16} ${x.y} H${x.x}`;
            // un passo in comune con un altro percorso: tratto sottile a puntini
            const osp = (x.n.tipo === 'evento' || x.n.tipo === 'impegno') && x.n.ospite;
            return <path key={'l' + x.n.k} d={curva} stroke={col} strokeWidth={osp ? 3 : a.y === x.y ? 7 : 5} fill="none" strokeLinecap="round" opacity={osp ? 0.8 : 1} strokeDasharray={osp ? '1 7' : x.fut ? '2 11' : undefined} />;
          })}
          {confluenze.map(({ a, x }) => {
            const sx = Math.max(a.x + 30, x.x - PX / 2), su = x.y < a.y ? -1 : 1;
            const curva = a.y === x.y ? `M${a.x} ${a.y} H${x.x}`
              : `M${a.x} ${a.y} H${sx - 16} Q${sx} ${a.y} ${sx} ${a.y + 16 * su} V${x.y - 16 * su} Q${sx} ${x.y} ${sx + 16} ${x.y} H${x.x}`;
            return <path key={`c${a.n.k}-${x.n.k}`} d={curva} stroke={col} strokeWidth={5} fill="none" strokeLinecap="round" opacity={0.85} strokeDasharray={x.fut ? '2 11' : undefined} />;
          })}
          {c.puoScrivere && f.filter((x) => x.n.tipo === 'evento').map((x) => (
            <g key={'+' + x.n.k} className="metro-piu" role="button" tabIndex={0} aria-label="Prossimo passo da qui"
              onClick={() => c.modifica('riunisci:' + p.radice.id, x.n.tipo === 'evento' ? x.n.ev.id : '')}
              onKeyDown={(e) => { if (e.key === 'Enter') c.modifica('riunisci:' + p.radice.id, x.n.tipo === 'evento' ? x.n.ev.id : ''); }}>
              <circle cx={x.x + 50} cy={x.y} r={9} />
              <text x={x.x + 50} y={x.y + 0.5} textAnchor="middle" dominantBaseline="central">+</text>
            </g>
          ))}
          {f.map((x) => {
            const n = x.n;
            const tit = n.tipo === 'evento' ? n.ev.tit : n.tipo === 'impegno' ? n.s.tit : '';
            const dt = n.tipo === 'evento' ? cortoEv(n.ev) : n.tipo === 'impegno' ? (n.s.data ? cortoEv(n.s) : daFissare(n.s)) : '';
            const et = n.figli.filter((y) => y.tipo === 'terapia' || y.tipo === 'condizione');
            const apri = () => (n.tipo === 'evento' ? c.vai('storia', n.ev.id) : n.tipo === 'impegno' ? c.vai('agenda', n.s.id) : undefined);
            return (
              <g key={x.n.k} className={`metro-f${x.n.k === prossimoK ? ' ora' : ''}`} onClick={apri} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') apri(); }}>
                {x.n.k === prossimoK && <circle className="metro-pulsa" cx={x.x} cy={x.y} r={15} />}
                <circle cx={x.x} cy={x.y} r={x.da ? 13 : 15} fill="var(--panel)" stroke={x.n.k === prossimoK ? '#E9B949' : col} strokeWidth={x.da ? 3.5 : 4.5} strokeDasharray={x.fut ? '3 3' : undefined} />
                {/* l'icona della tappa: che cos'è, o la zona se è un'altra (fermata.ts) */}
                <text x={x.x} y={x.y + 0.5} textAnchor="middle" dominantBaseline="central" className="metro-ico" opacity={x.fut ? 0.75 : 1}>{iconaNodo(n, c, p.radice.aree[0])}</text>
                <text x={x.x} y={x.y - 22} textAnchor="middle" className="metro-d">{dt}</text>
                <text x={x.x} y={x.y + 30} textAnchor="middle" className="metro-n">{((n.tipo === 'evento' || n.tipo === 'impegno') && n.ospite) || (n.tipo === 'evento' && anchePercorsi(n.ev.anche_da, p.radice.id, c).length > 0) ? `⇄ ${corto20(tit)}` : corto20(tit)}</text>
                {et.length > 0 && <text x={x.x} y={x.y + 46} textAnchor="middle" className="metro-e">
                  {(() => { const t = et.map((y) => (y.tipo === 'terapia' ? `💊 ${y.f.nome}` : y.tipo === 'condizione' ? `⚕ ${y.c.nome}` : '')).join('  '); return t.length > 26 ? `${t.slice(0, 25)}…` : t; })()}</text>}
              </g>
            );
          })}
        </svg>
      </div>
      {f.some((x) => ((x.n.tipo === 'evento' || x.n.tipo === 'impegno') && x.n.ospite) || (x.n.tipo === 'evento' && anchePercorsi(x.n.ev.anche_da, p.radice.id, c).length > 0))
        && <p className="metro-leg"><b>⇄</b> passo in comune con un altro percorso · <i /> tratto a puntini: il passo sta nell'altro percorso</p>}
    </div>
  );
}
