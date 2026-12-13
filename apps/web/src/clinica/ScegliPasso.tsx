/*
 * Scegliere un passo dai percorsi, non da una tendina di date (13/12/2026, mockup Pre1–Pre4).
 * Prima le probabili con il perché, poi i percorsi chiusi: aprendone uno si vede la sua rotaia e si sceglie
 * da lì. Una ricerca per nome, medico o data. Lo stesso foglio serve per «Prescritta in», «Emersa in»,
 * «Appartiene a» (documento), «Serve per» (impegno) e «Unisci con».
 * Le chiavi: un evento è il suo id, un impegno è «s:» + id. Le proposte vengono solo da cose registrate.
 */
import { useMemo, useState, type CSSProperties } from 'react';
import type { Evento, Impegno } from '@quadro/shared';
import { z } from 'zod';
import { chiama, messaggio, post } from '../api';
import { TIPI_EVENTO, corto, type Aree } from './comuni';
import type { Dati } from './dati';
import { SceltaMedico } from './Medico';
import { nomeDi, percorsi, type Percorso } from './Percorsi';
import { FoglioBasso } from './Telefono';

export type Contesto = {
  /** la data della cosa (per una medicina: «Dal»; per un documento: la sua data) */
  dal?: string;
  aree?: string[];
  medico_id?: string | null;
  /** solo passi di questo tipo (per «Unisci con»: si uniscono due fogli dello stesso tipo) */
  stessoTipo?: string;
  /** per una medicina si scelgono solo visite e telefonate col medico */
  soloVisite?: boolean;
  /** si possono scegliere anche gli impegni in agenda */
  conImpegni?: boolean;
  /** si scelgono solo impegni (gli eventi restano per orientarsi) */
  soloImpegni?: boolean;
  /** la cosa stessa non si sceglie (id di evento o «s:» + id di impegno) */
  escludi?: string | null;
  /** per «＋ Una visita che non è ancora scritta» */
  personaId?: string;
  ricarica?: () => Promise<void>;
  /** il testo di «nessuna» */
  nessuna?: string;
};
const PRESCRIVE = new Set(['visita', 'sentire']);
const gg = (a: string, b: string) => Math.abs((new Date(`${a}T12:00:00`).getTime() - new Date(`${b}T12:00:00`).getTime()) / 864e5);
const chiDi = (e: { medico_id?: string | null; chi?: string }, d: Dati) => (e.medico_id ? d.medici.find((m) => m.id === e.medico_id)?.nome ?? '' : e.chi ?? '');

/** Un passo che si può mostrare: un evento o un impegno. */
export type Voce = { k: string; tit: string; data: string; tipo: string; sotto: string; ev?: Evento; s?: Impegno };
function voceEv(e: Evento, d: Dati): Voce {
  return { k: e.id, tit: e.tit, data: e.data, tipo: e.tipo, ev: e, sotto: [TIPI_EVENTO[e.tipo]?.eti.toLowerCase(), corto(e.data), chiDi(e, d)].filter(Boolean).join(' · ') };
}
function voceIm(s: Impegno, d: Dati): Voce {
  const q = s.data ? `il ${corto(s.data)}` : s.entro ? `entro il ${corto(s.entro)}` : 'da prenotare';
  return { k: `s:${s.id}`, tit: s.tit, data: s.data || s.entro || '9999-12-31', tipo: s.tipo, s,
    sotto: [`in agenda · ${TIPI_EVENTO[s.tipo]?.eti.toLowerCase() ?? ''}`, q, s.fatto ? 'fatto' : '', chiDi({ medico_id: s.medico_id ?? null }, d)].filter(Boolean).join(' · ') };
}
export function voceDi(k: string | null, d: Dati): Voce | undefined {
  if (!k) return undefined;
  if (k.startsWith('s:')) { const s = d.agenda.find((x) => x.id === k.slice(2)); return s ? voceIm(s, d) : undefined; }
  const e = d.eventi.find((x) => x.id === k); return e ? voceEv(e, d) : undefined;
}
const Tile = ({ v }: { v: Voce }) => <span className={`ev-tile${v.s ? ' sp-imp' : ''}`} aria-hidden="true" style={{ ['--c' as string]: TIPI_EVENTO[v.tipo]?.colore } as CSSProperties}>{TIPI_EVENTO[v.tipo]?.icona}</span>;

