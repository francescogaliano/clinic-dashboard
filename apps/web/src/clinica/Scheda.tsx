/*
 * I pezzi delle schede (16/12/2026, canvas NE1 esteso a tutte): dove sta nel percorso, con la linea e le icone, e i due bottoni
 * in fondo. Visita, esame, appuntamento, diagnosi e medicina si leggono tutte nello stesso ordine: quando, dove sta, cosa manca,
 * i fatti, cosa ne è nato, i documenti. Righe piatte con i divisori, un colore solo per le cose da fare.
 */
import { icoCura } from './scorte';
import { useState, type ReactNode } from 'react';
import { corto, cortoEv, TIPI_EVENTO } from './comuni';
import type { Evento, Farmaco, Impegno } from '@quadro/shared';
import type { Comuni } from './Quadro';

export type Nodo = { k: string; t: string; s: string; ico: string; col: string; futuro?: boolean; /** false: è legata, ma non nasce da qui */ nato?: boolean; vai: () => void };
export const nodoEvento = (x: Evento, c: Comuni): Nodo => ({ k: x.id, t: x.tit || TIPI_EVENTO[x.tipo]?.eti || 'Passo', s: [cortoEv(x), (x.medico_id && c.d.medici.find((m) => m.id === x.medico_id)?.nome) || x.chi].filter(Boolean).join(' · '),
  ico: TIPI_EVENTO[x.tipo]?.icona ?? '•', col: TIPI_EVENTO[x.tipo]?.colore ?? 'var(--nota)', vai: () => c.vai('storia', x.id) });
/** visite, esami e vaccini si prenotano; un certificato o un promemoria si fa e basta */
export const daFare = (x: Impegno) => `${['visita', 'esame', 'imaging', 'vaccino'].includes(x.tipo) || x.genere ? 'da prenotare' : 'da fare'}${x.entro ? ` entro il ${corto(x.entro)}` : ''}`;
export const nodoImpegno = (x: Impegno, c: Comuni): Nodo => ({ k: x.id, t: x.tit, s: x.non_si_fa ? 'non si farà' : x.fatto ? 'fatto' : x.data ? corto(x.data) : daFare(x),
  ico: TIPI_EVENTO[x.tipo]?.icona ?? '📌', col: TIPI_EVENTO[x.tipo]?.colore ?? 'var(--nota)', futuro: !x.fatto, vai: () => c.vai('agenda', x.id) });
export const nodoCura = (f: Farmaco, c: Comuni): Nodo => ({ k: f.id, t: f.nome, s: f.sospeso ? 'sospesa' : [f.dose, f.freq].filter(Boolean).join(' · ') || 'in corso', ico: icoCura(f), col: 'var(--terapia)', vai: () => c.vai('farmaco', f.id) });

/**
 * Dove sta: cosa c'è prima, lei, cosa c'è dopo. Ogni fermata si apre; «cambia» è sempre nello stesso posto. Un passo solo sta in fila; più
 * passi dallo stesso lato stanno alla pari (17/12/2026): ognuno ha il suo filo, che entra in questa o ne esce. In colonna sembravano uno figlio dell'altro.
 */
export function DoveSta({ perc, prima, qui, dopo, cambia, vuoto, etiCambia }: {
  perc: { nome: string; apri: () => void } | null; prima: Nodo[]; qui: { t: string; s: string; ico: string; col: string; futuro?: boolean }; dopo: Nodo[]; cambia: (() => void) | null; /** il nome del pulsante, se non è «da dove nasce» */ etiCambia?: string | undefined;
  /** cosa dire quando non nasce da niente */
  vuoto: string;
}) {
  const MAX = 4, [tutti, setTutti] = useState(false), taglia = (l: Nodo[]) => (tutti || l.length <= MAX + 1 ? l : l.slice(0, MAX)), p = taglia(prima), q = taglia(dopo), nascosti = prima.length + dopo.length - p.length - q.length;
  const riga = (n: Nodo, lato: 'su' | 'giu', i: number, l: Nodo[]) => <li key={lato + n.k} className={`${l.length > 1 ? 'pari' : 'fila'} ${lato}${i === 0 ? ' primo' : ''}${i === l.length - 1 ? ' ultimo' : ''}${n.futuro ? ' futuro' : ''}`}>
    <button type="button" onClick={n.vai}><i className="ds-p" style={{ ['--pc' as string]: n.col }} aria-hidden="true">{n.ico}</i><span className="pv-t"><b>{n.t}</b>{n.s && <small>{n.s}</small>}</span><em aria-hidden="true">›</em></button></li>;
  const eti = (t: string, n: number, filo: boolean) => <li className={`ds-eti${filo ? ' tra' : ''}`}><small>{t}{n > 1 ? ` · ${n} alla pari` : ''}</small></li>;
  return <section className="pv-linea ds" aria-label={perc?.nome ?? 'Dove sta'}><div className="pv-l-testa"><p className="pv-eti">{perc?.nome ?? 'Dove sta'}</p>{perc && <button type="button" className="tf-link" onClick={perc.apri}>percorso ›</button>}</div>
    <ol>{p.length > 0 && eti('Prima', prima.length, false)}{p.map((n, i) => riga(n, 'su', i, p))}
      <li className={`ds-qui${p.length ? ' da' : ''}${q.length ? ' a' : ''}${qui.futuro ? ' futuro' : ''}`}><div><i className="ds-p" aria-hidden="true">{qui.ico}</i><span className="pv-t"><b>{qui.t}<u>questa</u></b>{qui.s && <small>{qui.s}</small>}</span></div></li>
      {q.length > 0 && eti('Dopo', dopo.length, true)}{q.map((n, i) => riga(n, 'giu', i, q))}</ol>
    <div className="pv-l-piede">{nascosti > 0 && <button type="button" className="tf-link" onClick={() => setTutti(true)}>altri {nascosti} ›</button>}
      <span>{prima.length ? '' : vuoto}</span>{cambia && <button type="button" className="tf-link" onClick={cambia}>{etiCambia ?? (prima.length ? 'cambia da dove nasce' : '＋ da dove nasce')}</button>}</div></section>;
}

/** In fondo a ogni scheda: cambiare, e la domanda che conta per quella cosa. */
export const Fondo = ({ children }: { children: ReactNode }) => <div className="sn-fondo">{children}</div>;
