/*
 * I pezzi del percorso della visita (16/12/2026, canvas PV1–PV17): testata, barra dei passi, frase, liste di scelte con
 * l'icona, righe «cambia», la linea con «questa». Stanno da soli perché li useranno anche la visita da fare e «Com'è andata?».
 */
import { useState, type ReactNode } from 'react';

export type Opz = { k: string; t: string; s?: string | undefined; ico: string; gruppo?: string };

/**
 * Una lista in cui si sceglie. Con `chiude`, fatta la scelta resta solo quella, con «cambia»: così compare subito la domanda
 * che viene dopo, invece di finire sotto lo schermo.
 */
export function Lista({ nome, eti, opz, val, multi, scegli, chiude, piede }: {
  nome: string; eti?: string | undefined; opz: Opz[]; val: string | string[]; multi?: boolean; scegli: (k: string) => void; chiude?: boolean; piede?: ReactNode;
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
      {gruppi.map((g, i) => <div key={g || i}>{g && <p className="pv-eti">{g}</p>}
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
export const Sezione = ({ eti, children }: { eti?: string; children: ReactNode }) => <div className="pv-sez">{eti && <p className="pv-eti">{eti}</p>}<div className="pv-l">{children}</div></div>;
export const Frase = ({ t }: { t: string }) => (t ? <div className="pv-frase" aria-live="polite"><small>Stai scrivendo</small><b>{t}</b></div> : null);

export function Barra({ nomi, n, aggiunto }: { nomi: string[]; n: number; aggiunto: number }) {
  return (
    <div className="pv-barra" aria-label={`Passo ${n + 1} di ${nomi.length}: ${nomi[n]}`}>
      <div aria-hidden="true">{nomi.map((t, i) => <i key={t} className={`${i <= n ? 'fatto' : ''}${i === aggiunto ? ' oro' : ''}`} />)}</div>
      <p><b>{n + 1} di {nomi.length} · {nomi[n]}</b>{nomi[n + 1] && <span>poi: {nomi[n + 1]}</span>}</p>
    </div>);
}

/* ---------------------------------------------------------------- la linea */
/** liv: 0 sulla linea, 1 e 2 sui rami; stato: già fatta, questa, o nata da qui. */
export type Fermata = { k: string; t: string; s?: string | undefined; nota?: string | undefined; liv: 0 | 1 | 2; stato: 'fatto' | 'questa' | 'nasce'; accesa?: boolean };
/** Le fermate in fila dall'alto; con `tocca` si accendono e si spengono («da dove nasce?»). */
export function Linea({ eti, fermate, tocca }: { eti: string; fermate: Fermata[]; tocca?: (k: string) => void }) {
  const continua = (i: number, liv: number) => { for (let j = i + 1; j < fermate.length; j++) { const l = fermate[j]!.liv; if (l < liv) return false; if (l === liv) return true; } return false; };
  return (
    <div className="pv-linea"><p className="pv-eti">{eti}</p>
      <ol>{fermate.map((f, i) => {
        const dentro = <>
          {f.liv > 0 && <span className="gomito" style={{ left: (f.liv - 1) * 28 + 11 }} aria-hidden="true" />}
          {[0, 1, 2].map((l) => l <= f.liv && continua(i, l) ? <span key={l} className={`pv-bin${l ? ' tratt' : ''}`} style={{ left: l * 28 + (l ? -17 : 11), ...(l === 0 && f.liv > 0 ? { top: 0 } : {}) }} aria-hidden="true" /> : null)}
          {f.liv === 0 && i > 0 && <span className="pv-bin su" style={{ left: 11 }} aria-hidden="true" />}
          <span className={`palla ${f.stato}`} style={{ left: f.liv * 28 + 5 }} aria-hidden="true" />
          <span className="pv-t" style={{ paddingLeft: f.liv * 28 + 30 }}>
            <b>{f.t}{f.stato === 'questa' ? <u>questa</u> : f.stato === 'nasce' ? <u>nasce qui</u> : null}</b>{f.s && <small>{f.s}</small>}{f.nota && <small className="oro">↳ {f.nota}</small>}</span>
        </>;
        return <li key={f.k} className={`${f.stato}${f.accesa ? ' on' : ''}`}>{tocca && f.stato === 'fatto'
          ? <button type="button" role="checkbox" aria-checked={Boolean(f.accesa)} onClick={() => tocca(f.k)}>{dentro}<i aria-hidden="true">{f.accesa ? '✓' : ''}</i></button> : <div>{dentro}</div>}</li>;
      })}</ol>
    </div>);
}
