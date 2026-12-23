/*
 * «Come si fa» (19/12/2026, rifatta il 23/12/2026): l'elenco delle azioni con la ricerca, poi «In che caso sei?» quando
 * un'azione cambia da caso a caso, poi i passi con le schermate vere (nel tema scelto) e «Guarda come si fa», che li
 * scorre da soli (si ferma con un tocco; con «riduci movimento» parte ferma). Dal menu della scheda come pannello, da
 * «Account», e dal «?» come foglio, senza perdere quello che si stava scrivendo.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Fenotipo } from '@quadro/shared';
import { accantoA, cercaGuide, GRUPPI_GUIDE, GUIDE, guidePerChi, passiDi, schermata, TITOLI_ACCANTO, trovaGuida, type Accanto, type Caso, type Guida, type Passo } from './guide';
import { AI_NON_ATTIVA, AvvisoAi } from './InfoAi';
import type { Props } from './Modulo';
import { Testata } from './PezziVisita';
import { FoglioBasso } from './Telefono';
import { usePasso } from './ritorno';

const DURATA_PASSO = 3500;
const temaOra = () => (document.documentElement.dataset.theme === 'light' ? 'chiaro' : 'scuro');

/** La schermata vera di un passo, con il riquadro su ciò che si tocca. */
function Schermata({ img, grande }: { img: string; grande?: boolean }) {
  return <img className={`gu-img${grande ? ' grande' : ''}`} src={schermata(img, temaOra())} alt="" loading="lazy" width={390} height={780} />;
}

/** «Guarda come si fa»: un passo ogni 3,5 secondi, con la didascalia; ‹ › e pausa. */
function Animazione({ passi }: { passi: Passo[] }) {
  const ferma = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [n, setN] = useState(0);
  const [va, setVa] = useState(!ferma);
  useEffect(() => {
    if (!va) return;
    const t = setInterval(() => setN((x) => (x + 1) % passi.length), DURATA_PASSO);
    return () => clearInterval(t);
  }, [va, passi.length]);
  /* la prossima si scarica prima, così non arriva bianca */
  useEffect(() => { new Image().src = schermata(passi[(n + 1) % passi.length]!.img, temaOra()); }, [n, passi]);
  const p = passi[n]!;
  return (
    <div className="gu-anim">
      <button type="button" className="gu-anim-schermo" onClick={() => setVa(!va)} aria-label={va ? 'ferma l’animazione' : 'riprendi l’animazione'}>
        <Schermata key={n} img={p.img} grande />
        {!va && <span className="gu-anim-pausa" aria-hidden="true">▶</span>}
      </button>
      <div className="gu-anim-punti" aria-hidden="true">{passi.map((_, i) => <i key={i} className={i === n ? 'on' : i < n ? 'fatto' : ''} />)}</div>
      <div className="gu-anim-sotto">
        <button type="button" className="gu-tondo" onClick={() => { setVa(false); setN((n - 1 + passi.length) % passi.length); }} aria-label="passo prima">‹</button>
        <p aria-live="polite"><b>{n + 1} · {p.t}</b>{p.s && <small>{p.s}</small>}</p>
        <button type="button" className="gu-tondo" onClick={() => { setVa(false); setN((n + 1) % passi.length); }} aria-label="passo dopo">›</button>
      </div>
    </div>);
}

function Riga({ ico, t, s, su }: { ico: string; t: string; s?: string | undefined; su: () => void }) {
  return <button type="button" className="pv-r" onClick={su}><span className="pv-ico" aria-hidden="true">{ico}</span><span className="pv-t"><b>{t}</b>{s && <small>{s}</small>}</span><i aria-hidden="true">›</i></button>;
}

