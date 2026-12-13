/*
 * «A cosa serve questo esame?» (13/12/2026, mockup Diag1–Diag5). Al posto della sola lista di diagnosi:
 * una domanda, quattro risposte, poi solo quello che serve a quella risposta.
 *   segue   → le diagnosi più vicine con il perché, sotto le altre, «＋ Un'altra diagnosi»
 *   nuovo   → nasce la diagnosi, con le parole del referto, già legata all'esame
 *   capire  → il motivo e il disturbo già scritto: nessuna diagnosi inventata, l'esame resta «da capire»
 *   non_so  → diventa una domanda per il medico
 * Le proposte vengono solo da cose registrate; Quadro non giudica valori né gravità (regola 5).
 */
import { useState } from 'react';
import { z } from 'zod';
import type { Condizione, Evento } from '@quadro/shared';
import { chiama, messaggio, post } from '../api';
import { corto } from './comuni';
import type { Aree } from './comuni';
import { azioni, type Dati } from './dati';
import { NUOVO, Scelte, Testo, nomeNuovo } from './Guidato';
import { FoglioBasso } from './Telefono';

export type Scopo = '' | 'segue' | 'nuovo' | 'capire' | 'non_so';
export type Certezza = '' | 'certo' | 'da_confermare';
export type StatoScopo = { scopo: Scopo; segue: string[]; nome: string; certezza: Certezza; area: string; motivo: string; disturbo: string };
export const scopoVuoto = (): StatoScopo => ({ scopo: '', segue: [], nome: '', certezza: '', area: '', motivo: '', disturbo: '' });

/** Di cosa si parla: l'esame (anche non ancora salvato) con le sue aree, il medico e il passo da cui nasce. */
export type Riferimento = { id?: string; aree: string[]; medico_id: string | null; origine_id: string | null };

/** Le diagnosi in ordine: prima le vicine, ognuna con il suo perché; le altre dopo, senza perché. */
export function ordinaDiagnosi(d: Dati, aree: Aree, x: Riferimento) {
  const radice = (id: string | null) => { let e = id ? d.eventi.find((v) => v.id === id) : undefined; let n = 0;
    while (e?.origine_id && n++ < 20) e = d.eventi.find((v) => v.id === e!.origine_id) ?? e; return e?.id ?? null; };
  const mia = radice(x.origine_id ?? x.id ?? null);
  return d.condizioni.filter((p) => p.stato !== 'risolto').map((p) => {
    const nata = p.origine_id ? d.eventi.find((e) => e.id === p.origine_id) : undefined;
    const perche = [
      x.aree.includes(p.area) ? `stessa parte del corpo (${aree.nome(p.area).split(',')[0]!.toLowerCase()})` : '',
      x.medico_id && nata?.medico_id === x.medico_id ? `stesso medico: ${d.medici.find((m) => m.id === x.medico_id)?.nome ?? ''}` : '',
      mia && nata && radice(nata.id) === mia ? `stesso percorso: nasce da «${nata.tit}» del ${corto(nata.data)}` : '',
      x.id && p.analita_id && d.misure.some((m) => m.evento_id === x.id && m.analita_id === p.analita_id) ? 'contiene il valore che segui' : '',
    ].filter(Boolean).join(' · ');
    return { p, perche, peso: perche ? 1 : 2 };
  }).sort((a, b) => a.peso - b.peso);
}

const RISPOSTE_SCOPO = [
  { k: 'segue', t: 'Segue una diagnosi che c’è già', s: 'per esempio il controllo del colesterolo' },
  /* 13/12/2026: niente più «Ha trovato qualcosa di nuovo»: un esame non fa nascere diagnosi, la dice il medico in una visita */
  { k: 'capire', t: 'Serve a capire cosa c’è', s: 'non c’è ancora una diagnosi: resta scritto il motivo' },
  { k: 'non_so', t: 'Non lo so', s: 'diventa una domanda da portare al medico' },
];

/** Il riassunto per la riga del modulo («A cosa serve: …»). */
export function testoScopo(st: StatoScopo, d: Dati) {
  if (st.scopo === 'segue') return st.segue.length ? `Segue: ${st.segue.map((k) => d.condizioni.find((p) => p.id === k)?.nome ?? nomeNuovo(k)).join(', ')}` : 'Segue una diagnosi: quale?';
  if (st.scopo === 'nuovo') return st.nome.trim() ? `Ha trovato: ${st.nome.trim()}${st.certezza === 'da_confermare' ? ' (da confermare)' : ''}` : 'Ha trovato qualcosa: cosa?';
  if (st.scopo === 'capire') return `Da capire${st.motivo.trim() ? `: ${st.motivo.trim()}` : ''}`;
  if (st.scopo === 'non_so') return 'Non lo so: da chiedere al medico';
  return null;
}

