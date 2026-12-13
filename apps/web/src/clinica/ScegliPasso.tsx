/*
 * «Prescritta in» / «Emersa in»: scegliere il passo dai percorsi, non da una tendina di date
 * (13/12/2026, mockup Pre1–Pre4). Prima le visite probabili con il perché, poi i percorsi chiusi:
 * aprendone uno si vede la sua rotaia e si sceglie da lì. Una ricerca per nome, medico o data.
 * Le proposte vengono solo da cose registrate (date, medico, parti del corpo): si sceglie sempre a mano.
 */
import { useMemo, useState, type CSSProperties } from 'react';
import type { Evento } from '@quadro/shared';
import { TIPI_EVENTO, corto, type Aree } from './comuni';
import type { Dati } from './dati';
import { nomeDi, percorsi } from './Percorsi';
import { SceltaMedico } from './Medico';
import { chiama, messaggio, post } from '../api';
import { z } from 'zod';
import { FoglioBasso } from './Telefono';

export type Contesto = {
  /** la data da cui parte la cosa (per una medicina: «Dal») */
  dal?: string;
  aree?: string[];
  medico_id?: string | null;
  /** per una medicina si scelgono solo visite e telefonate col medico; per una diagnosi qualunque passo */
  soloVisite?: boolean;
  /** il passo stesso non si sceglie */
  escludi?: string | null;
  /** per «＋ Una visita che non è ancora scritta» */
  personaId?: string;
  ricarica?: () => Promise<void>;
};
const PRESCRIVE = new Set(['visita', 'sentire']);
const gg = (a: string, b: string) => Math.abs((new Date(`${a}T12:00:00`).getTime() - new Date(`${b}T12:00:00`).getTime()) / 864e5);

function chiDi(e: Evento, d: Dati) { return e.medico_id ? d.medici.find((m) => m.id === e.medico_id)?.nome ?? '' : e.chi; }
function testoPasso(e: Evento, d: Dati) {
  return [TIPI_EVENTO[e.tipo]?.eti.toLowerCase(), corto(e.data), chiDi(e, d)].filter(Boolean).join(' · ');
}

/** La riga del modulo: dice cosa è (visita, medico, percorso), con «cambia». */
export function RigaPasso({ val, d, aree, ctx, cambia, titolo }: { val: string | null; d: Dati; aree: Aree; ctx: Contesto; cambia: (id: string | null) => void; titolo: string }) {
  const [apri, setApri] = useState(false);
  const e = val ? d.eventi.find((x) => x.id === val) : undefined;
  const p = e ? percorsi(d).find((q) => q.membri.some((m) => m.ev.id === e.id)) : undefined;
  return <>
    <button type="button" className={`sp-riga${e ? '' : ' vuota'}`} onClick={() => setApri(true)} aria-label={`${titolo}: ${e ? e.tit : 'nessuna'}`}>
      {e ? <>
        <span className="ev-tile" aria-hidden="true" style={{ ['--c' as string]: TIPI_EVENTO[e.tipo]?.colore } as CSSProperties}>{TIPI_EVENTO[e.tipo]?.icona}</span>
        <span className="sp-t"><b>{e.tit}</b><small>{testoPasso(e, d)}{p && p.membri.length > 1 ? <> · percorso <em style={{ color: aree.colore(p.radice.aree[0]) }}>{nomeDi(p, d)}</em></> : null}</small></span>
        <span className="sp-az">cambia</span></>
        : <><span className="sp-t"><b>Nessuna</b><small>tocca per sceglierla dai percorsi</small></span><span className="sp-az">scegli</span></>}
    </button>
    {apri && <FoglioPasso d={d} aree={aree} ctx={ctx} val={val} titolo={titolo} chiudi={() => setApri(false)} scegli={(id) => { cambia(id); setApri(false); }} />}
  </>;
}

