/*
 * Passaggi burocratici di un impegno: a che punto è, cosa manca, la prossima mossa.
 * Un aiuto, non un obbligo: ogni passaggio si fa, si salta o si aggiunge. I tempi della priorità
 * vengono dall'impegnativa (informazione amministrativa), mai da un giudizio clinico.
 */
import { useState, type FormEvent } from 'react';
import { CHIAVI_PASSAGGIO, ICONE_MODALITA, MODALITA, NOMI_MODALITA, NOMI_PRIORITA, PASSAGGI, PRIORITA, giorniPriorita, type ChiavePassaggio, type Impegno, type Passaggio, type Priorita } from '@quadro/shared';
import { z } from 'zod';
import { chiama, post } from '../api';
import { corto, fraQuanto, gg, oggiIso } from './comuni';
import { azioni } from './dati';
import type { Comuni } from './Quadro';
import { FoglioBasso } from './Telefono';

export function etichetta(p: Passaggio, s: Impegno): string {
  if (p.chiave === 'altro') return p.etichetta;
  if (p.chiave === 'fatto') return s.tipo === 'visita' ? 'Visita fatta' : s.tipo === 'sentire' ? 'Sentito il medico' : s.tipo === 'esame' || s.tipo === 'imaging' ? 'Esame fatto' : 'Fatto';
  return p.etichetta || PASSAGGI[p.chiave].eti;
}
const piu = (data: string, giorni: number) => { const t = new Date(`${data}T12:00:00`); t.setDate(t.getDate() + giorni); return t.toISOString().slice(0, 10); };

/** Entro quando, secondo la priorità dell'impegnativa, la prestazione andrebbe erogata (dalla prenotazione). */
export function limitePriorita(s: Impegno): string | null {
  if (!s.priorita) return null;
  const pren = s.passaggi.find((p) => p.chiave === 'prenotazione' && p.stato === 'fatto');
  return pren?.fatto_il ? piu(pren.fatto_il, giorniPriorita(s.priorita as Priorita, s.tipo)) : null;
}

export type Mossa = { p: Passaggio; titolo: string; nota: string; quando: string; ico: string };
/** Il primo passaggio ancora da fare, detto come una cosa da fare oggi. */
export function prossimaMossa(s: Impegno): Mossa | null {
  if (s.fatto && !s.passaggi.some((p) => p.stato === 'da_fare' && (p.chiave === 'referto' || p.chiave === 'riportato' || p.chiave === 'fattura'))) return null;
  // per una visita il «referto» non è un passo da inseguire: cosa ha detto il medico si scrive nella visita
  // il referto si insegue solo per esami e immagini; ricetta e ticket non servono piu' se e' gia' prenotato
  const conReferto = s.tipo === 'esame' || s.tipo === 'imaging';
  const p = s.passaggi.find((x) => x.stato === 'da_fare' && !(x.chiave === 'referto' && !conReferto)
    && !(s.data && (x.chiave === 'impegnativa' || x.chiave === 'ticket'))
    && (!s.fatto || x.chiave === 'referto' || x.chiave === 'riportato' || x.chiave === 'fattura'));
  if (!p) return null;
  const pr = s.priorita as Priorita | '';
  const g = giorniPriorita((pr || 'D') as Priorita, s.tipo);
  switch (p.chiave) {
    case 'impegnativa': return { p, ico: '📝', titolo: `Chiedi l'impegnativa per «${s.tit}»`, nota: 'poi caricala qui: il passaggio si spunta da solo', quando: s.entro ?? '9999' };
    case 'prenotazione': return { p, ico: '📞', titolo: `Prenota «${s.tit}»`,
      nota: pr ? `priorità ${pr}: va fatto entro ${g === 3 ? '72 ore' : `${g} giorni`} da quando prenoti` : s.entro ? `da fare entro ${corto(s.entro)}` : 'al CUP, in farmacia o dalla struttura',
      quando: pr === 'U' || pr === 'B' ? oggiIso() : s.entro ?? '9998' };
    case 'fatto': return s.data && gg(s.data) >= 0
      ? { p, ico: '📅', titolo: `«${s.tit}» ${fraQuanto(s.data)}`, nota: `${corto(s.data)}${s.ora ? ` ore ${s.ora}` : ''}${s.dove ? ` · ${s.dove}` : ''}`, quando: s.data }
      : { p, ico: '✅', titolo: `«${s.tit}» è stat${s.tipo === 'visita' ? 'a fatta' : 'o fatto'}?`, nota: s.data ? `era fissato il ${corto(s.data)}` : 'segnalo quando è fatto', quando: s.data ?? '9997' };
    case 'referto': return { p, ico: '📥', titolo: `Ritira il referto di «${s.tit}»`, nota: 'caricandolo, il passaggio si spunta da solo', quando: s.data ?? oggiIso() };
    default: return { p, ico: '•', titolo: `${etichetta(p, s)} · «${s.tit}»`, nota: PASSAGGI[p.chiave].mossa, quando: s.data ?? s.entro ?? '9999' };
  }
}