/** Il corpo della domanda: la scelta, poi solo le domande di quella risposta. */
export function CorpoScopo({ d, aree, st, metti, x, soloRisposta }: {
  d: Dati; aree: Aree; st: StatoScopo; metti: (v: Partial<StatoScopo>) => void; x: Riferimento;
  /** per la risposta a un «da capire»: solo «ha trovato» o «segue» */
  soloRisposta?: boolean;
}) {
  const ord = ordinaDiagnosi(d, aree, x);
  const vicine = ord.filter((o) => o.peso === 1), altre = ord.filter((o) => o.peso === 2);
  const disturbi = d.eventi.filter((e) => e.tipo === 'nota' && e.id !== x.id).slice(0, 8);
  const tog = (k: string) => metti({ segue: st.segue.includes(k) ? st.segue.filter((v) => v !== k) : [...st.segue, k] });
  const areaProposta = st.area || x.aree[0] || '';
  return <>
    {!soloRisposta && <Scelte nome="A cosa serve" val={st.scopo} scegli={(k) => metti({ scopo: st.scopo === k ? '' : k as Scopo })} opz={RISPOSTE_SCOPO} />}
    {st.scopo === 'segue' && <>
      {vicine.length > 0 && <><p className="gd-sotto">Le più vicine, con il perché</p>
        <Scelte multi nome="Diagnosi vicine" val={st.segue} scegli={tog} opz={vicine.map(({ p, perche }) => ({ k: p.id, t: `${aree.icona(p.area)} ${p.nome}`, s: perche }))} /></>}
      <p className="gd-sotto">{vicine.length ? 'Le altre' : 'Quale?'}</p>
      <Scelte multi nome="Altre diagnosi" val={st.segue} scegli={tog} opz={altre.map(({ p }) => ({ k: p.id, t: p.nome }))} />
      <p className="gd-sotto">Le proposte vengono solo da cose registrate. Quadro non decide: scegli tu. Un esame può valere per più diagnosi.</p>
    </>}
    {st.scopo === 'nuovo' && <>
      <Testo eti="Il nome, con le parole del referto" val={st.nome} metti={(v) => metti({ nome: v })} ph="per esempio Nodulo al lobo superiore destro" />
      <p className="gd-sotto">Come lo dice il referto</p>
      <Scelte nome="Certezza" val={st.certezza} scegli={(k) => metti({ certezza: st.certezza === k ? '' : k as Certezza })} opz={[
        { k: 'certo', t: 'Lo dice come certo' },
        { k: 'da_confermare', t: 'Lo dice come sospetto, da confermare', s: 'resta «da confermare» finché un altro passo non lo chiarisce' },
        { k: '', t: 'Non lo so' }]} />
      <p className="gd-sotto">Parte del corpo</p>
      <div className="sc-aree">{[...d.aree].sort((a, b) => Number(b.id === areaProposta) - Number(a.id === areaProposta)).map((a) => (
        <button key={a.id} type="button" className={areaProposta === a.id ? 'on' : undefined} aria-pressed={areaProposta === a.id} onClick={() => metti({ area: a.id })}>
          {aree.icona(a.id)} {a.nome.split(',')[0]}</button>))}</div>
      <p className="gd-sotto">Nasce la diagnosi, già legata a questo esame. Nessun giudizio sul valore o sulla gravità: solo quello che è scritto.</p>
    </>}
    {st.scopo === 'capire' && <>
      <Testo eti="Il motivo, con le parole del medico o della richiesta" val={st.motivo} metti={(v) => metti({ motivo: v })} ph="per esempio capire il nodulo visto alla TAC" />
      {disturbi.length > 0 && <><p className="gd-sotto">Per un disturbo già scritto?</p>
        <Scelte nome="Disturbo" val={st.disturbo} scegli={(k) => metti({ disturbo: st.disturbo === k ? '' : k })}
          opz={disturbi.map((e) => ({ k: e.id, t: e.tit || 'Sintomo', s: `sintomo · ${corto(e.data)}` }))} /></>}
      <p className="gd-sotto">Non si inventa una diagnosi: l’esame resta «da capire». Quando arriva la risposta, dalla sua scheda dici cosa è venuto fuori.</p>
    </>}
    {st.scopo === 'non_so' && <p className="gd-sotto">Resta fra le domande da portare al medico; la risposta si scrive dopo, dalla scheda dell’esame.</p>}
  </>;
}