/** Il percorso a cui appartiene un passo (evento, o impegno nato da un evento del percorso). */
function percorsoDi(k: string, d: Dati, tutti: Percorso[]) {
  const ev = k.startsWith('s:') ? d.agenda.find((x) => x.id === k.slice(2))?.origine_id : k;
  return ev ? tutti.find((p) => p.membri.some((m) => m.ev.id === ev)) : undefined;
}

/** La riga del modulo: dice cosa è (visita, medico, percorso), con «cambia». */
export function RigaPasso({ val, d, aree, ctx, cambia, titolo }: { val: string | null; d: Dati; aree: Aree; ctx: Contesto; cambia: (k: string | null) => void; titolo: string }) {
  const [apri, setApri] = useState(false);
  const v = voceDi(val, d);
  const p = val ? percorsoDi(val, d, percorsi(d)) : undefined;
  return <>
    <button type="button" className={`sp-riga${v ? '' : ' vuota'}`} onClick={() => setApri(true)} aria-label={`${titolo}: ${v ? v.tit : 'nessuna'}`}>
      {v ? <><Tile v={v} />
        <span className="sp-t"><b>{v.tit}</b><small>{v.sotto}{p && p.membri.length > 1 ? <> · percorso <em style={{ color: aree.colore(p.radice.aree[0]) }}>{nomeDi(p, d)}</em></> : null}</small></span>
        <span className="sp-az">cambia</span></>
        : <><span className="sp-t"><b>{ctx.nessuna ?? 'Nessuna'}</b><small>tocca per sceglierla dai percorsi</small></span><span className="sp-az">scegli</span></>}
    </button>
    {apri && <FoglioPasso d={d} aree={aree} ctx={ctx} val={val} titolo={titolo} chiudi={() => setApri(false)} scegli={(k) => { cambia(k); setApri(false); }} />}
  </>;
}

