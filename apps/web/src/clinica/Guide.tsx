/*
 * «Come si fa» (19/12/2026, canvas GU1-GU3): l'elenco delle guide, una guida a punti con le miniature, e «Guarda come si
 * fa», che scorre i passi da sola (si ferma con un tocco; con «riduci movimento» parte ferma). Dal menu della scheda come
 * pannello; dal «?» del ＋ come foglio, senza perdere quello che si stava scrivendo.
 */
import { useEffect, useState } from 'react';
import { GRUPPI_GUIDE, GUIDE, type Guida, type Mini } from './guide';
import type { Props } from './Modulo';
import { Testata } from './PezziVisita';
import { FoglioBasso } from './Telefono';
import { usePasso } from './ritorno';

const DURATA_PASSO = 3500;

/** La miniatura di una schermata: righe, una evidenziata, e il cerchio dove toccare. */
export function MiniSchermo({ m, grande }: { m: Mini; grande?: boolean }) {
  const righe = m.righe ?? [];
  const tocco = m.piu && m.hl === undefined ? 'piu' : m.nome ? 'nome' : m.salva && m.hl === undefined ? 'salva' : m.schede ? 'schede' : m.hl !== undefined ? `r${m.hl}` : '';
  return (
    <span className={`gu-mini${grande ? ' grande' : ''}`} aria-hidden="true">
      <i className={`gu-m-nome${m.nome ? ' on' : ''}`} />
      {righe.map((c, i) => <i key={i} className={`gu-m-riga${m.hl === i ? ' on' : ''}`} style={{ ['--c' as string]: c }} />)}
      {m.salva && <i className={`gu-m-salva${tocco === 'salva' ? ' on' : ''}`} />}
      {m.piu && <i className="gu-m-piu">＋</i>}
      {m.schede && <i className="gu-m-schede"><b /><b className="on" /><b /><b /></i>}
      {tocco && <i className={`gu-m-tocco ${tocco}`} style={tocco.startsWith('r') ? { ['--r' as string]: Number(tocco.slice(1)) } : undefined} />}
    </span>);
}

/** «Guarda come si fa»: un passo ogni 3,5 secondi, con la didascalia; ‹ › e pausa. */
function Animazione({ g }: { g: Guida }) {
  const ferma = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [n, setN] = useState(0);
  const [va, setVa] = useState(!ferma);
  useEffect(() => {
    if (!va) return;
    const t = setInterval(() => setN((x) => (x + 1) % g.passi.length), DURATA_PASSO);
    return () => clearInterval(t);
  }, [va, g.passi.length]);
  const p = g.passi[n]!;
  return (
    <div className="gu-anim">
      <button type="button" className="gu-anim-schermo" onClick={() => setVa(!va)} aria-label={va ? 'ferma l’animazione' : 'riprendi l’animazione'}>
        <MiniSchermo key={n} m={p.m} grande />
        {!va && <span className="gu-anim-pausa" aria-hidden="true">▶</span>}
      </button>
      <div className="gu-anim-punti" aria-hidden="true">{g.passi.map((_, i) => <i key={i} className={i === n ? 'on' : i < n ? 'fatto' : ''} />)}</div>
      <div className="gu-anim-sotto">
        <button type="button" className="gu-tondo" onClick={() => { setVa(false); setN((n - 1 + g.passi.length) % g.passi.length); }} aria-label="passo prima">‹</button>
        <p aria-live="polite"><b>{n + 1} · {p.t}</b>{p.s && <small>{p.s}</small>}</p>
        <button type="button" className="gu-tondo" onClick={() => { setVa(false); setN((n + 1) % g.passi.length); }} aria-label="passo dopo">›</button>
      </div>
    </div>);
}

/** Una guida: «Guarda come si fa» in cima, poi i passi a punti con le miniature. */
export function GuidaVista({ g, prova }: { g: Guida; prova?: (() => void) | undefined }) {
  const [anim, setAnim] = useState(false);
  return (
    <div className="gu">
      {g.nota && <p className="sg-nota">{g.nota}</p>}
      <button type="button" className="pv-r" aria-expanded={anim} onClick={() => setAnim(!anim)}>
        <span className="pv-ico" aria-hidden="true">{anim ? '📝' : '▶️'}</span>
        <span className="pv-t"><b>{anim ? 'Torna ai passi' : 'Guarda come si fa'}</b><small>{anim ? 'la guida a punti' : `${Math.round((g.passi.length * DURATA_PASSO) / 1000)} secondi, senza audio`}</small></span>
        <i aria-hidden="true">›</i>
      </button>
      {anim ? <Animazione g={g} />
        : <ol className="gu-passi">{g.passi.map((p, i) => (
          <li key={i}><span className="gu-n" aria-hidden="true">{i + 1}</span><span className="gu-t"><b>{p.t}</b>{p.s && <small>{p.s}</small>}</span><MiniSchermo m={p.m} /></li>))}</ol>}
      <p className="sg-nota">Le miniature sono disegni delle schermate; il cerchio è dove toccare.</p>
      {prova && g.prova && <button type="button" className="pv-avanti" onClick={prova}>Prova adesso ›</button>}
    </div>);
}

/** L'elenco, a gruppi. */
export function ElencoGuide({ apri }: { apri: (id: string) => void }) {
  return (
    <div className="gu">
      {GRUPPI_GUIDE.map((gr) => (
        <div key={gr} className="pv-sez">
          <p className="pv-eti">{gr}</p>
          <div className="pv-l">{GUIDE.filter((g) => g.gruppo === gr).map((g) => (
            <button key={g.id} type="button" className="pv-r" onClick={() => apri(g.id)}>
              <span className="pv-ico" aria-hidden="true">{g.ico}</span>
              <span className="pv-t"><b>{g.t}</b><small>{g.passi.length} passi · ▶ animazione</small></span>
              <i aria-hidden="true">›</i>
            </button>))}</div>
        </div>))}
    </div>);
}

/** Dal menu della scheda: un pannello. «Prova adesso» apre il ＋ già al punto giusto. */
export function Guide({ richiesta, chiudi, cambia, soloLettura, inBozza }: Props) {
  const [id, setId] = useState(richiesta.cosa.split(':')[1] ?? '');
  const g = GUIDE.find((x) => x.id === id);
  usePasso(() => { if (!id) return false; setId(''); return true; });
  return (
    <div className="pv">
      <Testata ico={g?.ico ?? '❓'} tit={g?.t ?? 'Come si fa'} sub={g ? `${g.passi.length} passi` : 'brevi guide, con le immagini'} indietro={Boolean(g)} chiudi={chiudi} cima={id} />
      <div className="mbody pv-corpo">
        {g ? <GuidaVista g={g} prova={soloLettura || inBozza || !g.prova ? undefined : () => cambia(g.prova!)} /> : <ElencoGuide apri={setId} />}
        {g && <div className="pv-sotto"><button type="button" onClick={() => setId('')}>‹ tutte le guide</button></div>}
      </div>
    </div>);
}

/** Dal «?» del ＋: un foglio sopra quello che si sta facendo. */
export function GuideInFoglio({ chiudi, primo }: { chiudi: () => void; primo?: string }) {
  const [id, setId] = useState(primo ?? '');
  const g = GUIDE.find((x) => x.id === id);
  return (
    <FoglioBasso titolo={g?.t ?? 'Come si fa'} chiudi={chiudi}>
      {g ? <><GuidaVista g={g} /><div className="pv-sotto"><button type="button" onClick={() => setId('')}>‹ tutte le guide</button></div></> : <ElencoGuide apri={setId} />}
    </FoglioBasso>);
}