/** Cosa va nell'evento stesso. */
export const campiScopo = (st: StatoScopo) => ({
  scopo: st.scopo, scopo_motivo: st.scopo === 'capire' ? st.motivo.trim() : '', scopo_disturbo: st.scopo === 'capire' ? st.disturbo || null : null,
});

const Id = z.object({ id: z.string() }).passthrough();
/** Dopo aver salvato l'evento: i legami alle diagnosi e le diagnosi nuove. Restituisce le diagnosi toccate. */
export async function dopoScopo(st: StatoScopo, eventoId: string, personaId: string, d: Dati, data: string, areeEvento: string[], conDisturbo: string | null = null) {
  const toccate: string[] = [];
  const area = (preferita?: string) => preferita || areeEvento[0] || d.aree.find((a) => a.id === 'generale')?.id || d.aree[0]?.id || 'generale';
  if (st.scopo === 'segue') {
    for (const k of st.segue) {
      const id = nomeNuovo(k) ? (await chiama(Id, `/api/persone/${personaId}/condizioni`, post({ nome: nomeNuovo(k), area: area(), dal: data }))).id : k;
      await azioni.collegaReferto(id, eventoId); toccate.push(id);
      if (conDisturbo) await azioni.collegaReferto(id, conDisturbo);
    }
  }
  if (st.scopo === 'nuovo' && st.nome.trim()) {
    const id = (await chiama(Id, `/api/persone/${personaId}/condizioni`, post({ nome: st.nome.trim(), area: area(st.area), dal: data, certezza: st.certezza, origine_id: eventoId }))).id;
    toccate.push(id);
    if (conDisturbo) await azioni.collegaReferto(id, conDisturbo);
  }
  return toccate;
}
export const scopoValido = (st: StatoScopo) => (st.scopo === 'segue' && !st.segue.length ? 'Scegli quale diagnosi segue, o «＋ Un’altra diagnosi».'
  : st.scopo === 'nuovo' && !st.nome.trim() ? 'Scrivi cosa ha trovato, con le parole del referto.' : '');

/* ---------------------------------------------------------------------- nella scheda */
const ETI = { segue: 'Segue una diagnosi', nuovo: 'Ha trovato qualcosa di nuovo', capire: 'Da capire', non_so: 'Da chiedere al medico' } as const;

/** La parte «A cosa serve» della scheda di un esame o di una visita. */
export function ACosaServe({ e, d, aree, personaId, puoScrivere, esegui, vai, scriviConclusione }: {
  e: Evento; d: Dati; aree: Aree; personaId: string; puoScrivere: boolean; esegui: (p: Promise<unknown>) => Promise<void>; vai: (dove: string, id?: string) => void;
  scriviConclusione?: () => void;
}) {
  const [foglio, setFoglio] = useState<null | 'scopo' | 'trovato' | 'segue'>(null);
  const sue = d.condizioni.filter((p) => p.referti.includes(e.id));
  const nate = d.condizioni.filter((p) => p.origine_id === e.id);
  const disturbo = e.scopo_disturbo ? d.eventi.find((x) => x.id === e.scopo_disturbo) : null;
  const risposta = (r: 'trovato' | 'segue' | 'niente' | '') => esegui(azioni.modifica('eventi', e.id, { risposta: r }));
  const diag = (p: Condizione) => <button key={p.id} type="button" className="sc-diag" onClick={() => vai('condizione', p.id)}>{aree.icona(p.area)} {p.nome}{p.certezza === 'da_confermare' && <small> · da confermare</small>}</button>;
  return (
    <section id={`scopo-${e.id}`} className={`sc-box${e.scopo === 'capire' && !e.risposta ? ' aperto' : ''}`} aria-label="A cosa serve">
      <div className="sc-testa"><small>A cosa serve</small>{puoScrivere && <button type="button" className="tf-link" onClick={() => setFoglio('scopo')}>{e.scopo ? 'Cambia' : 'Dillo'}</button>}</div>
      {!e.scopo ? <p className="sc-vuoto">Non è detto. {sue.length ? `Collegato a: ${sue.map((p) => p.nome).join(', ')}.` : ''}</p>
        : <b className="sc-tit">{e.scopo === 'capire' ? '🔍' : e.scopo === 'nuovo' ? '✳️' : e.scopo === 'segue' ? '⚕' : '❓'} {ETI[e.scopo]}{e.scopo === 'capire' && e.scopo_motivo ? `: ${e.scopo_motivo}` : ''}</b>}
      {disturbo && <button type="button" className="sc-dist" onClick={() => vai('storia', disturbo.id)}>per «{disturbo.tit}» · sintomo del {corto(disturbo.data)}</button>}
      {(e.scopo === 'segue' || e.scopo === 'nuovo' || e.risposta === 'trovato' || e.risposta === 'segue') && (nate.length + sue.length > 0) &&
        <div className="sc-diagnosi">{[...new Map([...nate, ...sue].map((p) => [p.id, p])).values()].map(diag)}</div>}
      {e.scopo === 'capire' && e.risposta && <p className="sc-risp">{e.risposta === 'trovato' ? 'Il referto è arrivato: la conclusione sta nell’esame.' : e.risposta === 'segue' ? 'Risposta: segue una diagnosi che c’è già.' : 'Risposta: non ha trovato niente.'}
        {puoScrivere && <button type="button" className="tf-link" onClick={() => void risposta('')}>riapri</button>}</p>}
      {e.scopo === 'capire' && !e.risposta && puoScrivere && <>
        <p className="sc-dom">È arrivata la risposta?</p>
        <div className="sc-scelte">
          <button type="button" onClick={() => { void risposta('trovato'); scriviConclusione?.(); }}><b>È arrivato il referto</b><small>scrivi la sua conclusione: resta nell’esame, niente da gestire</small></button>
          <button type="button" onClick={() => setFoglio('segue')}><b>Segue una diagnosi che c’è già</b><small>si collega</small></button>
          <button type="button" onClick={() => void risposta('niente')}><b>Non ha trovato niente</b><small>resta scritto{disturbo ? ', il disturbo resta aperto' : ''}</small></button>
        </div></>}
      {foglio && <FoglioScopo e={e} d={d} aree={aree} personaId={personaId} modo={foglio} esegui={esegui} chiudi={() => setFoglio(null)} />}
    </section>
  );
}