/** I passi di una guida in un caso. */
function Passi({ g, caso, prova, vai }: { g: Guida; caso?: Caso | undefined; prova?: (() => void) | undefined; vai: (dove: string) => void }) {
  const [anim, setAnim] = useState(false);
  const passi = useMemo(() => passiDi(g, caso), [g, caso]);
  const accanto = useMemo(() => accantoA(g, caso), [g, caso]);
  return <>
    {passi.length > 2 && <button type="button" className="pv-r" aria-expanded={anim} onClick={() => setAnim(!anim)}>
      <span className="pv-ico" aria-hidden="true">{anim ? '📝' : '▶️'}</span>
      <span className="pv-t"><b>{anim ? 'Torna ai passi' : 'Guarda come si fa'}</b><small>{anim ? 'uno sotto l’altro' : `${Math.round((passi.length * DURATA_PASSO) / 1000)} secondi, senza audio`}</small></span>
      <i aria-hidden="true">›</i>
    </button>}
    {anim ? <Animazione passi={passi} />
      : <ol className="gu-passi">{passi.map((p, i) => (
        <li key={i}><div className="gu-riga"><span className="gu-n" aria-hidden="true">{i + 1}</span><span className="gu-t"><b>{p.t}</b>{p.s && <small>{p.s}</small>}</span></div>
          <Schermata img={p.img} /></li>))}</ol>}
    <p className="sg-nota">Le persone nelle schermate sono inventate. Il riquadro rosso è dove toccare, quello tratteggiato è dove toccare dopo.</p>
    {prova && <button type="button" className="pv-avanti" onClick={prova}>Prova adesso ›</button>}
    {(['dopo', 'anche', 'invece'] as Accanto['dove'][]).map((k) => { const l = accanto.filter((a) => a.dove === k); return l.length > 0 && (
      <div key={k} className="pv-sez"><p className="pv-eti">{TITOLI_ACCANTO[k]}</p><div className="pv-l">{l.map((a) => { const v = a.vai; return v
        ? <Riga key={a.t} ico={trovaGuida(v)?.caso?.ico ?? trovaGuida(v)?.g.ico ?? '›'} t={a.t} s={a.s} su={() => vai(v)} />
        : <div key={a.t} className="gu-accanto"><b>{a.t}</b>{a.s && <small>{a.s}</small>}</div>; })}</div></div>); })}
  </>;
}

/** Una guida: se ha dei casi, prima si sceglie il proprio. `dove` è «guida» o «guida/caso». */
export function GuidaVista({ dove, vai, prova }: { dove: string; vai: (dove: string) => void; prova?: ((g: Guida) => (() => void) | undefined) | undefined }) {
  const x = trovaGuida(dove);
  if (!x) return null;
  const { g, caso } = x;
  return (
    <div className="gu" key={dove}>
      {g.nonAttiva && <AvvisoAi />}
      {g.nota && <p className="sg-nota">{g.nota}</p>}
      {g.casi && !caso ? <div className="pv-sez">
        <p className="pv-eti">In che caso sei?</p>
        <div className="pv-l">{g.casi.map((c) => <Riga key={c.id} ico={c.ico} t={c.t} s={c.s} su={() => vai(`${g.id}/${c.id}`)} />)}</div>
      </div> : <>
        {caso && <button type="button" className="gu-caso" onClick={() => vai(g.id)}><span aria-hidden="true">{caso.ico}</span><b>{caso.t}</b><i>cambia caso</i></button>}
        <Passi g={g} caso={caso} vai={vai} prova={g.prova ? prova?.(g) : undefined} />
      </>}
    </div>);
}

/** L'elenco: la ricerca, quelle per chi segui, poi a gruppi. */
export function ElencoGuide({ apri, voci = [] }: { apri: (dove: string) => void; voci?: Fenotipo[] }) {
  const [q, setQ] = useState('');
  const trovate = useMemo(() => cercaGuide(q), [q]);
  const perTe = useMemo(() => guidePerChi(voci), [voci]);
  const riga = (g: Guida) => <Riga key={g.id} ico={g.ico} t={g.t} s={g.nonAttiva ? AI_NON_ATTIVA : g.s} su={() => apri(g.id)} />;
  return (
    <div className="gu">
      <input className="pv-cerca" type="search" value={q} placeholder="🔎 Cosa vuoi fare?" aria-label="Cerca nelle guide" onChange={(e) => setQ(e.target.value)} />
      {q.trim().length > 1 ? (trovate.length
        ? <div className="pv-l" aria-live="polite">{trovate.map(({ g, caso }) => (caso
          ? <Riga key={`${g.id}/${caso.id}`} ico={caso.ico} t={caso.t} s={g.t} su={() => apri(`${g.id}/${caso.id}`)} /> : riga(g)))}</div>
        : <p className="sg-nota" aria-live="polite">Non c’è una guida con queste parole. Prova con una parola sola, per esempio «dose» o «referto». Se ti serve e manca, scrivici da «Segnala un problema».</p>)
      : <>
        {perTe.length > 0 && <div className="pv-sez"><p className="pv-eti">Per chi segui</p><div className="pv-l">{perTe.map(riga)}</div></div>}
        {GRUPPI_GUIDE.map((gr) => <div key={gr} className="pv-sez"><p className="pv-eti">{gr}</p><div className="pv-l">{GUIDE.filter((g) => g.gruppo === gr).map(riga)}</div></div>)}
      </>}
    </div>);
}

