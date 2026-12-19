/*
 * Chi segue la scheda (19/12/2026, doc 34, canvas FE1-FE3). «Chi segui?» è facoltativo e si salta; una proposta è una
 * riga sola in cima a Oggi; «Cosa segui» accende e spegne. Cambia solo l'ordine nel ＋: dal ＋ c'è sempre tutto.
 */
import { useState } from 'react';
import { FENOTIPI, FENOTIPI_SCELTA, type Fenotipo } from '@quadro/shared';
import { azioni } from './dati';
import { cicloDiOggi, propostaDiOggi, VOCI_SEGUE } from './fenotipi';
import type { Props } from './Modulo';
import { Lista, Testata, type Opz } from './PezziVisita';
import { FoglioBasso } from './Telefono';
import type { Comuni } from './Quadro';
import { oggiIso } from './comuni';

const NESSUNA = 'nessuna';
const lungo = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });

/** «Chi segui?» (FE1): anche più di una; «Nessuna di queste, o non so» toglie le altre. Si apre dal ＋ di Oggi o da «Cosa segui». */
export function ChiSegui({ d, personaId, chiudi, salvato, soloLettura, inBozza }: Props) {
  const scelte = d.segue.voci.filter((v) => v.origine === 'scelto' && (FENOTIPI_SCELTA as readonly string[]).includes(v.fenotipo)).map((v) => v.fenotipo as string);
  const [val, setVal] = useState<string[]>(d.segue.chiesto && !scelte.length ? [NESSUNA] : scelte);
  const [invio, setInvio] = useState(false);
  const [errore, setErrore] = useState('');
  const opz: Opz[] = FENOTIPI_SCELTA.map((k) => ({ k, t: VOCI_SEGUE[k].t, s: VOCI_SEGUE[k].s, ico: VOCI_SEGUE[k].ico }));
  const scegli = (k: string) => setVal(k === NESSUNA ? (val.includes(NESSUNA) ? [] : [NESSUNA]) : val.includes(k) ? val.filter((x) => x !== k) : [...val.filter((x) => x !== NESSUNA), k]);
  const salva = async (voci: string[]) => {
    setInvio(true); setErrore('');
    try { await azioni.sceltaSegue(personaId, voci.filter((x) => x !== NESSUNA)); await salvato(); }
    catch (x) { setErrore(x instanceof Error ? x.message : 'Non salvato'); setInvio(false); }
  };
  const bloccato = soloLettura || inBozza;
  return (
    <div className="pv">
      <Testata ico="🧭" tit="Chi segui?" sub="facoltativo · lo cambi quando vuoi" chiudi={chiudi} cima="chi-segui" />
      <div className="mbody pv-corpo">
        <p className="sg-nota">Serve solo a mettere prima, nel ＋, le cose che vi servono più spesso. Non toglie niente: dal ＋ c’è sempre tutto.</p>
        <Lista nome="Chi segui" eti="Anche più di una" multi val={val} scegli={scegli} opz={opz} />
        <Lista nome="Nessuna di queste" multi val={val} scegli={scegli} opz={[{ k: NESSUNA, t: 'Nessuna di queste, o non so', s: 'va bene così: Quadro funziona uguale', ico: '🙂' }]} />
        <p className="sg-nota">Se salti, non te lo chiediamo più all’inizio: proporremo qualcosa solo quando quello che scrivi lo rende utile, e decidi tu.</p>
        {errore && <p className="im-err" role="alert">{errore}</p>}
        {bloccato ? <p className="sg-nota">{inBozza ? 'Si potrà scegliere quando la persona avrà dato il permesso.' : 'Il tuo ruolo permette solo di leggere.'}</p>
          : <><button type="button" className="pv-avanti" disabled={invio || !val.length} onClick={() => void salva(val)}>{invio ? 'Salvo…' : 'Continua'}</button>
            {!d.segue.chiesto && <div className="pv-sotto"><button type="button" disabled={invio} onClick={() => void salva([])}>oppure <b>Salta</b></button></div>}</>}
      </div>
    </div>);
}

