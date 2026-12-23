/*
 * Il pannello dei dettagli: UN solo contenitore per tutta l'app (un evento, un impegno, un percorso,
 * un valore…). Sul telefono sale dal basso, sul computer entra da destra; la pagina sotto resta
 * ferma dove la si era lasciata. Dentro ha una sua pila «indietro/avanti».
 * Lo schema è quello dei pannelli di un altro progetto di Francesco (vedi la conversazione del
 * 11/12/2026): una sola voce di cronologia per pannello, cinque modi di chiudere, gesti sul telefono.
 */
import { TastoAiuto } from './aiuto';
import { useEffect, useRef, useState, type ReactNode } from 'react';

export type Banda = { colore: string; icona: string; chip?: { t: string; cl: 'ok' | 'esito' | 'attesa' | 'tardi' | 'chiuso' }; area?: string; tratto?: boolean };
export type Voce = { cosa: 'evento' | 'impegno' | 'percorso' | 'collega' | 'valore' | 'diario' | 'farmaco' | 'quadro' | 'condizione' | 'riepilogo' | 'cronologia' | 'terapia'; id: string };
export const chiaveVoce = (v: Voce) => `${v.cosa}:${v.id}`;

/** Riporta in cima il contenuto del pannello (o la pagina, se il pannello non c'è). */
export function inCima() {
  const el = document.querySelector<HTMLElement>('.pn.on .pn-corpo');
  if (el) el.scrollTop = 0; else window.scrollTo({ top: 0 });
}

type Props = {
  /** cio' che si mostra ora; null = pannello chiuso */
  voce: Voce | null;
  titolo: string; sotto?: string;
  /** testata a banda (come i riquadri delle Linee): colore, icona e stato in un'etichetta */
  banda?: Banda;
  puoIndietro: boolean; puoAvanti: boolean;
  indietro: () => void; avanti: () => void; chiudi: () => void;
  /** è aperta una finestra sopra il pannello (un modulo): Esc e gesti sono suoi */
  coperto: boolean;
  /** la guida «Come si fa» di questa scheda */
  guida?: string | undefined;
  children: ReactNode;
};

const telefono = () => window.matchMedia('(pointer: coarse), (max-width: 700px)').matches;
const fermo = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/* dove un gesto non deve partire: campi, grafici, cose che scorrono di lato da sole */
function esclusoDaGesti(t: EventTarget | null): boolean {
  let el = t instanceof Element ? t : null;
  if (el?.closest('input, textarea, select, svg, canvas, [data-noswipe]')) return true;
  for (; el && !el.classList.contains('pn-corpo'); el = el.parentElement) {
    const s = getComputedStyle(el);
    if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 2) return true;
  }
  return false;
}

