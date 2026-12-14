import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { FoglioBasso } from './Telefono';

/*
 * Le parti di un pannello (12/12/2026, «niente di nascosto»): ogni parte è aperta, ha il suo colore,
 * il suo numero e la sua azione in testata. Il contenuto non cresce all'infinito: si vedono le prime
 * voci e «Vedi tutti» apre l'elenco intero in un foglio dal basso; un testo lungo si taglia e si apre.
 */
export function Parte({ ico, tit, col, n, azione, vuoto, voci, max = 3, tutti, tuttiEti, id, att, children, dopo, info }: {
  ico: string; tit: string; col: string; n?: number; azione?: [string, () => void] | null; vuoto?: string;
  voci?: ReactNode[]; max?: number; tutti?: () => void; tuttiEti?: string; dopo?: ReactNode; info?: ReactNode; id?: string; att?: boolean; children?: ReactNode;
}) {
  const [tuttiAperto, setTutti] = useState(false);
  const lista = voci ?? [];
  const oltre = lista.length > max;
  return (
    <section id={id} className={`pt${att ? ' att' : ''}`} style={{ ['--c' as string]: col } as CSSProperties}>
      <div className="pt-testa">
        <span className="pt-i" aria-hidden="true">{ico}</span>
        <h3><span>{tit}</span>{n !== undefined && n > 0 && <em>{n}</em>}{info && <Info titolo={tit}>{info}</Info>}</h3>
        {azione && <button type="button" className="pt-az" onClick={azione[1]}>{azione[0]}</button>}
      </div>
      <div className="pt-corpo">
        {children}
        {voci && (lista.length ? lista.slice(0, max) : vuoto ? <p className="pt-vuoto">{vuoto}</p> : null)}
        {voci && oltre && <button type="button" className="pt-tutti" onClick={() => (tutti ? tutti() : setTutti(true))}>{tuttiEti ?? `Vedi tutti i ${lista.length} ›`}</button>}
        {dopo}
      </div>
      {tuttiAperto && <FoglioBasso titolo={tit} chiudi={() => setTutti(false)}><div className="pt-foglio">{lista}</div></FoglioBasso>}
    </section>
  );
}

/** Un testo che può essere lungo: al massimo qualche riga, poi «Leggi tutto». */
export function TestoLungo({ testo, righe = 6 }: { testo: string; righe?: number }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [lungo, setLungo] = useState(false);
  const [aperto, setAperto] = useState(false);
  useLayoutEffect(() => { const el = ref.current; if (el && !aperto) setLungo(el.scrollHeight > el.clientHeight + 2); }, [testo, aperto]);
  return (
    <>
      <p ref={ref} className={`ev-testo${aperto ? '' : ' corto'}`} style={{ ['--righe' as string]: righe } as CSSProperties}>{testo}</p>
      {(lungo || aperto) && <button type="button" className="pt-tutti sx" onClick={() => setAperto(!aperto)}>{aperto ? 'Meno' : 'Leggi tutto'}</button>}
    </>
  );
}

export type Voce = { t: string; s?: string; ok: boolean; az?: [string, () => void] | null; col?: string; piu?: [string, () => void] };

/**
 * «Cosa manca da registrare»: quello che manca in chiaro, ognuno col suo pulsante;
 * quello che c'è si riduce a etichette con la spunta, così la parte non si allunga.
 */
export function CosaManca({ voci }: { voci: Voce[] }) {
  if (!voci.length) return null;
  const fatte = voci.filter((v) => v.ok), mancano = voci.filter((v) => !v.ok);
  return (
    <section className={`cm${mancano.length ? '' : ' tutto'}`} aria-label="Cosa manca da registrare">
      <div className="cm-testa"><small>{mancano.length ? `Cosa manca da registrare · ${fatte.length} di ${voci.length}` : 'Tutto registrato'}</small>
        <span className="cm-barra" aria-hidden="true"><i style={{ width: `${(fatte.length / voci.length) * 100}%` }} /></span></div>
      {mancano.map((v) => (
        <div key={v.t} className="cm-voce" style={{ ['--c' as string]: v.col ?? 'var(--terapia)' } as CSSProperties}>
          <span className="cm-pal" aria-hidden="true" />
          <span className="cm-t"><b>{v.t}</b>{v.s && <small>{v.s}</small>}{v.piu && <button type="button" className="cm-piu" onClick={v.piu[1]}>{v.piu[0]}</button>}</span>
          {v.az && <button type="button" onClick={v.az[1]}>{v.az[0]}</button>}
        </div>))}
      {fatte.length > 0 && <div className="cm-fatte">{fatte.map((v) => <span key={v.t}>✓ {v.t}</span>)}</div>}
    </section>
  );
}

/** Porta la vista su una parte del pannello (con un lampo, per farla trovare). */
export function vaiAParte(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.add('lampo'); setTimeout(() => el.classList.remove('lampo'), 1200);
}

/**
 * (i): la spiegazione c'è, ma non occupa la pagina. Un tocco apre un foglio con il testo.
 * Si usa al posto delle note lunghe sotto le cose (12/12/2026, «meno testo, più (i)»).
 */
export function Info({ titolo, children, eti }: { titolo: string; children: ReactNode; eti?: string }) {
  const [aperto, setAperto] = useState(false);
  return (
    <>
      <button type="button" className={`info${eti ? ' con-eti' : ''}`} onClick={(e) => { e.stopPropagation(); setAperto(true); }} aria-label={`Spiegazione: ${titolo}`}>
        <span aria-hidden="true">i</span>{eti && <small>{eti}</small>}
      </button>
      {aperto && <FoglioBasso titolo={titolo} chiudi={() => setAperto(false)}><div className="info-testo">{children}</div></FoglioBasso>}
    </>
  );
}