export function FoglioPasso({ d, aree, ctx, val, titolo, chiudi, scegli }: {
  d: Dati; aree: Aree; ctx: Contesto; val: string | null; titolo: string; chiudi: () => void; scegli: (id: string | null) => void;
}) {
  const [scelto, setScelto] = useState<string | null>(val);
  const [cerca, setCerca] = useState('');
  const valido = (e: Evento) => e.id !== ctx.escludi && (!ctx.soloVisite || PRESCRIVE.has(e.tipo));
  const tutti = useMemo(() => percorsi(d).filter((p) => p.membri.some((m) => valido(m.ev))).sort((a, b) => (a.al < b.al ? 1 : -1)), [d]); // eslint-disable-line react-hooks/exhaustive-deps
  const diPercorso = useMemo(() => new Map(tutti.flatMap((p) => p.membri.map((m) => [m.ev.id, p] as const))), [tutti]);
  /* si apre il percorso della scelta di adesso: si vede subito dove sta */
  const [aperto, setAperto] = useState<string | null>(() => (val ? diPercorso.get(val)?.radice.id ?? null : null));

  /* le probabili: stesso giorno di inizio, pochi giorni prima, stesso medico, stessa parte del corpo */
  const probabili = useMemo(() => d.eventi.filter(valido).map((e) => {
    const perche: string[] = [];
    if (ctx.dal && e.data === ctx.dal) perche.push('stesso giorno in cui comincia');
    else if (ctx.dal && e.data <= ctx.dal && gg(e.data, ctx.dal) <= 7) perche.push(`${Math.round(gg(e.data, ctx.dal))} giorni prima che cominci`);
    if (ctx.medico_id && e.medico_id === ctx.medico_id) perche.push('stesso medico');
    const area = (ctx.aree ?? []).find((a) => e.aree.includes(a));
    if (area) perche.push(`stessa parte del corpo (${aree.nome(area).split(',')[0]!.toLowerCase()})`);
    const peso = (perche[0]?.startsWith('stesso giorno') ? 4 : perche[0]?.includes('giorni prima') ? 2 : 0) + perche.length;
    return { e, perche: perche.join(', '), peso };
  }).filter((x) => x.peso >= 2).sort((a, b) => b.peso - a.peso || (a.e.data < b.e.data ? 1 : -1)).slice(0, 2), [d, ctx]); // eslint-disable-line react-hooks/exhaustive-deps

  const q = cerca.trim().toLowerCase();
  const trovati = q ? d.eventi.filter(valido).filter((e) => [e.tit, chiDi(e, d), corto(e.data), e.data, TIPI_EVENTO[e.tipo]?.eti ?? ''].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (a.data < b.data ? 1 : -1)).slice(0, 12) : [];
  const sc = scelto ? d.eventi.find((e) => e.id === scelto) : undefined;

  const voce = (e: Evento, perche?: string) => {
    const p = diPercorso.get(e.id);
    return <button key={e.id} type="button" className={`sp-voce${scelto === e.id ? ' on' : ''}`} aria-pressed={scelto === e.id} onClick={() => setScelto(scelto === e.id ? null : e.id)}>
      <span className="ev-tile" aria-hidden="true" style={{ ['--c' as string]: TIPI_EVENTO[e.tipo]?.colore } as CSSProperties}>{TIPI_EVENTO[e.tipo]?.icona}</span>
      <span className="sp-t"><b>{e.tit}</b><small>{testoPasso(e, d)}{!perche && p && p.membri.length > 1 ? ` · percorso ${nomeDi(p, d)}` : ''}</small>{perche && <em>{perche}</em>}</span>
      <i aria-hidden="true">{scelto === e.id ? '✓' : ''}</i></button>;
  };

  return (
    <FoglioBasso titolo={titolo} chiudi={chiudi}>
      <div className="sp-corpo">
        <input className="sp-cerca" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="🔍 Cerca una visita, un medico, una data…" aria-label="Cerca un passo" />
        {q ? <>
          <p className="sp-lab">Trovate · {trovati.length}</p>
          {trovati.map((e) => voce(e))}
          {!trovati.length && <p className="sp-nota">Nessun passo con queste parole.</p>}
        </> : <>
          {probabili.length > 0 && <><p className="sp-lab">Probabilmente</p>{probabili.map((x) => voce(x.e, x.perche))}</>}
          <p className="sp-lab">{probabili.length ? 'Oppure dai percorsi' : 'Dai percorsi'}</p>
          {tutti.map((p) => {
            const k = p.radice.id, on = aperto === k, col = aree.colore(p.radice.aree[0]);
            const ult = p.membri.map((m) => m.ev).filter(valido).map((e) => e.data).sort().at(-1);
            const medici = [...new Set(p.membri.map((m) => chiDi(m.ev, d)).filter(Boolean))].slice(0, 2).join(', ');
            return <div key={k} className={`sp-perc${on ? ' on' : ''}`} style={{ ['--pc' as string]: col } as CSSProperties}>
              <button type="button" className="sp-perc-t" aria-expanded={on} onClick={() => setAperto(on ? null : k)}>
                <span className="sp-barra" aria-hidden="true" />
                <span className="sp-t"><b>{nomeDi(p, d)}</b><small>{[medici, `${p.membri.length} ${p.membri.length === 1 ? 'passo' : 'passi'}`, ult && `ultimo il ${corto(ult)}`].filter(Boolean).join(' · ')}</small></span>
                <i aria-hidden="true">{on ? '▾' : '›'}</i></button>
              {on && <ol className="sp-rotaia">
                {[...p.membri].sort((a, b) => (a.ev.data < b.ev.data ? -1 : 1)).map(({ ev }) => {
                  const ok = valido(ev);
                  const deciso = [...d.farmaci.filter((f) => f.origine_id === ev.id).map((f) => f.nome), ...d.eventi.filter((x) => x.origine_id === ev.id).map((x) => x.tit),
                    ...d.agenda.filter((s) => s.origine_id === ev.id && !s.evento_id).map((s) => s.tit)].slice(0, 3);
                  return <li key={ev.id} className={`${ok ? '' : 'spento'}${scelto === ev.id ? ' on' : ''}`}>
                    <span className="ev-tile" aria-hidden="true" style={{ ['--c' as string]: TIPI_EVENTO[ev.tipo]?.colore } as CSSProperties}>{TIPI_EVENTO[ev.tipo]?.icona}</span>
                    <span className="sp-t"><b>{ev.tit}</b><small>{testoPasso(ev, d)}</small>{ok && deciso.length > 0 && <small className="sp-deciso">ha deciso: {deciso.join(', ')}</small>}</span>
                    {ok && <button type="button" className={scelto === ev.id ? 'on' : undefined} aria-pressed={scelto === ev.id} onClick={() => setScelto(scelto === ev.id ? null : ev.id)}>{scelto === ev.id ? 'scelta' : 'scegli'}</button>}
                  </li>;
                })}
              </ol>}
            </div>;
          })}
          {ctx.soloVisite && <p className="sp-nota">Gli esami si vedono più chiari, per orientarsi: una medicina la prescrive una visita, o una telefonata col medico.</p>}
          {ctx.personaId && <NuovaVisita d={d} ctx={ctx} creata={(id) => setScelto(id)} />}
          <button type="button" className={`sp-voce nessuna${scelto === null ? ' on' : ''}`} onClick={() => setScelto(null)}>
            <span className="sp-t"><b>Non lo so / nessuna</b><small>resta senza: si può dire dopo</small></span><i aria-hidden="true">{scelto === null ? '✓' : ''}</i></button>
        </>}
        <button type="button" className="ds-salva" onClick={() => scegli(scelto)}>{sc ? `Va bene: ${sc.tit}, ${corto(sc.data)}` : 'Va bene: nessuna'}</button>
      </div>
    </FoglioBasso>
  );
}

