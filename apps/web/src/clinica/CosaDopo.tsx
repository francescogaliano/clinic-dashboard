/*
 * «Cosa viene dopo?» (14/12/2026, mockup Ord5–Ord6). Prima «È già successo / C'è da fare», poi il tipo, sempre nello
 * stesso ordine e con le icone; il «come» di una visita (di persona, al telefono…) al passo dopo. Niente più voci
 * fatte e da fare mescolate, niente «Ho sentito il medico» come tipo a parte.
 * Restituisce la chiave di «nasce:<che>» (Modulo.tsx).
 */
import { useState } from 'react';

type Lato = 'fatto' | 'dafare';
type Voce = { k: string; ico: string; t: string; s: string; col: string };
const FATTO: Voce[] = [
  { k: 'visita', ico: '🏥', t: 'Una visita', s: 'di persona, al telefono, per messaggio…', col: 'var(--visita)' },
  { k: 'esame', ico: '🔬', t: 'Un esame', s: 'del sangue, delle urine…', col: 'var(--esame)' },
  { k: 'imaging', ico: '🩻', t: 'Un esame per immagini', s: 'ecografia, radiografia, TAC…', col: 'var(--imaging)' },
  { k: 'farmaco', ico: '💊', t: 'Una medicina', s: 'iniziata, cambiata o sospesa', col: 'var(--terapia)' },
  { k: 'nota', ico: '📝', t: 'Un sintomo o un episodio', s: 'da ricordare', col: 'var(--nota)' },
];
const DAFARE: Voce[] = [
  { k: 'visita', ico: '📅', t: 'Una visita', s: 'da prenotare, o sentire il medico', col: 'var(--visita)' },
  { k: 'agenda-esame', ico: '🔬', t: 'Un esame', s: 'da prenotare o da fare', col: 'var(--esame)' },
  { k: 'agenda-imaging', ico: '🩻', t: 'Un esame per immagini', s: 'da prenotare', col: 'var(--imaging)' },
  { k: 'agenda-promemoria', ico: '📌', t: 'Un promemoria', s: 'ricetta, certificato, ritirare un referto', col: 'var(--nota)' },
];
const COME: { k: string; ico: string; t: string; s?: string }[] = [
  { k: 'presenza', ico: '🏥', t: 'Di persona', s: 'in studio o in ospedale' }, { k: 'telefono', ico: '📞', t: 'Al telefono' },
  { k: 'messaggio', ico: '✉️', t: 'Con un messaggio o una email' }, { k: 'video', ico: '🎥', t: 'In video' },
];

export function CosaDopo({ vai, partenza = 'dafare', sopra }: { vai: (che: string) => void; partenza?: Lato;
  /** una scelta in più in cima (dalla visita: «esami, medicine o controlli che ha chiesto») */
  sopra?: { ico: string; t: string; s: string; fai: () => void } }) {
  const [lato, setLato] = useState<Lato>(partenza);
  const [come, setCome] = useState(false);
  const scegliCome = (k: string) => vai(lato === 'fatto' ? (k === 'presenza' ? 'evento' : `sentito-${k}`) : k === 'presenza' ? 'agenda-visita' : 'agenda-sentire');
  if (come) return <div className="cd">
    <button type="button" className="tf-link cd-indietro" onClick={() => setCome(false)}>‹ {lato === 'fatto' ? 'È già successo' : 'C’è da fare'} · una visita</button>
    <p className="gd-sotto">Come?</p>
    <div className="gd-lista">{COME.map((x) => <button key={x.k} type="button" onClick={() => scegliCome(x.k)}>
      <span className="gd-l-ico" aria-hidden="true" style={{ ['--t' as string]: 'var(--visita)' }}>{x.ico}</span>
      <span className="gd-l-t"><b>{x.t}</b>{x.s && <small>{x.s}</small>}</span><span className="tf-vai" aria-hidden="true">›</span></button>)}</div>
  </div>;
  return <div className="cd">
    <div className="cd-lati" role="tablist" aria-label="Fatto o da fare">
      {([['fatto', 'È già successo'], ['dafare', 'C’è da fare']] as [Lato, string][]).map(([k, t]) => (
        <button key={k} type="button" role="tab" aria-selected={lato === k} className={lato === k ? 'on' : undefined} onClick={() => setLato(k)}>{t}</button>))}
    </div>
    {sopra && lato === 'dafare' && <div className="gd-lista cd-sopra"><button type="button" onClick={sopra.fai}>
      <span className="gd-l-ico" aria-hidden="true">{sopra.ico}</span><span className="gd-l-t"><b>{sopra.t}</b><small>{sopra.s}</small></span><span className="tf-vai" aria-hidden="true">›</span></button></div>}
    <div className="gd-lista">{(lato === 'fatto' ? FATTO : DAFARE).map((x) => <button key={x.k} type="button" onClick={() => (x.k === 'visita' ? setCome(true) : vai(x.k))}>
      <span className="gd-l-ico" aria-hidden="true" style={{ ['--t' as string]: x.col }}>{x.ico}</span>
      <span className="gd-l-t"><b>{x.t}</b><small>{x.s}</small></span><span className="tf-vai" aria-hidden="true">›</span></button>)}</div>
  </div>;
}