export function FoglioPasso({ d, aree, ctx, val, titolo, chiudi, scegli, conferma }: {
  d: Dati; aree: Aree; ctx: Contesto; val: string | null; titolo: string; chiudi: () => void; scegli: (k: string | null) => void;
  /** il testo del pulsante finale (per «Unisci con»: «Unisci») */
  conferma?: (v: Voce | undefined) => string;
}) {
  const [scelto, setScelto] = useState<string | null>(val);
  const [cerca, setCerca] = useState('');
  const conImp = Boolean(ctx.conImpegni || ctx.soloImpegni);
  const validoEv = (e: Evento) => !ctx.soloImpegni && e.id !== ctx.escludi && (!ctx.soloVisite || PRESCRIVE.has(e.tipo)) && (!ctx.stessoTipo || e.tipo === ctx.stessoTipo);
  const validoIm = (s: Impegno) => conImp && `s:${s.id}` !== ctx.escludi && (!s.fatto || `s:${s.id}` === val);
  const valida = (v: Voce) => (v.ev ? validoEv(v.ev) : v.s ? validoIm(v.s) : false);
  const tutti = useMemo(() => percorsi(d), [d]);
  /* le voci di un percorso: i suoi eventi e, se servono, gli impegni nati lì; in ordine di data */
  const vociDi = (p: Percorso) => {
    const ids = new Set(p.membri.map((m) => m.ev.id));
    const imp = conImp ? d.agenda.filter((s) => s.origine_id && ids.has(s.origine_id) && validoIm(s)).map((s) => voceIm(s, d)) : [];
    return [...p.membri.map((m) => voceEv(m.ev, d)), ...imp].sort((a, b) => (a.data < b.data ? -1 : 1));
  };
  const elenco = tutti.filter((p) => vociDi(p).some(valida)).sort((a, b) => (a.al < b.al ? 1 : -1));
  const fuori = conImp ? d.agenda.filter((s) => validoIm(s) && !(s.origine_id && tutti.some((p) => p.membri.some((m) => m.ev.id === s.origine_id)))).map((s) => voceIm(s, d)) : [];
  const [aperto, setAperto] = useState<string | null>(() => (val ? percorsoDi(val, d, tutti)?.radice.id ?? (val.startsWith('s:') ? 'fuori' : null) : null));
  const tutteLeVoci = () => [...d.eventi.filter(validoEv).map((e) => voceEv(e, d)), ...(conImp ? d.agenda.filter(validoIm).map((s) => voceIm(s, d)) : [])];

  /* le probabili: stesso giorno, pochi giorni prima, stesso tipo, stesso medico, stessa parte del corpo */
  const probabili = tutteLeVoci().map((v) => {
    const perche: string[] = [];
    let peso = 0;
    if (ctx.dal && v.data === ctx.dal) { perche.push('stesso giorno'); peso += 4; }
    else if (ctx.dal && v.data <= ctx.dal && gg(v.data, ctx.dal) <= 7) { perche.push(`${Math.round(gg(v.data, ctx.dal))} giorni prima`); peso += 2; }
    const med = v.ev?.medico_id ?? v.s?.medico_id;
    if (ctx.medico_id && med === ctx.medico_id) { perche.push('stesso medico'); peso += 1; }
    const areeV = v.ev?.aree ?? v.s?.aree ?? [];
    const area = (ctx.aree ?? []).find((a) => areeV.includes(a));
    if (area) { perche.push(`stessa parte del corpo (${aree.nome(area).split(',')[0]!.toLowerCase()})`); peso += 1; }
    return { v, perche: perche.join(', '), peso };
  }).filter((x) => x.peso >= 2).sort((a, b) => b.peso - a.peso || (a.v.data < b.v.data ? 1 : -1)).slice(0, 2);

  const q = cerca.trim().toLowerCase();
  const trovati = q ? tutteLeVoci().filter((v) => [v.tit, v.sotto, v.data].join(' ').toLowerCase().includes(q)).sort((a, b) => (a.data < b.data ? 1 : -1)).slice(0, 12) : [];
  const sc = voceDi(scelto, d);

  const voce = (v: Voce, perche?: string) => {
    const p = percorsoDi(v.k, d, tutti);
    return <button key={v.k} type="button" className={`sp-voce${scelto === v.k ? ' on' : ''}`} aria-pressed={scelto === v.k} onClick={() => setScelto(scelto === v.k ? null : v.k)}>
      <Tile v={v} />
      <span className="sp-t"><b>{v.tit}</b><small>{v.sotto}{!perche && p && p.membri.length > 1 ? ` · percorso ${nomeDi(p, d)}` : ''}</small>{perche && <em>{perche}</em>}</span>
      <i aria-hidden="true">{scelto === v.k ? '✓' : ''}</i></button>;
  };
  const rotaia = (voci: Voce[]) => <ol className="sp-rotaia">
    {voci.map((v) => {
      const ok = valida(v);
      const deciso = v.ev ? [...d.farmaci.filter((f) => f.origine_id === v.ev!.id).map((f) => f.nome), ...d.eventi.filter((x) => x.origine_id === v.ev!.id).map((x) => x.tit),
        ...d.agenda.filter((s) => s.origine_id === v.ev!.id && !s.evento_id).map((s) => s.tit)].slice(0, 3) : [];
      return <li key={v.k} className={`${ok ? '' : 'spento'}${scelto === v.k ? ' on' : ''}`}>
        <Tile v={v} />
        <span className="sp-t"><b>{v.tit}</b><small>{v.sotto}</small>{ok && deciso.length > 0 && <small className="sp-deciso">ha deciso: {deciso.join(', ')}</small>}</span>
        {ok && <button type="button" className={scelto === v.k ? 'on' : undefined} aria-pressed={scelto === v.k} onClick={() => setScelto(scelto === v.k ? null : v.k)}>{scelto === v.k ? 'scelta' : 'scegli'}</button>}
      </li>;
    })}
  </ol>;

  return (
    <FoglioBasso titolo={titolo} chiudi={chiudi}>
      <div className="sp-corpo">
        <input className="sp-cerca" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={ctx.soloImpegni ? '🔍 Cerca un impegno…' : '🔍 Cerca una visita, un medico, una data…'} aria-label="Cerca un passo" />
        {q ? <>
          <p className="sp-lab">Trovate · {trovati.length}</p>
          {trovati.map((v) => voce(v))}
          {!trovati.length && <p className="sp-nota">Niente con queste parole.</p>}
        </> : <>
          {probabili.length > 0 && <><p className="sp-lab">Probabilmente</p>{probabili.map((x) => voce(x.v, x.perche))}</>}
          {elenco.length > 0 && <p className="sp-lab">{probabili.length ? 'Oppure dai percorsi' : 'Dai percorsi'}</p>}
          {elenco.map((p) => {
            const k = p.radice.id, on = aperto === k, col = aree.colore(p.radice.aree[0]);
            const voci = vociDi(p);
            const ult = voci.filter((v) => v.ev).map((v) => v.data).sort().at(-1);
            const medici = [...new Set(p.membri.map((m) => chiDi(m.ev, d)).filter(Boolean))].slice(0, 2).join(', ');
            return <div key={k} className={`sp-perc${on ? ' on' : ''}`} style={{ ['--pc' as string]: col } as CSSProperties}>
              <button type="button" className="sp-perc-t" aria-expanded={on} onClick={() => setAperto(on ? null : k)}>
                <span className="sp-barra" aria-hidden="true" />
                <span className="sp-t"><b>{nomeDi(p, d)}</b><small>{[medici, `${p.membri.length} ${p.membri.length === 1 ? 'passo' : 'passi'}`, ult && `ultimo il ${corto(ult)}`].filter(Boolean).join(' · ')}</small></span>
                <i aria-hidden="true">{on ? '▾' : '›'}</i></button>
              {on && rotaia(voci)}
            </div>;
          })}
          {fuori.length > 0 && <div className={`sp-perc${aperto === 'fuori' ? ' on' : ''}`} style={{ ['--pc' as string]: 'var(--ink-3)' } as CSSProperties}>
            <button type="button" className="sp-perc-t" aria-expanded={aperto === 'fuori'} onClick={() => setAperto(aperto === 'fuori' ? null : 'fuori')}>
              <span className="sp-barra" aria-hidden="true" /><span className="sp-t"><b>In agenda, fuori dai percorsi</b><small>{fuori.length} {fuori.length === 1 ? 'impegno' : 'impegni'}</small></span>
              <i aria-hidden="true">{aperto === 'fuori' ? '▾' : '›'}</i></button>
            {aperto === 'fuori' && rotaia([...fuori].sort((a, b) => (a.data < b.data ? -1 : 1)))}
          </div>}
          {ctx.soloVisite && <p className="sp-nota">Gli esami si vedono più chiari, per orientarsi: una medicina la prescrive una visita, o una telefonata col medico.</p>}
          {ctx.soloImpegni && <p className="sp-nota">Le cose già fatte si vedono più chiare, per orientarsi: si sceglie un impegno ancora da fare.</p>}
          {ctx.personaId && !ctx.soloImpegni && <NuovaVisita d={d} ctx={ctx} creata={(id) => setScelto(id)} />}
          <button type="button" className={`sp-voce nessuna${scelto === null ? ' on' : ''}`} onClick={() => setScelto(null)}>
            <span className="sp-t"><b>{ctx.nessuna ?? 'Non lo so / nessuna'}</b><small>resta senza: si può dire dopo</small></span><i aria-hidden="true">{scelto === null ? '✓' : ''}</i></button>
        </>}
        <button type="button" className="ds-salva" onClick={() => scegli(scelto)}>{conferma ? conferma(sc) : sc ? `Va bene: ${sc.tit}${sc.ev ? `, ${corto(sc.data)}` : ''}` : 'Va bene: nessuna'}</button>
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
