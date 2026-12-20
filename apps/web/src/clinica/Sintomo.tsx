/*
 * Il sintomo nel tempo (0056, 20/12/2026; mockup SI2–SI3).
 * In cima alla scheda di un sintomo: com'è adesso (in corso da…, finito il…), «Aggiorna come va» ed «È finito»;
 * poi «Come va», un punto per aggiornamento, e le medicine prese per il sintomo, ognuna con la sua dose e il suo
 * periodo, che portano alla cura in lista. Il fastidio è come lo racconta chi scrive: nessun giudizio (regola 5).
 */
import { useState } from 'react';
import { z } from 'zod';
import { NOMI_DURATA, type Evento } from '@quadro/shared';
import { chiama, messaggio, post } from '../api';
import { corto, oggiIso } from './comuni';
import { Lista } from './PezziVisita';
import { Testo } from './Guidato';
import type { Comuni } from './Quadro';

const ANDA: Record<string, [string, string]> = { inizio: ['è cominciato', '⚡'], meglio: ['meglio', '🟢'], uguale: ['uguale', '⚪'], peggio: ['peggio', '🔴'], finito: ['è finito', '✅'] };
const giorni = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const quandoT = (q: string) => `${corto(q.slice(0, 10))}${q.length > 10 ? `, ${q.slice(11, 16)}` : ''}`;

export function SintomoNelTempo({ e, c }: { e: Evento; c: Comuni }) {
  const { d, puoScrivere, esegui, vai } = c;
  const [foglio, setFoglio] = useState<'come' | 'finito' | null>(null);
  const oggi = oggiIso();
  const inCorso = e.durata === 'in_corso';
  const stato = inCorso ? `In corso da ${Math.max(0, giorni(e.data, oggi))} ${giorni(e.data, oggi) === 1 ? 'giorno' : 'giorni'}` : e.data_fine ? `Durato dal ${corto(e.data)} al ${corto(e.data_fine)}` : NOMI_DURATA[e.durata] || '';
  const nomeF = (id: string) => d.farmaci.find((f) => f.id === id)?.nome ?? 'una medicina';
  const preseDi = (uso: string) => e.decorso.filter((x) => x.prese.includes(uso)).length;
  if (!stato && !e.usi.length && !e.decorso.length && !e.rimedio) return puoScrivere ? <section className="im-sez"><h3>Nel tempo</h3>
    <button type="button" className="im-r" onClick={() => setFoglio('come')}><i aria-hidden="true">📝</i><span><b>Aggiorna come va</b><span className="im-s">meglio, uguale, peggio, oppure è finito</span></span></button>
    {foglio && <AggiornaCome e={e} c={c} finito={foglio === 'finito'} chiudi={() => setFoglio(null)} />}</section> : null;
  return <>
    {stato && <div className={`im-adesso ${inCorso ? 'ambra' : 'verde'}`}><span className="im-s">Adesso</span><b>{stato}</b>
      {e.decorso[0] && e.decorso[0].andamento !== 'inizio' && <span>ultimo aggiornamento {quandoT(e.decorso[0].quando)}: {ANDA[e.decorso[0].andamento]?.[0]}</span>}
      {puoScrivere && inCorso && <><button type="button" className="im-btn" onClick={() => setFoglio('come')}>📝 Aggiorna come va</button>
        <button type="button" className="tf-link im-altro" onClick={() => setFoglio('finito')}>✅ È finito</button></>}
      {puoScrivere && !inCorso && e.durata && <button type="button" className="tf-link im-altro" onClick={() => setFoglio('come')}>📝 aggiungi un aggiornamento</button>}
    </div>}

    {e.decorso.length > 0 && <section className="im-sez"><h3>Come va · dal più recente</h3>
      {e.decorso.map((x) => <div key={x.id} className="im-r sn-punto">
        <i aria-hidden="true">{ANDA[x.andamento]?.[1]}</i>
        <span><b>{quandoT(x.quando)} · {ANDA[x.andamento]?.[0]}</b>
          <span className="im-s">{[x.fastidio !== null && `fastidio ${x.fastidio} su 10`, x.prese.length && `presa ${x.prese.map((u) => nomeF(e.usi.find((y) => y.id === u)?.farmaco_id ?? '')).join(', ')}`, x.rimedio, x.nota].filter(Boolean).join(' · ') || ' '}</span></span>
        {puoScrivere && x.andamento !== 'inizio' && <button type="button" className="tf-link" onClick={() => void esegui(chiama(z.unknown(), `/api/decorso/${x.id}`, { method: 'DELETE' }))}>{x.andamento === 'finito' ? 'riapri' : 'togli'}</button>}
      </div>)}
    </section>}

    {(e.usi.length > 0 || e.rimedio) && <section className="im-sez"><h3>Cosa si è fatto{puoScrivere && <button type="button" className="im-mod-t" onClick={() => c.modifica('eventi:fatto', e.id)}>cambia</button>}</h3>
      {e.usi.map((u) => <button key={u.id} type="button" className="im-r" onClick={() => vai('cure', u.farmaco_id)}>
        <i aria-hidden="true">💊</i>
        <span><b>{nomeF(u.farmaco_id)}</b>
          <span className="im-s">{[u.dose, u.quanto, u.al ? `dal ${corto(u.dal)} al ${corto(u.al)}` : `dal ${corto(u.dal)}`, preseDi(u.id) && `${preseDi(u.id)} ${preseDi(u.id) === 1 ? 'presa' : 'prese'} in più`].filter(Boolean).join(' · ')} · apre la cura</span></span>
        <em aria-hidden="true">›</em></button>)}
      {e.rimedio && <div className="im-r"><i aria-hidden="true">🧊</i><span><b>{e.rimedio}</b><span className="im-s">rimedio senza medicine</span></span></div>}
    </section>}
    {foglio && <AggiornaCome e={e} c={c} finito={foglio === 'finito'} chiudi={() => setFoglio(null)} />}
  </>;
}