function FoglioScopo({ e, d, aree, personaId, modo, esegui, chiudi }: {
  e: Evento; d: Dati; aree: Aree; personaId: string; modo: 'scopo' | 'trovato' | 'segue'; esegui: (p: Promise<unknown>) => Promise<void>; chiudi: () => void;
}) {
  const [st, setSt] = useState<StatoScopo>(() => modo === 'scopo'
    ? { ...scopoVuoto(), scopo: e.scopo, motivo: e.scopo_motivo, disturbo: e.scopo_disturbo ?? '', segue: d.condizioni.filter((p) => p.referti.includes(e.id) && p.origine_id !== e.id).map((p) => p.id) }
    : { ...scopoVuoto(), scopo: modo === 'trovato' ? 'nuovo' : 'segue' });
  const [errore, setErrore] = useState('');
  const [invio, setInvio] = useState(false);
  const metti = (v: Partial<StatoScopo>) => setSt((x) => ({ ...x, ...v }));
  const x: Riferimento = { id: e.id, aree: e.aree, medico_id: e.medico_id, origine_id: e.origine_id };
  async function salva() {
    const no = scopoValido(st); if (no) { setErrore(no); return; }
    setInvio(true); setErrore('');
    try {
      await esegui((async () => {
        if (modo === 'scopo') {
          await azioni.modifica('eventi', e.id, campiScopo(st));
          /* le diagnosi scelte per «segue»: si tolgono quelle non più scelte, si aggiungono le nuove */
          if (st.scopo === 'segue') for (const p of d.condizioni.filter((p) => p.referti.includes(e.id) && p.origine_id !== e.id && !st.segue.includes(p.id))) await azioni.togliReferto(p.id, e.id);
          await dopoScopo({ ...st, segue: st.segue.filter((k) => !d.condizioni.some((p) => p.id === k && p.referti.includes(e.id))) }, e.id, personaId, d, e.data, e.aree);
        } else {
          await dopoScopo(st, e.id, personaId, d, e.data, e.aree, e.scopo_disturbo);
          await azioni.modifica('eventi', e.id, { risposta: modo });
        }
      })());
      chiudi();
    } catch (z) { setErrore(messaggio(z)); } finally { setInvio(false); }
  }
  const tit = modo === 'trovato' ? 'Cosa ha trovato?' : modo === 'segue' ? 'Quale diagnosi segue?' : 'A cosa serve?';
  return (
    <FoglioBasso titolo={tit} chiudi={chiudi}>
      <div className="ds-corpo">
        <p className="ds-ora">{e.tit} · {corto(e.data)}</p>
        <CorpoScopo d={d} aree={aree} st={st} metti={metti} x={x} soloRisposta={modo !== 'scopo'} />
        {errore && <p className="im-err" role="alert">{errore}</p>}
        <button type="button" className="ds-salva sc-salva" disabled={invio} onClick={() => void salva()}>{invio ? 'Salvo…' : 'Salva'}</button>
      </div>
    </FoglioBasso>
  );
}
export { NUOVO };