/** Pallini dei passaggi: verde fatto, ocra il prossimo, grigio da fare, tratteggiato saltato. */
export function Punti({ s, conTesto = true }: { s: Impegno; conTesto?: boolean }) {
  if (!s.passaggi.length) return null;
  const m = prossimaMossa(s);
  return (
    <span className="punti" title={s.passaggi.map((p) => `${etichetta(p, s)}: ${p.stato.replace('_', ' ')}`).join('\n')}>
      {s.passaggi.map((p) => <i key={p.id} className={p.stato === 'fatto' ? 'ok' : p.stato === 'saltato' ? 'salt' : m?.p.id === p.id ? 'ora' : ''} />)}
      {conTesto && m && <em>manca: {etichetta(m.p, s).toLowerCase()}</em>}
    </span>
  );
}

const Ok = z.unknown();
const cambia = (id: string, corpo: unknown) => chiama(Ok, `/api/passaggi/${id}`, { method: 'PATCH', body: JSON.stringify(corpo) });

/** Cosa si può aggiungere a un impegno: «＋ un passo». */
type Proposta = { k: ChiavePassaggio; eti: string; ico: string; nota?: string; come?: (typeof MODALITA)[number] };
const PROPOSTE: Proposta[] = [
  { k: 'altro', eti: 'Sentire il medico', ico: '🩺', nota: 'per la ricetta, un dubbio, un consiglio', come: 'telefono' },
  { k: 'impegnativa', eti: PASSAGGI.impegnativa.eti, ico: '📝', nota: 'la ricetta per prenotare' },
  { k: 'prenotazione', eti: PASSAGGI.prenotazione.eti, ico: '📞', nota: 'CUP regionale o struttura privata' },
  { k: 'altro', eti: 'Preparazione', ico: '🥣', nota: 'digiuno, sospendere un farmaco, bere acqua…' },
  { k: 'ticket', eti: PASSAGGI.ticket.eti, ico: '💶' },
  { k: 'altro', eti: 'Procurarsi un documento', ico: '📄', nota: 'esami precedenti, lettera, tessera…' },
  { k: 'riportato', eti: PASSAGGI.riportato.eti, ico: '↩️', nota: 'portare il referto a chi l\'ha chiesto' },
  { k: 'fattura', eti: PASSAGGI.fattura.eti, ico: '🧾' },
  { k: 'altro', eti: '', ico: '✎', nota: 'lo scrivo io' },
];

/** La riga «chi»: il medico della rubrica, con il telefono per chiamarlo. */
function Chi({ c, p }: { c: Comuni; p: Passaggio }) {
  const m = p.medico_id ? c.d.medici.find((x) => x.id === p.medico_id) : null;
  if (!m && !p.nota) return null;
  const tel = m?.tel || m?.cell;
  return (
    <span className="pas-chi">
      {m && <><span aria-hidden="true">👤 </span><b>{m.nome}</b>{m.specialita && ` · ${m.specialita}`}{tel && <> · <a href={`tel:${tel.replace(/\s+/g, '')}`} onClick={(e) => e.stopPropagation()}>☎ {tel}</a></>}</>}
      {m && p.nota && ' · '}{p.nota}
    </span>
  );
}