export function Pannello({ voce, titolo, sotto, banda, puoIndietro, puoAvanti, indietro, avanti, chiudi, coperto, guida, children }: Props) {
  /* resta montato il tempo dell'animazione di chiusura */
  const [visibile, setVisibile] = useState(false);
  const [on, setOn] = useState(false);
  const [largo, setLargo] = useState(false);
  /* durante la chiusura si continua a mostrare l'ultimo contenuto */
  const ultimoRif = useRef<{ titolo: string; sotto?: string; banda?: Banda; children: ReactNode } | null>(null);
  if (voce) ultimoRif.current = { titolo, sotto, banda, children };
  const ultimo = ultimoRif.current;
  const pannello = useRef<HTMLDivElement>(null);
  const corpo = useRef<HTMLDivElement>(null);
  const x = useRef<HTMLButtonElement>(null);
  const k = voce ? chiaveVoce(voce) : null;

  const aperto = voce !== null;
  useEffect(() => {
    if (aperto) {
      setVisibile(true);
      const t = setTimeout(() => { setOn(true); x.current?.focus({ preventScroll: true }); }, 20);
      return () => clearTimeout(t);
    }
    setOn(false);
    const t = setTimeout(() => { setVisibile(false); setLargo(false); }, fermo() ? 0 : 280);
    return () => clearTimeout(t);
  }, [aperto]);
  /* contenuto nuovo: si riparte dall'alto */
  useEffect(() => { if (corpo.current) corpo.current.scrollTop = 0; }, [k]);
  /* pagina sotto ferma */
  useEffect(() => {
    if (!visibile) return;
    const prima = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prima; };
  }, [visibile]);
  /* Esc chiude (se sopra non c'è un modulo, che ha il suo Esc) */
  useEffect(() => {
    if (!voce || coperto) return;
    const tasto = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.tf-foglio, .ov')) chiudi(); }; // un foglio aperto sopra ha il suo Esc
    window.addEventListener('keydown', tasto);
    return () => window.removeEventListener('keydown', tasto);
  });

  /* ---- gesti sul telefono: di lato = indietro/avanti, giu' = chiude */
  const g = useRef<{ x0: number; y0: number; t0: number; dir: 'h' | 'v' | null; testa: boolean; dx: number; dy: number; via: boolean } | null>(null);
  function inizio(e: React.TouchEvent, testa: boolean) {
    if (!telefono() || coperto || e.touches.length !== 1) return;
    if (!testa && esclusoDaGesti(e.target)) { g.current = null; return; }
    const t = e.touches[0]!;
    g.current = { x0: t.clientX, y0: t.clientY, t0: Date.now(), dir: null, testa, dx: 0, dy: 0, via: false };
  }
  function muovi(e: React.TouchEvent) {
    const s = g.current; if (!s) return;
    const t = e.touches[0]!;
    s.dx = t.clientX - s.x0; s.dy = t.clientY - s.y0;
    if (!s.dir) {
      if (Math.hypot(s.dx, s.dy) < 10) return;
      if (!s.testa && Math.abs(s.dx) > 1.4 * Math.abs(s.dy)) s.dir = 'h';
      else if (s.dy > 0 && (s.testa || (corpo.current?.scrollTop ?? 0) <= 0)) s.dir = 'v';
      else { g.current = null; return; }
    }
    if (s.dir === 'h' && corpo.current) {
      const c = s.dx > 0 ? puoIndietro : puoAvanti;
      corpo.current.style.transition = 'none';
      corpo.current.style.transform = `translateX(${c ? s.dx : s.dx * 0.25}px)`;
    } else if (s.dir === 'v' && pannello.current) {
      pannello.current.style.transition = 'none';
      pannello.current.style.transform = `translateY(${Math.max(0, s.dy)}px)`;
    }
  }
  function fine() {
    const s = g.current; g.current = null; if (!s?.dir) return;
    const rapido = Date.now() - s.t0 < 450;
    if (s.dir === 'h' && corpo.current) {
      const el = corpo.current;
      const c = s.dx > 0 ? puoIndietro : puoAvanti;
      const scatta = c && (Math.abs(s.dx) > window.innerWidth * 0.28 || (rapido && Math.abs(s.dx) > 60));
      el.style.transition = 'transform .15s ease-out, opacity .15s ease-out';
      if (!scatta) { el.style.transform = ''; return; }
      const verso = s.dx > 0 ? 1 : -1;
      el.style.transform = `translateX(${verso * 45}%)`; el.style.opacity = '0';
      setTimeout(() => {
        if (verso > 0) indietro(); else avanti();
        el.style.transition = 'none'; el.style.transform = `translateX(${-verso * 30}%)`;
        requestAnimationFrame(() => { el.style.transition = 'transform .18s ease-out, opacity .18s ease-out'; el.style.transform = ''; el.style.opacity = ''; });
      }, 150);
    } else if (s.dir === 'v' && pannello.current) {
      const p = pannello.current;
      p.style.transition = '';
      const soglia = s.testa ? 90 : 110;
      if (s.dy > soglia || (rapido && s.dy > 60)) { p.style.transform = ''; chiudi(); } else p.style.transform = '';
    }
  }

  if (!visibile || !ultimo) return null;
  return (
    <div className={`pn${on ? ' on' : ''}${largo ? ' largo' : ''}`} data-dove={voce ? `pannello:${voce.cosa}` : undefined}>
      <div className="pn-velo" onClick={chiudi} aria-hidden="true" />
      <div className="pn-p" ref={pannello} role="dialog" aria-modal="true" aria-labelledby="pnT">
        <div className={`pn-testa${ultimo.banda ? ' banda' : ''}`} style={ultimo.banda ? { ['--c' as string]: ultimo.banda.colore } : undefined} onTouchStart={(e) => inizio(e, true)} onTouchMove={muovi} onTouchEnd={fine}>
          <span className="pn-maniglia" aria-hidden="true" />
          <div className="pn-riga">
            {puoIndietro && <button type="button" className="pn-ind" onClick={indietro} aria-label="Indietro">‹</button>}
            {ultimo.banda && <span className={`pn-area${ultimo.banda.tratto ? ' tratto' : ''}`} aria-hidden="true">{ultimo.banda.icona}</span>}
            <div className="pn-tt">{ultimo.banda && ultimo.sotto && <div className="pn-s pn-s-su">{ultimo.sotto}{ultimo.banda.area && <span className="pn-area-chip">{ultimo.banda.area}</span>}</div>}<div className="pn-t" id="pnT">{ultimo.titolo}</div>{!ultimo.banda && ultimo.sotto && <div className="pn-s">{ultimo.sotto}</div>}</div>
            {ultimo.banda?.chip && <span className={`ml-chip ${ultimo.banda.chip.cl}`}>{ultimo.banda.chip.t}</span>}
            {voce && <TastoAiuto guida={guida ?? ''} />}
            <button type="button" className="pn-grande" onClick={() => setLargo(!largo)} aria-label={largo ? 'Riduci' : 'A tutto schermo'} title={largo ? 'Riduci' : 'A tutto schermo'}>{largo ? '⤡' : '⤢'}</button>
            <button type="button" className="pn-x" ref={x} onClick={chiudi} aria-label="Chiudi">×</button>
          </div>
        </div>
        <div className="pn-corpo" ref={corpo} onTouchStart={(e) => inizio(e, false)} onTouchMove={muovi} onTouchEnd={fine}>
          <div className="pn-dentro">{ultimo.children}</div>
        </div>
      </div>
    </div>
  );
}
