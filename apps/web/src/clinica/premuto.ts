/*
 * «Tenendo premuto»: un tocco lungo (mezzo secondo) su una cosa apre il menu delle azioni.
 * Il tocco normale resta quello di sempre. Se il dito si muove (si sta scorrendo) non succede
 * niente; dopo un tocco lungo il clic che segue viene ignorato. Da tastiera e con il mouse c'è
 * anche il menu contestuale (tasto destro, tasto «menu»), così l'azione non è solo un gesto.
 */
import { useRef } from 'react';

export function useTieniPremuto(azione: () => void, ms = 500) {
  const t = useRef<number | null>(null);
  const da = useRef<{ x: number; y: number } | null>(null);
  const fatto = useRef(false);
  const ferma = () => { if (t.current !== null) { window.clearTimeout(t.current); t.current = null; } };
  return {
    onPointerDown: (e: { clientX: number; clientY: number; pointerType: string }) => {
      fatto.current = false; da.current = { x: e.clientX, y: e.clientY }; ferma();
      if (e.pointerType === 'mouse') return; // col mouse si usa il tasto destro
      t.current = window.setTimeout(() => { fatto.current = true; navigator.vibrate?.(12); azione(); }, ms);
    },
    onPointerMove: (e: { clientX: number; clientY: number }) => {
      if (da.current && Math.hypot(e.clientX - da.current.x, e.clientY - da.current.y) > 10) ferma();
    },
    onPointerUp: ferma, onPointerCancel: ferma, onPointerLeave: ferma,
    onContextMenu: (e: { preventDefault: () => void }) => { e.preventDefault(); ferma(); fatto.current = true; azione(); },
    /** da chiamare all'inizio del clic: true se il clic va ignorato perché c'è appena stato un tocco lungo */
    eraLungo: () => { const x = fatto.current; fatto.current = false; return x; },
  };
}
