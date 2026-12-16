/*
 * Tenendo premuto una cosa (in Oggi, nell'archivio, nei percorsi) si apre lo stesso menu di azioni del
 * binario (13/12/2026). Un tocco normale resta «apri». Le azioni sono quelle che servono più spesso;
 * tutto il resto è nel pannello che si apre con «Apri».
 */
import { chiedi } from './Conferma';
import { useRef, useState, type ReactNode } from 'react';
import { azioni } from './dati';
import { FoglioBasso } from './Telefono';
import { FoglioPrenotato } from './Impegno';
import { FoglioQuando } from './Evento';
import { useTieniPremuto } from './premuto';
import type { Comuni } from './Quadro';

export type QualeCosa = { tipo: 'evento' | 'impegno'; id: string };

export function MenuCosa({ cosa, c, chiudi }: { cosa: QualeCosa; c: Comuni; chiudi: () => void }) {
  const [foglio, setFoglio] = useState<'quando' | null>(null);
  const ev = cosa.tipo === 'evento' ? c.d.eventi.find((x) => x.id === cosa.id) : null;
  const s = cosa.tipo === 'impegno' ? c.d.agenda.find((x) => x.id === cosa.id) : null;
  if (!ev && !s) return null;
  const tit = (ev ? ev.tit : s!.tit) || 'Questa cosa';
  const fai = (p: Promise<unknown>) => { chiudi(); void c.esegui(p); };
  const apri = () => { chiudi(); c.vai(ev ? 'storia' : 'agenda', cosa.id); };
  if (foglio && s) return <FoglioPrenotato s={s} c={c} chiudi={chiudi} />;
  if (foglio && ev) return <FoglioQuando e={ev} c={c} chiudi={chiudi} />;
  const voci: { ico: string; t: string; s?: string; f: () => void; rosso?: boolean }[] = [
    { ico: '›', t: 'Apri', s: 'tutto quello che c’è', f: apri },
    ...(c.puoScrivere ? [
      { ico: '✎', t: 'Quando e dove', s: s ? 'prenotato o da prenotare, giorno, posto' : 'giorno, posto, medico', f: () => setFoglio('quando') },
      ...(s && !s.fatto ? [{ ico: '✓', t: 'Com’è andata?', s: 'fatta, rimandata, non si farà più', f: () => { chiudi(); c.nuovo(`andata:${s.id}`); } }] : []),
      ...(ev ? [{ ico: '↩', t: ev.tipo === 'visita' ? 'Non è stata fatta' : 'Non è stato fatto', s: 'torna da fare, in agenda',
        f: () => { void chiedi('Torna da fare?', `«${tit}» torna da fare in agenda: la registrazione si toglie dall'archivio.`, { si: 'Sì, torna da fare' }).then((ok) => { if (ok) fai(azioni.daFare(ev.id)); }); } }] : []),
      { ico: '🗑', t: 'Elimina', s: 'chiede conferma', rosso: true, f: () => { void chiedi(`Eliminare «${tit}»?`, ev ? 'Non si può annullare. Usalo solo per una cosa inserita per errore.' : 'Non si può annullare. Usalo solo per una cosa inserita per errore; se non si farà più, aprila e scegli «Non si farà più»: resta nello storico.', { si: 'Elimina', rosso: true }).then((ok) => { if (ok) fai(azioni.elimina(ev ? 'eventi' : 'agenda', cosa.id)); }); } },
    ] : []),
  ];
  return (
    <FoglioBasso titolo={tit} chiudi={chiudi}>
      <div className="bin-menu">
        {voci.map((v) => (
          <button key={v.t} type="button" className={v.rosso ? 'rosso' : undefined} onClick={v.f}>
            <span className="bin-menu-i" aria-hidden="true">{v.ico}</span><span><b>{v.t}</b>{v.s && <small>{v.s}</small>}</span>
          </button>))}
      </div>
    </FoglioBasso>
  );
}

/** Un pulsante che si tocca (apri) o si tiene premuto (menu). Mette i gesti, il menu lo apre da sé. */
export function Premibile({ cosa, c, onClick, className, style, children, ...resto }: {
  cosa: QualeCosa | null; c: Comuni; onClick: () => void; className?: string; style?: React.CSSProperties; children: ReactNode; [k: string]: unknown;
}) {
  const [menu, setMenu] = useState(false);
  const { eraLungo, ...gesti } = useTieniPremuto(() => { if (cosa) setMenu(true); });
  return <>
    <button type="button" className={className} style={style} {...resto} {...(cosa ? gesti : {})} onClick={() => { if (!eraLungo()) onClick(); }}>{children}</button>
    {menu && cosa && <MenuCosa cosa={cosa} c={c} chiudi={() => setMenu(false)} />}
  </>;
}

/**
 * Per gli elenchi (fermate, righe): un solo timer per tutta la lista. `gesti(cosa)` dà i gestori da
 * mettere sull'elemento, `eraLungo()` dice se il clic che segue va ignorato, `menu` è il foglio da mostrare.
 */
export function useMenuCosa(c: Comuni) {
  const [aperta, setAperta] = useState<QualeCosa | null>(null);
  const t = useRef<number | null>(null), da = useRef<{ x: number; y: number } | null>(null), fatto = useRef(false);
  const ferma = () => { if (t.current !== null) { clearTimeout(t.current); t.current = null; } };
  const gesti = (cosa: QualeCosa) => ({
    onPointerDown: (e: React.PointerEvent) => {
      fatto.current = false; da.current = { x: e.clientX, y: e.clientY }; ferma();
      if (e.pointerType === 'mouse') return;
      t.current = window.setTimeout(() => { fatto.current = true; navigator.vibrate?.(12); setAperta(cosa); }, 500);
    },
    onPointerMove: (e: React.PointerEvent) => { if (da.current && Math.hypot(e.clientX - da.current.x, e.clientY - da.current.y) > 10) ferma(); },
    onPointerUp: ferma, onPointerCancel: ferma, onPointerLeave: ferma,
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); ferma(); fatto.current = true; setAperta(cosa); },
  });
  const eraLungo = () => { const x = fatto.current; fatto.current = false; return x; };
  const menu = aperta ? <MenuCosa cosa={aperta} c={c} chiudi={() => setAperta(null)} /> : null;
  return { gesti, eraLungo, menu };
}
