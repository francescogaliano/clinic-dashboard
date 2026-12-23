/*
 * I pezzi del percorso della visita (16/12/2026, canvas PV1–PV17): testata, barra dei passi, frase, liste di scelte con
 * l'icona, righe «cambia», la linea con «questa». Stanno da soli perché li useranno anche la visita da fare e «Com'è andata?».
 */
import { TastoAiuto } from './aiuto';
import { createContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { piuMesi } from './racconto';
import type { Opz } from './cose';
import { Testo } from './Guidato';
import { Indietro } from './ritorno';

export type { Opz } from './cose';

/**
 * Una lista in cui si sceglie. Con `chiude`, fatta la scelta resta solo quella, con «cambia»: così compare subito la domanda
 * che viene dopo, invece di finire sotto lo schermo.
 */
/** 18/12/2026 (canvas RL1–RL7): un gruppo si riconosce dal suo colore, dal suo segno e dalla riga del perché, non da una scatola. */
export type InfoGruppo = { col?: string; ico?: string; perche?: string };
export const TestaGruppo = ({ t, g }: { t: string; g?: InfoGruppo | undefined }) => (g
  ? <p className="pv-eti g" style={g.col ? { ['--g' as string]: g.col } : undefined}><span className="pv-g-segno" aria-hidden="true">{g.ico ?? ''}</span><span><b>{t}</b>{g.perche && <small>{g.perche}</small>}</span></p>
  : <p className="pv-eti">{t}</p>);

export function Lista({ nome, eti, opz, val, multi, scegli, chiude, piede, gruppi: info }: {
  nome: string; eti?: string | undefined; opz: Opz[]; val: string | string[]; multi?: boolean; scegli: (k: string) => void; chiude?: boolean; piede?: ReactNode;
  gruppi?: Record<string, InfoGruppo>;
}) {
  const on = (k: string) => (Array.isArray(val) ? val.includes(k) : val === k);
  const [aperta, setAperta] = useState(false);
  const scelta = chiude && !aperta ? opz.find((o) => on(o.k)) : undefined;
  const riga = (o: Opz, ridotta = false) => (
    <button key={o.k} type="button" role={ridotta ? undefined : multi ? 'checkbox' : 'radio'} aria-checked={ridotta ? undefined : on(o.k)} aria-label={ridotta ? `${o.t}: cambia` : undefined}
      className={`pv-r${on(o.k) ? ' on' : ''}`} onClick={() => { if (ridotta) { setAperta(true); return; } scegli(o.k); setAperta(false); }}>
      <span className="pv-ico" aria-hidden="true">{o.ico}</span>
      <span className="pv-t"><b>{o.t}</b>{o.s && <small>{o.s}</small>}</span>
      {ridotta ? <em>cambia</em> : <i aria-hidden="true">{on(o.k) ? '✓' : multi ? '' : '›'}</i>}
    </button>);
  if (scelta) return <div className="pv-sez">{eti && <p className="pv-eti">{eti}</p>}<div className="pv-l">{riga(scelta, true)}{piede}</div></div>;
  const gruppi = [...new Set(opz.map((o) => o.gruppo ?? ''))];
  return (
    <div className="pv-sez" role={multi ? 'group' : 'radiogroup'} aria-label={nome}>
      {eti && <p className="pv-eti">{eti}</p>}
      {gruppi.map((g, i) => <div key={g || i} className={info?.[g] ? 'pv-gruppo' : undefined}>{g && <TestaGruppo t={g} g={info?.[g]} />}
        <div className={`pv-l${multi ? ' multi' : ''}`}>{opz.filter((o) => (o.gruppo ?? '') === g).map((o) => riga(o))}{i === gruppi.length - 1 && piede}</div></div>)}
    </div>
  );
}

/** Una riga che porta a una domanda: «Percorso · stesso medico / Cuore / cambia». */
export function Riga({ ico, sopra, t, s, az, col, apri }: { ico: string; sopra?: string | undefined; t: string; s?: string | undefined; az?: string; col?: 'ok' | 'manca' | 'blu'; apri: () => void }) {
  return (
    <button type="button" className="pv-r piana" onClick={apri}>
      <span className="pv-ico nuda" aria-hidden="true">{ico}</span>
      <span className="pv-t">{sopra && <small>{sopra}</small>}<b>{t}</b>{s && <small>{s}</small>}</span>
      {az && <em className={col}>{az}</em>}
    </button>);
}
export const Sezione = ({ eti, children, g }: { eti?: string; children: ReactNode; g?: InfoGruppo }) => <div className={`pv-sez${g ? ' pv-gruppo' : ''}`}>{eti && <TestaGruppo t={eti} g={g} />}<div className="pv-l">{children}</div></div>;
export const Frase = ({ t, eti = 'Stai scrivendo' }: { t: string; eti?: string }) => (t ? <div className="pv-frase" aria-live="polite"><small>{eti}</small><b>{t}</b></div> : null);

export function Barra({ nomi, n, aggiunto }: { nomi: string[]; n: number; aggiunto: number }) {
  return (
    <div className="pv-barra" aria-label={`Passo ${n + 1} di ${nomi.length}: ${nomi[n]}`}>
      <div aria-hidden="true">{nomi.map((t, i) => <i key={t} className={`${i <= n ? 'fatto' : ''}${i === aggiunto ? ' oro' : ''}`} />)}</div>
      <p><b>{n + 1} di {nomi.length} · {nomi[n]}</b>{nomi[n + 1] && <span>poi: {nomi[n + 1]}</span>}</p>
    </div>);
}

/* ---------------------------------------------------------------- la linea */
/** liv: 0 sulla linea, da 1 in poi sui rami; stato: già fatta, questa, o nata da qui. `futuro`: ancora da fare, tratteggiata. */
export type Fermata = { k: string; t: string; s?: string | undefined; nota?: string | undefined; liv: number; stato: 'fatto' | 'questa' | 'nasce'; accesa?: boolean; ico?: string | undefined; col?: string | undefined; futuro?: boolean;
  /** non si può toccare, e perché (spazio = non si tocca e basta) */ spenta?: string | undefined };
/** Passo fra un livello e l'altro, e centro della palla: li usano palla, rotaia e gomito. */
const CENTRO = 15;
/** Le fermate in fila dall'alto, ognuna con la sua icona; con `tocca` si accendono e si spengono, con `apri` si aprono. */
export function Linea({ filoOn, eti, fermate, tocca, apri, azione, piede, passo: PASSO = 34 }: { /** più origini insieme: un filo le raccoglie in «questa» */ filoOn?: boolean; /** quanto rientra ogni livello: meno, se i livelli sono tanti */ passo?: number; eti: string; fermate: Fermata[]; tocca?: (k: string) => void; apri?: (k: string) => void; azione?: [string, () => void]; piede?: ReactNode }) {
  const continua = (i: number, liv: number) => { for (let j = i + 1; j < fermate.length; j++) { const l = fermate[j]!.liv; if (l < liv) return false; if (l === liv) return true; } return false; };
  const x = (l: number) => l * PASSO + CENTRO - 1;
  return (
    <section className="pv-linea" aria-label={eti}><div className="pv-l-testa"><p className="pv-eti">{eti}</p>{azione && <button type="button" className="tf-link" onClick={azione[1]}>{azione[0]}</button>}</div>
      <ol>{fermate.map((f, i) => {
        const dentro = <>
          {f.liv > 0 && <span className="gomito" style={{ left: x(f.liv - 1), width: PASSO - 16 }} aria-hidden="true" />}
          {Array.from({ length: f.liv + 1 }, (_, l) => l).map((l) => continua(i, l) ? <span key={l} className={`pv-bin${l ? ' tratt' : ''}`} style={{ left: l ? x(l - 1) : x(0), ...(l === 0 && f.liv > 0 ? { top: 0 } : {}) }} aria-hidden="true" /> : null)}
          {f.liv === 0 && i > 0 && <span className="pv-bin su" style={{ left: x(0) }} aria-hidden="true" />}
          <span className={`palla ${f.stato}${f.futuro ? ' futuro' : ''}`} style={{ left: f.liv * PASSO, ...(f.col ? { ['--pc' as string]: f.col } : {}) }} aria-hidden="true">{f.ico ?? ''}</span>
          <span className="pv-t" style={{ paddingLeft: f.liv * PASSO + 42 }}>
            <b>{f.t}{f.stato === 'questa' ? <u>questa</u> : f.stato === 'nasce' ? <u>nasce qui</u> : null}</b>{f.s && <small>{f.s}</small>}{f.nota && <small className="oro">↳ {f.nota}</small>}{tocca && f.spenta?.trim() && <small className="sp-no">{f.spenta}</small>}</span>
        </>;
        const primo = fermate.findIndex((q) => q.accesa), qui = fermate.findIndex((q) => q.stato === 'questa');
        const filo = filoOn && primo >= 0 && i >= primo && i <= qui ? (i === primo ? ' filo inizio' : i === qui ? ' filo fine' : ' filo') : '';
        return <li key={f.k} className={`${f.stato}${filo}${f.accesa ? ' on' : ''}${f.spenta?.trim() ? ' spenta' : ''}`}>{tocca && f.stato === 'fatto' && !f.spenta
          ? <button type="button" role="checkbox" aria-checked={Boolean(f.accesa)} onClick={() => tocca(f.k)}>{dentro}<i className="sp" aria-hidden="true">{f.accesa ? '✓' : ''}</i></button>
          : apri && f.stato !== 'questa' ? <button type="button" onClick={() => apri(f.k)}>{dentro}<em aria-hidden="true">›</em></button> : <div>{dentro}</div>}</li>;
      })}</ol>
      {piede && <div className="pv-l-piede">{piede}</div>}
    </section>);
}

/* ---------------------------------------------------------------- la cornice */
/** Dentro un percorso guidato anche le scelte dei moduli di prima si disegnano come le liste nuove. */
export const NelPercorso = createContext(false);
/** Testata: indietro, icona, titolo, ✕. A ogni passo (`cima`) si torna in alto e il titolo prende il fuoco. */
export function Testata({ ico, tit, sub, indietro, senzaIndietro, chiudi, cima, col, aiuto }: { ico: string; tit: string; sub?: string | undefined; indietro?: boolean; senzaIndietro?: boolean; chiudi: () => void; cima: string; col?: string;
  /** il «?»: apre le guide «Come si fa» */
  aiuto?: (() => void) | undefined }) {
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => { h.current?.closest('.modal')?.scrollTo(0, 0); h.current?.focus({ preventScroll: true }); }, [cima]);
  return (
    <div className="mhead pv-testa">{!senzaIndietro && <Indietro se={Boolean(indietro)} />}<span className="pv-pal" style={col ? { borderColor: col } : undefined} aria-hidden="true">{ico}</span>
      <div className="pv-tt"><h2 ref={h} tabIndex={-1}>{tit}</h2>{sub && <small>{sub}</small>}</div>
      {aiuto && <button type="button" className="pv-aiuto" onClick={aiuto} aria-label="Come si fa: le guide"><span aria-hidden="true">?</span>Come si fa</button>}
      {!aiuto && <TastoAiuto />}
      <button type="button" className="icon" onClick={chiudi} aria-label="chiudi">✕</button></div>);
}
const nomeMese = (iso: string) => new Date(`${iso.slice(0, 7)}-15T12:00:00`).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
/** Un campo di ricerca sopra una lista; con pochi elementi non si mostra. */
export function Cerca({ ph, eti, mostra = true, children }: { ph: string; eti?: string; mostra?: boolean; children: (q: string) => ReactNode }) {
  const [q, setQ] = useState('');
  return <div className="pv-sez" style={{ gap: 8 }}>{eti && <p className="pv-eti" style={{ marginBottom: 0 }}>{eti}</p>}{mostra && <input className="pv-cerca" type="search" value={q} placeholder={`🔎 ${ph}`} aria-label={ph} onChange={(e) => setQ(e.target.value)} />}{children(q.trim().toLowerCase())}</div>;
}
/** Solo il mese: gli ultimi dodici in fila, o uno più vecchio. */
export function ScegliMese({ val, oggi, metti }: { val: string; oggi: string; metti: (m: string) => void }) {
  const ultimi = Array.from({ length: 6 }, (_, i) => piuMesi(-i, `${oggi.slice(0, 7)}-01`).slice(0, 7));
  const [altro, setAltro] = useState(Boolean(val) && !ultimi.includes(val));
  return <><Lista nome="Che mese" eti="Che mese" chiude val={altro ? 'altro' : val} scegli={(k) => { setAltro(k === 'altro'); metti(k === 'altro' ? '' : k); }} opz={[...ultimi.map((m) => ({ k: m, t: nomeMese(`${m}-01`), ico: '🗓️' })), { k: 'altro', t: 'Più indietro', s: 'scegli mese e anno', ico: '⏪' }]} />
    {altro && <MeseAnno val={val} oggi={oggi} metti={metti} />}</>;
}
function MeseAnno({ val, oggi, metti }: { val: string; oggi: string; metti: (m: string) => void }) {
  const [m, setM] = useState(val.slice(5, 7)), [a, setA] = useState(val.slice(0, 4));
  const metti2 = (mm: string, aa: string) => { setM(mm); setA(aa); const v = `${aa}-${mm}`; metti(mm && /^(19|20)\d\d$/.test(aa) && v <= oggi.slice(0, 7) ? v : ''); };
  return <div className="gd-due"><label className="gd-campo"><span>Mese</span><select value={m} onChange={(e) => metti2(e.target.value, a)}><option value="">scegli</option>{Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((x) => <option key={x} value={x}>{new Date(`2026-${x}-15T12:00:00`).toLocaleDateString('it-IT', { month: 'long' })}</option>)}</select></label>
    <Testo eti="Anno" tipo="number" val={a} metti={(x) => metti2(m, x)} ph={oggi.slice(0, 4)} /></div>;
}
