/*
 * Passaggi burocratici di un impegno: a che punto e', cosa manca, la prossima mossa.
 * Un aiuto, non un obbligo: ogni passaggio si fa, si salta o si aggiunge. I tempi della priorita'
 * vengono dall'impegnativa (informazione amministrativa), mai da un giudizio clinico.
 */
import { useState } from 'react';
import { CHIAVI_PASSAGGIO, NOMI_PRIORITA, PASSAGGI, PRIORITA, giorniPriorita, type ChiavePassaggio, type Impegno, type Passaggio, type Priorita } from '@quadro/shared';
import { z } from 'zod';
import { chiama, post } from '../api';
import { corto, fraQuanto, gg, oggiIso } from './comuni';
import { azioni } from './dati';
import type { Comuni } from './Quadro';

export function etichetta(p: Passaggio, s: Impegno): string {
  if (p.chiave === 'altro') return p.etichetta;
  if (p.chiave === 'fatto') return s.tipo === 'visita' ? 'Visita fatta' : 'Esame fatto';
  return p.etichetta || PASSAGGI[p.chiave].eti;
}
const piu = (data: string, giorni: number) => { const t = new Date(`${data}T12:00:00`); t.setDate(t.getDate() + giorni); return t.toISOString().slice(0, 10); };

/** Entro quando, secondo la priorita' dell'impegnativa, la prestazione andrebbe erogata (dalla prenotazione). */
export function limitePriorita(s: Impegno): string | null {
  if (!s.priorita) return null;
  const pren = s.passaggi.find((p) => p.chiave === 'prenotazione' && p.stato === 'fatto');
  return pren?.fatto_il ? piu(pren.fatto_il, giorniPriorita(s.priorita as Priorita, s.tipo)) : null;
}

