/*
 * I pezzi delle schede (16/12/2026, canvas NE1 esteso a tutte): dove sta nel percorso, con la linea e le icone, e i due bottoni
 * in fondo. Visita, esame, appuntamento, diagnosi e medicina si leggono tutte nello stesso ordine: quando, dove sta, cosa manca,
 * i fatti, cosa ne è nato, i documenti. Righe piatte con i divisori, un colore solo per le cose da fare.
 */
import type { ReactNode } from 'react';
import { corto, cortoEv, TIPI_EVENTO } from './comuni';
import type { Evento, Farmaco, Impegno } from '@quadro/shared';
import { Linea, type Fermata } from './PezziVisita';
import type { Comuni } from './Quadro';

export type Nodo = { k: string; t: string; s: string; ico: string; col: string; futuro?: boolean; /** false: è legata, ma non nasce da qui */ nato?: boolean; vai: () => void };
export const nodoEvento = (x: Evento, c: Comuni): Nodo => ({ k: x.id, t: x.tit || TIPI_EVENTO[x.tipo]?.eti || 'Passo', s: [cortoEv(x), (x.medico_id && c.d.medici.find((m) => m.id === x.medico_id)?.nome) || x.chi].filter(Boolean).join(' · '),
  ico: TIPI_EVENTO[x.tipo]?.icona ?? '•', col: TIPI_EVENTO[x.tipo]?.colore ?? 'var(--nota)', vai: () => c.vai('storia', x.id) });
/** visite, esami e vaccini si prenotano; un certificato o un promemoria si fa e basta */
export const daFare = (x: Impegno) => `${['visita', 'esame', 'imaging', 'vaccino'].includes(x.tipo) || x.genere ? 'da prenotare' : 'da fare'}${x.entro ? ` entro il ${corto(x.entro)}` : ''}`;
export const nodoImpegno = (x: Impegno, c: Comuni): Nodo => ({ k: x.id, t: x.tit, s: x.non_si_fa ? 'non si farà' : x.fatto ? 'fatto' : x.data ? corto(x.data) : daFare(x),
  ico: TIPI_EVENTO[x.tipo]?.icona ?? '📌', col: TIPI_EVENTO[x.tipo]?.colore ?? 'var(--nota)', futuro: !x.fatto, vai: () => c.vai('agenda', x.id) });
export const nodoCura = (f: Farmaco, c: Comuni): Nodo => ({ k: f.id, t: f.nome, s: f.sospeso ? 'sospesa' : [f.dose, f.freq].filter(Boolean).join(' · ') || 'in corso', ico: '💊', col: 'var(--terapia)', vai: () => c.vai('farmaco', f.id) });

/** Dove sta: da dove nasce, lei, cosa ne nasce. Ogni fermata si apre; «cambia» è sempre nello stesso posto. */
export function DoveSta({ perc, prima, qui, dopo, cambia, vuoto, etiCambia }: {
  perc: { nome: string; apri: () => void } | null; prima: Nodo[]; qui: { t: string; s: string; ico: string; col: string; futuro?: boolean }; dopo: Nodo[]; cambia: (() => void) | null; /** per un esame: «chi l'ha chiesto, chi l'ha guardato» */ etiCambia?: string | undefined;
  /** cosa dire quando non nasce da niente */
  vuoto: string;
}) {
  const liv = prima.length ? 1 : 0;
  const MAX = 4, tagliati = dopo.length - MAX;
  const f = (n: Nodo, l: 0 | 1 | 2, nato = false): Fermata => ({ k: n.k, t: n.t, s: n.s, ico: n.ico, col: n.col, liv: l, stato: nato && n.nato !== false ? 'nasce' : 'fatto', ...(n.futuro ? { futuro: true } : {}) });
  const tutte = [...prima, ...dopo];
  return <Linea eti={perc?.nome ?? 'Dove sta'} {...(perc ? { azione: ['percorso ›', perc.apri] as [string, () => void] } : {})}
    fermate={[...prima.slice(0, 3).map((n) => f(n, 0)), { k: 'questa', ...qui, liv, stato: 'questa' as const }, ...dopo.slice(0, MAX).map((n) => f(n, (liv + 1) as 1 | 2, true))]}
    apri={(k) => tutte.find((n) => n.k === k)?.vai()}
    piede={<>{tagliati > 0 && perc && <button type="button" className="tf-link" onClick={perc.apri}>altre {tagliati} nate qui ›</button>}
      <span>{prima.length ? '' : vuoto}</span>{cambia && <button type="button" className="tf-link" onClick={cambia}>{etiCambia ?? (prima.length ? 'cambia da dove nasce' : '＋ da dove nasce')}</button>}</>} />;
}

/** In fondo a ogni scheda: cambiare, e la domanda che conta per quella cosa. */
export const Fondo = ({ children }: { children: ReactNode }) => <div className="sn-fondo">{children}</div>;
