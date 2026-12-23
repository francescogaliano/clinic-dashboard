/*
 * «Indietro» di un passo, uguale ovunque (16/12/2026): la freccia in alto a sinistra e il tasto o il gesto indietro del telefono
 * fanno la stessa cosa. Prima si torna alla domanda di prima, poi alla scelta da cui si è venuti («Cosa vuoi aggiungere?»), e solo
 * alla fine si esce; se c'è qualcosa di scritto, prima si chiede.
 */
import { createContext, useContext, useEffect, useRef, type MutableRefObject } from 'react';

/** Torna di un passo dentro la schermata; false = qui non c'è più niente prima. */
export type Passo = () => boolean;
export type Ritorno = { passo: MutableRefObject<Passo | null>; indietro: () => void; haPrima: boolean };
export const ContestoRitorno = createContext<Ritorno | null>(null);

/** Il modulo aperto adesso: lo usa Quadro quando arriva il «indietro» del telefono. */
export const ritornoAperto: { current: (() => void) | null } = { current: null };

/**
 * Le schermate a tutto schermo (il permesso, le finestre delle famiglie) che hanno passi loro: l'ultima aperta risponde per prima.
 * true = è tornata di un passo e resta aperta; false = era al primo, si può uscire.
 */
export const passiPieni: Passo[] = [];
export function usePassoPieno(fn: Passo) {
  const rif = useRef(fn); rif.current = fn;
  useEffect(() => { const f = () => rif.current(); passiPieni.push(f); return () => { const i = passiPieni.indexOf(f); if (i >= 0) passiPieni.splice(i, 1); }; }, []);
}

/** Una schermata a passi dice come si torna indietro. */
export function usePasso(fn: Passo, attivo = true) {
  const r = useContext(ContestoRitorno);
  useEffect(() => { if (!r || !attivo) return; r.passo.current = fn; return () => { if (r.passo.current === fn) r.passo.current = null; }; });
}
/** La freccia. Con `se` la schermata dice se ha un passo prima; altrimenti conta la scelta da cui si è venuti. */
export function Indietro({ se = false }: { se?: boolean }) {
  const r = useContext(ContestoRitorno);
  if (!r || !(se || r.haPrima)) return null;
  return <button type="button" className="icon m-indietro" data-indietro onClick={r.indietro} aria-label="indietro di un passo" title="indietro">‹</button>;
}