/** «Cosa segui» (FE3): ogni voce si accende e si spegne, con il perché; in fondo le proposte. */
export function CosaSegui({ d, personaId, chiudi, ricarica, soloLettura, inBozza, cambia }: Props) {
  const [s, setS] = useState(d.segue);
  const [errore, setErrore] = useState('');
  const fermo = Boolean(soloLettura || inBozza);
  const cambiaVoce = async (m: { fenotipo: Fenotipo; attivo: boolean } | { proposte: boolean }) => {
    setErrore('');
    try { setS(await azioni.cambiaSegue(personaId, m)); await ricarica?.(); } catch (x) { setErrore(x instanceof Error ? x.message : 'Non salvato'); }
  };
  const attive = FENOTIPI.filter((f) => s.voci.some((v) => v.fenotipo === f));
  const spente = FENOTIPI.filter((f) => !attive.includes(f));
  const perche = (f: Fenotipo) => { const v = s.voci.find((x) => x.fenotipo === f)!; const il = new Date(v.dal).toLocaleDateString('it-IT', { day: 'numeric', month: 'numeric' });
    return v.origine === 'proposto' ? `da una proposta, accettata il ${il}` : `scelto da voi il ${il}`; };
  const riga = (f: Fenotipo, on: boolean) => (
    <button key={f} type="button" role="switch" aria-checked={on} disabled={fermo} className="sg-riga" onClick={() => void cambiaVoce({ fenotipo: f, attivo: !on })}>
      <span className="pv-ico" aria-hidden="true">{VOCI_SEGUE[f].ico}</span>
      <span className="pv-t"><b>{VOCI_SEGUE[f].t}</b><small>{on ? perche(f) : VOCI_SEGUE[f].s}</small></span>
      <i className={`sg-int${on ? ' on' : ''}`} aria-hidden="true" />
    </button>);
  return (
    <div className="pv">
      <Testata ico="🧭" tit="Cosa segui" sub={`scheda di ${d.profilo.nome || 'questa persona'}`} chiudi={chiudi} cima="cosa-segui" />
      <div className="mbody pv-corpo">
        {attive.length > 0 && <><p className="sg-eti">Attive</p><div className="sg-lista">{attive.map((f) => riga(f, true))}</div></>}
        <p className="sg-eti">{attive.length ? 'Le altre' : 'Niente di attivo: il ＋ è nell’ordine di sempre'}</p>
        <div className="sg-lista">{spente.map((f) => riga(f, false))}</div>
        <p className="sg-nota">Accendere o spegnere cambia solo l’ordine nel ＋ (e, per le terapie a cicli, la riga in cima a Oggi). Non si cancella e non si nasconde niente.</p>
        <div className="sg-lista">
          <button type="button" role="switch" aria-checked={s.proposte} disabled={fermo} className="sg-riga" onClick={() => void cambiaVoce({ proposte: !s.proposte })}>
            <span className="pv-ico" aria-hidden="true">💡</span>
            <span className="pv-t"><b>Proponimi qualcosa da quello che scrivo</b><small>una proposta alla volta, in una riga in cima a Oggi</small></span>
            <i className={`sg-int${s.proposte ? ' on' : ''}`} aria-hidden="true" />
          </button>
        </div>
        {!fermo && <div className="pv-sotto"><button type="button" onClick={() => cambia({ cosa: 'chi-segui', id: null })}>rispondi di nuovo a «Chi segui?»</button></div>}
        {errore && <p className="im-err" role="alert">{errore}</p>}
      </div>
    </div>);
}