export type Mossa = { p: Passaggio; titolo: string; nota: string; quando: string; ico: string };
/** Il primo passaggio ancora da fare, detto come una cosa da fare oggi. */
export function prossimaMossa(s: Impegno): Mossa | null {
  if (s.fatto && !s.passaggi.some((p) => p.stato === 'da_fare' && (p.chiave === 'referto' || p.chiave === 'riportato' || p.chiave === 'fattura'))) return null;
  const p = s.passaggi.find((x) => x.stato === 'da_fare');
  if (!p) return null;
  const pr = s.priorita as Priorita | '';
  const g = giorniPriorita((pr || 'D') as Priorita, s.tipo);
  switch (p.chiave) {
    case 'impegnativa': return { p, ico: '📝', titolo: `Chiedi l'impegnativa per «${s.tit}»`, nota: 'poi caricala qui: il passaggio si spunta da solo', quando: s.entro ?? '9999' };
    case 'prenotazione': return { p, ico: '📞', titolo: `Prenota «${s.tit}»`,
      nota: pr ? `priorita' ${pr}: va fatto entro ${g === 3 ? '72 ore' : `${g} giorni`} da quando prenoti` : s.entro ? `da fare verso ${corto(s.entro)}` : 'al CUP, in farmacia o dalla struttura',
      quando: pr === 'U' || pr === 'B' ? oggiIso() : s.entro ?? '9998' };
    case 'fatto': return s.data && gg(s.data) >= 0
      ? { p, ico: '📅', titolo: `«${s.tit}» ${fraQuanto(s.data)}`, nota: `${corto(s.data)}${s.ora ? ` ore ${s.ora}` : ''}${s.dove ? ` · ${s.dove}` : ''}`, quando: s.data }
      : { p, ico: '✅', titolo: `«${s.tit}» e' stato fatto?`, nota: s.data ? `era fissato il ${corto(s.data)}` : 'segnalo quando e\' fatto', quando: s.data ?? '9997' };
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

/** I passaggi dentro la scheda dell'impegno: prossima mossa sempre visibile, l'elenco a richiesta. */
export function Passaggi({ s, c, prenota, chiudi }: { s: Impegno; c: Comuni; prenota: () => void; chiudi: () => void }) {
  const { esegui, puoScrivere, nuovo, d } = c;
  const [aperto, setAperto] = useState(false);
  if (!s.passaggi.length) {
    return puoScrivere && ['visita', 'esame', 'imaging'].includes(s.tipo) && !s.fatto ? (
      <div className="pas-vuoto">Segui i passaggi:{' '}
        <button className="mini" onClick={() => void esegui(azioni.modifica('agenda', s.id, { canale: 'pubblico' }))}>🏥 servizio pubblico</button>
        <button className="mini" onClick={() => void esegui(azioni.modifica('agenda', s.id, { canale: 'privato' }))}>💳 privato</button>
      </div>
    ) : null;
  }
  const m = prossimaMossa(s);
  const fatti = s.passaggi.filter((p) => p.stato !== 'da_fare').length;
  const lim = limitePriorita(s);
  const oltre = lim && s.data && s.data > lim;
  const doc = (p: Passaggio) => (p.allegato_id ? d.documenti.find((x) => x.id === p.allegato_id) : null);
  const carica = (tipo: string) => nuovo(`documento:${tipo}:${tipo === 'referto' && s.evento_id ? `e:${s.evento_id}` : `s:${s.id}`}`);
  const mancanti = (['ticket', 'riportato', 'fattura'] as ChiavePassaggio[]).filter((k) => !s.passaggi.some((p) => p.chiave === k));

  return (
    <div className="pas">
      {m && (
        <div className="pas-mossa">
          <div><b>Prossima mossa:</b> {m.p.chiave === 'altro' ? etichetta(m.p, s) : m.p.chiave === 'fatto' ? (s.data && gg(s.data) >= 0 ? `e' ${fraQuanto(s.data)}` : 'segna se e\' stato fatto') : PASSAGGI[m.p.chiave].mossa}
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
      {oltre && <p className="pas-avviso">La data fissata ({corto(s.data)}) e' oltre i tempi della priorita' {s.priorita} (entro il {corto(lim)}). Si puo' chiedere al CUP una data entro i tempi.</p>}
      <button className="pas-apri" onClick={() => setAperto(!aperto)} aria-expanded={aperto}>
        <Punti s={s} conTesto={false} /> {aperto ? '▾' : '▸'} passaggi · {fatti} di {s.passaggi.length}
        <span className="pas-canale">{s.canale === 'privato' ? '💳 privato' : '🏥 servizio pubblico'}{s.priorita && ` · priorita' ${s.priorita}`}</span>
      </button>
      {aperto && (
        <div className="pas-lista">
          {s.passaggi.map((p) => {
            const x = doc(p);
            return (
              <div key={p.id} className={`pas-riga ${p.stato}`}>
                <button className="pas-pallino" disabled={!puoScrivere} aria-label={p.stato === 'fatto' ? 'segna da fare' : 'segna fatto'}
                  onClick={() => void esegui(cambia(p.id, { stato: p.stato === 'fatto' ? 'da_fare' : 'fatto' }))}>{p.stato === 'fatto' ? '✓' : p.stato === 'saltato' ? '–' : ''}</button>
                <span className="pas-t">
                  <b>{etichetta(p, s)}</b>
                  <small>{p.stato === 'fatto' ? `fatto il ${corto(p.fatto_il)}` : p.stato === 'saltato' ? 'saltato' : 'da fare'}{x && <> · 📎 {x.etichetta || 'documento'}</>}</small>
                </span>
                {puoScrivere && (p.stato === 'saltato'
                  ? <button className="icon" onClick={() => void esegui(cambia(p.id, { stato: 'da_fare' }))}>ripristina</button>
                  : p.stato === 'da_fare' && <button className="icon" onClick={() => void esegui(cambia(p.id, { stato: 'saltato' }))}>salta</button>)}
                {puoScrivere && p.aggiunto && <button className="icon" onClick={() => void esegui(chiama(Ok, `/api/passaggi/${p.id}`, { method: 'DELETE' }))} title="togli">✕</button>}
              </div>
            );
          })}
          {puoScrivere && (
            <div className="pas-agg">
              <select aria-label="Aggiungi un passaggio" value="" onChange={(e) => {
                const k = e.target.value as ChiavePassaggio;
                if (!k) return;
                const nome = k === 'altro' ? window.prompt('Quale passaggio? (es. «telefonata al reparto», «seconda impegnativa»)') : '';
                if (k === 'altro' && !nome?.trim()) return;
                void esegui(chiama(Ok, `/api/agenda/${s.id}/passaggi`, post({ chiave: k, etichetta: nome ?? '' })));
              }}>
                <option value="">＋ aggiungi un passaggio…</option>
                {mancanti.map((k) => <option key={k} value={k}>{PASSAGGI[k].eti}</option>)}
                <option value="altro">altro, lo scrivo io…</option>
              </select>
              <select aria-label="Canale" value={s.canale || 'pubblico'} onChange={(e) => void esegui(azioni.modifica('agenda', s.id, { canale: e.target.value }))}>
                <option value="pubblico">🏥 servizio pubblico</option><option value="privato">💳 privato</option>
              </select>
              <select aria-label="Priorita' dell'impegnativa" value={s.priorita} onChange={(e) => void esegui(azioni.modifica('agenda', s.id, { priorita: e.target.value }))}>
                <option value="">priorita': non indicata</option>
                {PRIORITA.map((p) => <option key={p} value={p}>{NOMI_PRIORITA[p]}</option>)}
              </select>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
void CHIAVI_PASSAGGIO;

/** In Oggi: le prossime mosse di tutti gli impegni, in ordine di urgenza. */
export function ProssimeMosse({ c, quante = 3 }: { c: Comuni; quante?: number }) {
  const { d, vai } = c;
  const mosse = d.agenda.map((s) => ({ s, m: prossimaMossa(s) })).filter((x): x is { s: Impegno; m: Mossa } => x.m !== null)
    .filter(({ m, s }) => !(m.p.chiave === 'fatto' && s.data && gg(s.data) > 14)) // un appuntamento lontano non e' una mossa di oggi
    .sort((a, b) => a.m.quando.localeCompare(b.m.quando));
  if (!mosse.length) return null;
  return (
    <>
      <p className="lead" style={{ marginTop: 0 }}>🧭 Prossime mosse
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