/** «＋ Una visita che non è ancora scritta»: giorno, medico e nome, poi la cosa ci si attacca. */
function NuovaVisita({ d, ctx, creata }: { d: Dati; ctx: Contesto; creata: (id: string) => void }) {
  const [apri, setApri] = useState(false);
  const [tit, setTit] = useState('Visita');
  const [data, setData] = useState(ctx.dal || '');
  const [medico, setMedico] = useState(ctx.medico_id ?? '');
  const [errore, setErrore] = useState('');
  const [invio, setInvio] = useState(false);
  if (!apri) return <button type="button" className="sp-voce nuova" onClick={() => setApri(true)}>
    <span className="sp-t"><b>＋ Una visita che non è ancora scritta</b><small>la registri adesso (giorno e medico) e ci si attacca</small></span></button>;
  const crea = async () => {
    if (!data) { setErrore('Manca il giorno della visita.'); return; }
    setInvio(true); setErrore('');
    try {
      const r = await chiama(z.object({ id: z.string() }).passthrough(), `/api/persone/${ctx.personaId}/eventi`,
        post({ tipo: 'visita', tit: tit.trim() || 'Visita', data, medico_id: medico || null, aree: ctx.aree ?? [] }));
      await ctx.ricarica?.();
      creata(r.id); setApri(false);
    } catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
  };
  return <div className="sp-nuova">
    <label>Che visita<input value={tit} onChange={(e) => setTit(e.target.value)} /></label>
    <label>Il giorno<input type="date" value={data} onChange={(e) => setData(e.target.value)} /></label>
    <label>Il medico<SceltaMedico val={medico} cambia={setMedico} medici={d.medici} personaId={ctx.personaId!} /></label>
    {errore && <p className="im-err" role="alert">{errore}</p>}
    <span className="sp-nuova-az"><button type="button" className="tf-link" onClick={() => setApri(false)}>annulla</button>
      <button type="button" disabled={invio} onClick={() => void crea()}>{invio ? 'Salvo…' : 'Aggiungi la visita'}</button></span>
  </div>;
}