/** I passaggi dentro la pagina dell'impegno: la prossima mossa, poi tutti i passi con chi e come. */
export function Passaggi({ s, c, prenota, chiudi, soloElenco = false }: { s: Impegno; c: Comuni; prenota: () => void; chiudi: () => void; /** nel pannello «Adesso» dice già la prossima mossa */ soloElenco?: boolean }) {
  const { esegui, puoScrivere, nuovo, d } = c;
  const [foglio, setFoglio] = useState<null | 'nuovo' | Passaggio>(null);
  if (!s.passaggi.length) {
    return puoScrivere && ['visita', 'esame', 'imaging'].includes(s.tipo) && !s.fatto ? (
      <div className="pas-vuoto">Segui i passaggi:{' '}
        <button className="mini" onClick={() => void esegui(azioni.modifica('agenda', s.id, { canale: 'pubblico' }))}>🏥 servizio pubblico</button>
        <button className="mini" onClick={() => void esegui(azioni.modifica('agenda', s.id, { canale: 'privato' }))}>💳 privato</button>
      </div>
    ) : null;
  }
  const m = prossimaMossa(s);
  /* il pallino: «fatto» e «prenotazione» sono lo stato dell'impegno, passano dai loro fogli (con i controlli);
     gli altri passi si spuntano e basta */
  const tocca = (p: Passaggio) => {
    if (p.chiave === 'fatto') { if (s.fatto) void esegui(azioni.nonFatto(s)); else chiudi(); return; }
    if (p.chiave === 'prenotazione') { if (p.stato === 'fatto' && s.data) void esegui(azioni.sfissa(s.id)); else if (p.stato !== 'fatto') prenota(); else void esegui(cambia(p.id, { stato: 'da_fare' })); return; }
    void esegui(cambia(p.id, { stato: p.stato === 'fatto' ? 'da_fare' : 'fatto' }));
  };
  const fatti = s.passaggi.filter((p) => p.stato !== 'da_fare').length;
  const lim = limitePriorita(s);
  const oltre = lim && s.data && s.data > lim;
  const doc = (p: Passaggio) => (p.allegato_id ? d.documenti.find((x) => x.id === p.allegato_id) : null);
  const carica = (tipo: string) => nuovo(`documento:${tipo}:${tipo === 'referto' && s.evento_id ? `e:${s.evento_id}` : `s:${s.id}`}`);
  const sotto = (p: Passaggio) => {
    const x = doc(p);
    const base = p.stato === 'fatto' ? [corto(p.fatto_il), NOMI_MODALITA[p.modalita]].filter(Boolean).join(' · ')
      : p.stato === 'saltato' ? 'saltato'
      : [m?.p.id === p.id ? (p.chiave === 'fatto' && s.data && gg(s.data) > 0 ? fraQuanto(s.data) : 'adesso') : '', NOMI_MODALITA[p.modalita]].filter(Boolean).join(' · ') || 'da fare';
    return <>{base}{x && <> · 📎 {x.etichetta || 'documento'}</>}</>;
  };

  return (
    <div className="pas">
      {m && !soloElenco && (
        <div className="pas-mossa">
          <div><b>Prossimo passo:</b> {m.p.chiave === 'altro' ? etichetta(m.p, s) : m.p.chiave === 'fatto' ? (s.data && gg(s.data) >= 0 ? `è ${fraQuanto(s.data)}` : 'segna se è stato fatto') : PASSAGGI[m.p.chiave].mossa}
            {m.nota && <span className="pas-nota"> · {m.nota}</span>}</div>
          {puoScrivere && <div className="pas-az">
            {m.p.chiave === 'prenotazione' && <button className="mini" onClick={prenota}>📌 segna prenotato</button>}
            {m.p.chiave === 'impegnativa' && <button className="mini" onClick={() => carica('impegnativa')}>📎 carica l'impegnativa</button>}
            {m.p.chiave === 'referto' && <button className="mini" onClick={() => carica('referto')}>📎 carica il referto</button>}
            {m.p.chiave === 'fattura' && <button className="mini" onClick={() => carica('fattura')}>📎 carica la fattura</button>}
            {m.p.chiave === 'fatto' && !s.fatto && <button className="mini" onClick={chiudi}>✓ fatto</button>}
            {m.p.chiave !== 'fatto' && m.p.chiave !== 'prenotazione' && <button className="mini" onClick={() => void esegui(cambia(m.p.id, { stato: 'fatto' }))}>✓ fatto{['impegnativa', 'referto', 'fattura'].includes(m.p.chiave) ? ' senza file' : ''}</button>}
            <button className="icon" onClick={() => void esegui(cambia(m.p.id, { stato: 'saltato' }))}>salta</button>
          </div>}
        </div>
      )}
      {oltre && <p className="pas-avviso">La data fissata ({corto(s.data)}) è oltre i tempi della priorità {s.priorita} (entro il {corto(lim)}). Si può chiedere al CUP una data entro i tempi.</p>}
      <div className="pas-testa">
        <span className="tf-lab">Cosa c'è da fare · {fatti} di {s.passaggi.length}</span>
        {puoScrivere && <button type="button" className="tf-link" onClick={() => setFoglio('nuovo')}>＋ un passo</button>}
      </div>
      <ol className="pas-elenco">
        {s.passaggi.filter((p) => p.chiave !== 'referto' || s.tipo === 'esame' || s.tipo === 'imaging' || p.stato !== 'da_fare').map((p) => (
          <li key={p.id} className={`pas-r ${p.stato}${m?.p.id === p.id ? ' ora' : ''}`}>
            <button type="button" className="pas-pallino" disabled={!puoScrivere} aria-label={`${etichetta(p, s)}: ${p.stato === 'fatto' ? 'segna da fare' : 'segna fatto'}`}
              onClick={() => tocca(p)}>{p.stato === 'fatto' ? '✓' : p.stato === 'saltato' ? '–' : ''}</button>
            <button type="button" className="pas-corpo" disabled={!puoScrivere} onClick={() => setFoglio(p)}>
              <b>{etichetta(p, s)}</b>
              <small>{sotto(p)}</small>
              <Chi c={c} p={p} />
            </button>
          </li>
        ))}
      </ol>
      <div className="pas-canale-riga">
        {puoScrivere ? <>
          <select aria-label="Canale" value={s.canale || 'pubblico'} onChange={(e) => void esegui(azioni.modifica('agenda', s.id, { canale: e.target.value }))}>
            <option value="pubblico">🏥 servizio pubblico</option><option value="privato">💳 privato</option>
          </select>
          <select aria-label="Priorita' dell'impegnativa" value={s.priorita} onChange={(e) => void esegui(azioni.modifica('agenda', s.id, { priorita: e.target.value }))}>
            <option value="">priorità: non indicata</option>
            {PRIORITA.map((p) => <option key={p} value={p}>{NOMI_PRIORITA[p]}</option>)}
          </select>
        </> : <span className="pas-canale">{s.canale === 'privato' ? '💳 privato' : '🏥 servizio pubblico'}{s.priorita && ` · priorità ${s.priorita}`}</span>}
      </div>
      {foglio && <FoglioPassaggio s={s} c={c} p={foglio === 'nuovo' ? null : foglio} tocca={tocca} chiudi={() => setFoglio(null)} />}
    </div>
  );
}

/** Un passo nuovo (prima si sceglie cosa) o uno esistente: cosa, chi, come, una nota. */
function FoglioPassaggio({ s, c, p, tocca, chiudi }: { s: Impegno; c: Comuni; p: Passaggio | null; tocca: (p: Passaggio) => void; chiudi: () => void }) {
  const { d, esegui, nuovo } = c;
  const [scelta, setScelta] = useState<Proposta | null>(null);
  const primoDaFare = s.passaggi.find((x) => x.stato === 'da_fare');
  const [v, setV] = useState({
    etichetta: p ? p.etichetta : '', medico_id: p?.medico_id ?? '', modalita: (p?.modalita ?? '') as (typeof MODALITA)[number], nota: p?.nota ?? '',
    prima: primoDaFare?.id ?? '',
  });
  const [errore, setErrore] = useState<string>();
  const presenti = new Set(s.passaggi.map((x) => x.chiave));
  const proposte = PROPOSTE.filter((x) => x.k === 'altro' || !presenti.has(x.k));
  const scegli = (x: Proposta) => { setScelta(x); setV({ ...v, etichetta: x.k === 'altro' ? x.eti : '', modalita: x.come ?? '' }); };
  const chiave = p?.chiave ?? scelta?.k;
  async function salva(ev: FormEvent) {
    ev.preventDefault();
    if (chiave === 'altro' && !v.etichetta.trim()) { setErrore('Scrivi il passo'); return; }
    const corpo = { medico_id: v.medico_id || null, modalita: v.modalita, nota: v.nota.trim(), ...(chiave === 'altro' ? { etichetta: v.etichetta.trim() } : {}) };
    try {
      if (p) await esegui(cambia(p.id, corpo));
      else await esegui(azioni.nuovoPassaggio(s.id, { chiave, ...corpo, prima: v.prima || null }));
      chiudi();
    } catch (x) { setErrore(x instanceof Error ? x.message : String(x)); }
  }
  if (!p && !scelta) {
    return (
      <FoglioBasso titolo="Un passo in più" chiudi={chiudi}>
        <p className="tf-foglio-sotto">Cosa c'è da fare per «{s.tit}»?</p>
        {proposte.map((x, i) => (
          <button key={i} type="button" className="tf-az" onClick={() => scegli(x)}>
            <span aria-hidden="true">{x.ico}</span><span className="pas-prop"><b>{x.eti || 'Altro'}</b>{x.nota && <small>{x.nota}</small>}</span>
          </button>
        ))}
      </FoglioBasso>
    );
  }
  const titolo = p ? etichetta(p, s) : scelta!.eti || 'Un passo in più';
  return (
    <FoglioBasso titolo={titolo} chiudi={chiudi}>
      <form className="pas-form" onSubmit={salva}>
        {chiave === 'altro' && <label>Cosa<input value={v.etichetta} onChange={(e) => setV({ ...v, etichetta: e.target.value })} maxLength={120} placeholder={scelta?.nota ?? 'es. telefonata al reparto'} autoFocus={!p} /></label>}
        <label>Chi lo fa
          <select value={v.medico_id} onChange={(e) => setV({ ...v, medico_id: e.target.value })}>
            <option value="">— nessuno in particolare —</option>
            {d.medici.map((m) => <option key={m.id} value={m.id}>{m.nome}{m.specialita ? ` · ${m.specialita}` : ''}</option>)}
          </select>
          <button type="button" className="tf-link" onClick={() => { chiudi(); nuovo('medici'); }}>＋ un medico nella rubrica</button>
        </label>
        <label>Come
          <select value={v.modalita} onChange={(e) => setV({ ...v, modalita: e.target.value as (typeof MODALITA)[number] })}>
            <option value="">—</option>
            {MODALITA.filter(Boolean).map((k) => <option key={k} value={k}>{ICONE_MODALITA[k]} {NOMI_MODALITA[k]}</option>)}
          </select>
        </label>
        <label>Nota<input value={v.nota} onChange={(e) => setV({ ...v, nota: e.target.value })} maxLength={200} placeholder="es. ritirala in ambulatorio; basta il numero (NRE)" /></label>
        {!p && s.passaggi.length > 0 && <label>Dove
          <select value={v.prima} onChange={(e) => setV({ ...v, prima: e.target.value })}>
            {s.passaggi.map((x) => <option key={x.id} value={x.id}>prima di «{etichetta(x, s)}»</option>)}
            <option value="">in fondo</option>
          </select>
        </label>}
        {errore && <p className="alrt" role="alert">{errore}</p>}
        <div className="pas-form-az">
          <button className="primary">Salva</button>
          {p && <>
            <button type="button" className="ghost" onClick={() => { chiudi(); tocca(p); }}>{p.stato === 'fatto' ? 'segna da fare' : '✓ fatto'}</button>
            <button type="button" className="ghost" onClick={() => void esegui(cambia(p.id, { stato: p.stato === 'saltato' ? 'da_fare' : 'saltato' })).then(chiudi)}>{p.stato === 'saltato' ? 'ripristina' : 'salta'}</button>
            {p.aggiunto && <button type="button" className="danger" onClick={() => void esegui(chiama(Ok, `/api/passaggi/${p.id}`, { method: 'DELETE' })).then(chiudi)}>togli</button>}
          </>}
        </div>
      </form>
    </FoglioBasso>
  );
}
void CHIAVI_PASSAGGIO;

/** In Oggi: le prossime mosse di tutti gli impegni, in ordine di urgenza. */
export function ProssimeMosse({ c, quante = 3 }: { c: Comuni; quante?: number }) {
  const { d, vai } = c;
  const mosse = d.agenda.map((s) => ({ s, m: prossimaMossa(s) })).filter((x): x is { s: Impegno; m: Mossa } => x.m !== null)
    .filter(({ m, s }) => !(m.p.chiave === 'fatto' && s.data && gg(s.data) > 14)) // un appuntamento lontano non è una mossa di oggi
    .sort((a, b) => a.m.quando.localeCompare(b.m.quando));
  if (!mosse.length) return null;
  return (
    <>
      <p className="lead" style={{ marginTop: 0 }}>🧭 Prossimi passi
        {mosse.length > quante && <button className="act" onClick={() => vai('agenda')}>tutte ({mosse.length})</button>}</p>
      <div className="box" style={{ padding: 0, overflow: 'hidden', marginBottom: 18 }}><div className="righe" style={{ padding: 0 }}>
        {mosse.slice(0, quante).map(({ s, m }) => (
          <button key={s.id} className="r mossa-r" onClick={() => vai('agenda', s.id)}>
            <span style={{ fontSize: 19 }} aria-hidden="true">{m.ico}</span>
            <span className="m"><b>{m.titolo}</b><small>{m.nota}</small></span>
            <span aria-hidden="true" style={{ color: 'var(--ink-3)' }}>›</span>
          </button>
        ))}
      </div></div>
    </>
  );
}