/** In cima a Oggi: «Chi segui?» finché non ha risposta, poi una proposta alla volta, poi la riga del ciclo (FE2a-c). */
export function SegueInOggi({ c }: { c: Comuni }) {
  const { d } = c, oggi = oggiIso();
  const [foglio, setFoglio] = useState(false);
  const [invio, setInvio] = useState(false);
  if (!c.puoScrivere && !d.segue.voci.some((v) => v.fenotipo === 'cicli')) return null;
  if (!d.segue.chiesto) {
    if (!c.puoScrivere) return null;
    return (
      <div className="sg-prop" style={{ borderLeftColor: 'var(--visita)' }}>
        <span aria-hidden="true">🧭</span>
        <span className="sg-prop-t"><b>Chi segui?</b> Due tocchi per mettere prima le cose giuste</span>
        <button type="button" className="sg-vedi" onClick={() => c.nuovo('chi-segui')}>Rispondi ›</button>
        <button type="button" className="sg-x" aria-label="salta: non chiederlo più" disabled={invio}
          onClick={() => { setInvio(true); void c.esegui(azioni.sceltaSegue(c.personaId, [])); }}>✕</button>
      </div>);
  }
  const p = c.puoScrivere ? propostaDiOggi(d, oggi) : null;
  const rispondi = (r: 'si' | 'non_ora' | 'mai') => { if (!p) return; setFoglio(false); setInvio(true); void c.esegui(azioni.rispostaProposta(c.personaId, p.fenotipo, r, p.chiave)).finally(() => setInvio(false)); };
  const ciclo = d.segue.voci.some((v) => v.fenotipo === 'cicli') ? cicloDiOggi(d, oggi) : null;
  return (
    <>
      {p && (
        <div className="sg-prop">
          <span aria-hidden="true">{VOCI_SEGUE[p.fenotipo].ico}</span>
          <span className="sg-prop-t"><b>Una proposta:</b> {p.titolo}</span>
          <button type="button" className="sg-vedi" onClick={() => setFoglio(true)}>Vedi ›</button>
          <button type="button" className="sg-x" aria-label="non ora" disabled={invio} onClick={() => rispondi('non_ora')}>✕</button>
        </div>)}
      {p && foglio && (
        <FoglioBasso titolo="Una proposta" chiudi={() => setFoglio(false)}>
          <div className="sg-foglio">
            <small className="sg-eti">una proposta, da quello che hai scritto</small>
            <h3>Vuoi {p.titolo}?</h3>
            <p>{p.perche} Se dici sì:</p>
            <ul>{p.aggiunge.map((x) => <li key={x}>{x}</li>)}</ul>
            <Lista nome="La tua risposta" val="" scegli={(k) => rispondi(k as 'si' | 'non_ora' | 'mai')} opz={[
              { k: 'si', t: 'Sì, aggiungile', s: 'le togli quando vuoi da «Cosa segui»', ico: '✓' },
              { k: 'non_ora', t: 'Non ora', s: 'te lo ripropongo al prossimo ciclo', ico: '⏱' },
              { k: 'mai', t: 'Non chiedermelo più', ico: '✕' }]} />
            <p className="sg-nota">Guarda solo che tipo di cose hai inserito: non legge valori né referti e non dice niente sulla salute.</p>
          </div>
        </FoglioBasso>)}
      {ciclo && (
        <div className="sg-ciclo">
          <b>Ciclo {ciclo.ciclo} · giorno {ciclo.giorno}{ciclo.durata ? ` di ${ciclo.durata}` : ''}</b>
          {ciclo.durata && ciclo.durata <= 60 && <span className="sg-giorni" aria-hidden="true">{Array.from({ length: ciclo.durata }, (_, i) => (
            <i key={i} className={i < ciclo.giorno ? (ciclo.si === null || i < ciclo.si ? 'fatto' : 'pausa-fatta') : ciclo.si !== null && i >= ciclo.si ? 'pausa' : ''} />))}</span>}
          <small>{ciclo.nome}{ciclo.si ? ` · si prende nei giorni 1-${ciclo.si}` : ''}{ciclo.prossima ? ` · prossimo: ${lungo(ciclo.prossima)}` : ''}</small>
        </div>)}
    </>);
}