/** «Come va adesso?»: un punto nuovo nel decorso. Con «è finito» il sintomo si chiude. */
function AggiornaCome({ e, c, finito, chiudi }: { e: Evento; c: Comuni; finito: boolean; chiudi: () => void }) {
  const ora = new Date();
  const [andamento, setAndamento] = useState(finito ? 'finito' : '');
  const [giorno, setGiorno] = useState(oggiIso());
  const [oraT, setOraT] = useState(ora.toTimeString().slice(0, 5));
  const [fastidio, setFastidio] = useState<number | null>(null);
  const [prese, setPrese] = useState<string[]>([]);
  const [rimedio, setRimedio] = useState('');
  const [nota, setNota] = useState('');
  const [errore, setErrore] = useState('');
  const [invio, setInvio] = useState(false);
  const nomeF = (id: string) => c.d.farmaci.find((f) => f.id === id)?.nome ?? 'una medicina';
  const manda = async () => {
    setInvio(true); setErrore('');
    try {
      await chiama(z.unknown(), `/api/eventi/${e.id}/decorso`, post({ quando: oraT ? `${giorno}T${oraT}` : giorno, andamento, fastidio, prese, rimedio, nota }));
      await c.esegui(Promise.resolve()); chiudi();
    } catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
  };
  return <div className="ov" role="dialog" aria-modal="true" aria-label="Come va adesso?" onClick={(x) => { if (x.target === x.currentTarget) chiudi(); }}>
    <div className="modal" style={{ maxWidth: 560 }}>
      <div className="mhead"><h2>Come va adesso?</h2><button type="button" className="icon" aria-label="chiudi" onClick={chiudi}>✕</button></div>
      <div className="mbody pv-corpo">
        <p className="pv-nota">{e.tit}</p>
        <Lista nome="Rispetto a prima" eti="Rispetto a prima" val={andamento} scegli={setAndamento} opz={[
          { k: 'meglio', t: 'Meglio', ico: '🟢' }, { k: 'uguale', t: 'Uguale', ico: '⚪' }, { k: 'peggio', t: 'Peggio', ico: '🔴' },
          { k: 'finito', t: 'È finito', s: 'chiude il sintomo con questo giorno', ico: '✅' }]} />
        <div className="gd-due"><Testo eti="Giorno" tipo="date" val={giorno} metti={setGiorno} /><Testo eti="Ora · se la sai" tipo="time" val={oraT} metti={setOraT} /></div>
        {andamento !== 'finito' && <>
          <p className="pv-domanda"><b>Quanto dà fastidio?</b> se vuoi, da 0 (niente) a 10</p>
          <div className="sn-scala" role="radiogroup" aria-label="fastidio da 0 a 10">{Array.from({ length: 11 }, (_, i) => <button key={i} type="button" role="radio" aria-checked={fastidio === i} onClick={() => setFastidio(fastidio === i ? null : i)}>{i}</button>)}</div>
        </>}
        {e.usi.length > 0 && <Lista nome="Prese adesso" eti="Hai preso qualcosa?" multi val={prese} scegli={(k) => setPrese(prese.includes(k) ? prese.filter((x) => x !== k) : [...prese, k])}
          opz={e.usi.map((u) => ({ k: u.id, t: nomeF(u.farmaco_id), s: [u.dose, 'segna una presa'].filter(Boolean).join(' · '), ico: '💊' }))} />}
        <Testo eti="Un rimedio · se ne hai usato uno" val={rimedio} metti={setRimedio} ph="per esempio impacco freddo" />
        <Testo lungo eti="Con parole tue · se vuoi" val={nota} metti={setNota} />
        {e.usi.length === 0 && <p className="pv-nota">Una medicina nuova per questo sintomo si aggiunge da «Cosa si è fatto» › cambia.</p>}
        {errore && <p className="im-err" role="alert">{errore}</p>}
        <button type="button" className="pv-avanti" disabled={!andamento || invio} onClick={() => void manda()}>{invio ? 'Salvo…' : andamento === 'finito' ? 'Segna che è finito' : 'Aggiungi'}</button>
      </div>
    </div>
  </div>;
}