/** Icona, titolo e sottotitolo di dove si è. */
export function titoloGuide(dove: string): { ico: string; t: string; s: string } {
  const x = trovaGuida(dove);
  if (!x) return { ico: '❓', t: 'Come si fa', s: 'brevi guide, con le schermate' };
  const n = passiDi(x.g, x.caso).length;
  return { ico: x.g.ico, t: x.g.t, s: x.g.casi && !x.caso ? `${x.g.casi.length} casi` : `${n} passi` };
}
/** Indietro di un passo: dal caso ai casi, dai casi all'elenco. */
export const guidaPrima = (dove: string) => (dove.includes('/') ? dove.split('/')[0]! : '');

/** Dal menu della scheda: un pannello. «Prova adesso» apre il ＋ già al punto giusto. */
export function Guide({ richiesta, chiudi, cambia, d, soloLettura, inBozza }: Props) {
  const [dove, setDove0] = useState(richiesta.cosa.split(':')[1] ?? '');
  const setDove = (v: string) => { setDove0(v); cambia({ cosa: v ? `guide:${v}` : 'guide', id: null }); };
  const x = titoloGuide(dove);
  /* chi è arrivato qui da un'altra guida («Se invece…») con «indietro» torna a quella */
  const salti = useRef<{ da: string; a: string }[]>([]);
  const vai = (v: string) => { if (dove && v.split('/')[0] !== dove.split('/')[0]) salti.current.push({ da: dove, a: v }); setDove(v); };
  usePasso(() => { if (!dove) return false; const u = salti.current.at(-1); if (u?.a === dove) { salti.current.pop(); setDove(u.da); } else setDove(guidaPrima(dove)); return true; });
  return (
    <div className="pv">
      <Testata ico={x.ico} tit={x.t} sub={x.s} indietro={Boolean(dove)} chiudi={chiudi} cima={dove} />
      <div className="mbody pv-corpo">
        {dove ? <GuidaVista dove={dove} vai={vai} prova={(g) => (soloLettura || inBozza || !g.prova ? undefined : () => cambia(g.prova!))} /> : <ElencoGuide apri={setDove} voci={d.segue?.voci.map((v) => v.fenotipo) ?? []} />}
        {dove && <div className="pv-sotto"><button type="button" onClick={() => { salti.current = []; setDove(''); }}>‹ tutte le guide</button></div>}
      </div>
    </div>);
}

/** Dal «?»: un foglio sopra quello che si sta facendo. */
export function GuideInFoglio({ chiudi, primo }: { chiudi: () => void; primo?: string | undefined }) {
  const [dove, setDove] = useState(primo ?? '');
  useEffect(() => { document.querySelector('.gu-foglio')?.closest('.tf-foglio')?.scrollTo(0, 0); }, [dove]);
  return (
    <FoglioBasso titolo={titoloGuide(dove).t} chiudi={chiudi}>
      <div className="gu-foglio">{dove ? <><GuidaVista dove={dove} vai={setDove} /><div className="pv-sotto"><button type="button" onClick={() => setDove('')}>‹ tutte le guide</button></div></> : <ElencoGuide apri={setDove} />}</div>
    </FoglioBasso>);
}
