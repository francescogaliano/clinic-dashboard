/*
 * Il quadro clinico (si apre da Oggi, nel pannello): cosa ha la persona, con cosa si segue, cosa
 * dicono i referti. Le Linee raccontano cosa succede nel tempo; qui non si ripetono i passi, si
 * rimanda al percorso. Mockup approvato il 12/12/2026 (canvas «Quadro: il foglio del passo sul
 * binario», terza versione del quadro clinico).
 * Regola 5: i valori sono quelli stampati, in grigio, senza soglie né colori di giudizio. Il valore
 * da seguire di una condizione lo sceglie l'utente (0023); se non l'ha scelto si mostra l'ultimo
 * referto dell'area.
 */
import { useMemo, useState, type CSSProperties } from 'react';
import type { Condizione, Evento, Farmaco } from '@quadro/shared';
import { TIPI_EVENTO, corto, oggiIso } from './comuni';
import { azioni } from './dati';
import { percorsi } from './Percorsi';
import { serie, type Serie } from './Valori';
import { comeStaAndando } from './Panoramica';
import type { Comuni } from './Quadro';
import type { Banda } from './Pannello';

const REFERTI = new Set(['esame', 'imaging', 'visita']);
const numero = (v: number) => v.toLocaleString('it-IT', { maximumFractionDigits: 2 });
const breve = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }).replace('.', '');
function daQuanto(dal: string): string {
  if (!dal) return '';
  const [a, m] = dal.split('-').map(Number) as [number, number];
  const [oa, om] = oggiIso().split('-').map(Number) as [number, number];
  const mesi = (oa - a) * 12 + (om - m);
  return mesi < 1 ? 'da questo mese' : mesi === 1 ? 'da 1 mese' : mesi < 24 ? `da ${mesi} mesi` : `da ${Math.floor(mesi / 12)} anni`;
}

/* ---- cosa sta attorno a una condizione: il suo percorso, le cure, i referti, i valori */
function intorno(p: Condizione, c: Comuni) {
  const { d } = c;
  const perc = percorsi(d).find((x) => x.cond.some((y) => y.id === p.id)) ?? null;
  /* le cure: quelle nate nel suo percorso; senza percorso, quelle della sua area */
  const curePerc = perc ? perc.ter.filter((t) => t.tipo === 'avvio' && !t.f.sospeso).map((t) => t.f) : [];
  const cure: Farmaco[] = curePerc.length ? curePerc : d.farmaci.filter((f) => !f.sospeso && f.aree.includes(p.area));
  const delPercorso = curePerc.length > 0;
  const referti = d.eventi.filter((e) => REFERTI.has(e.tipo) && e.aree.includes(p.area) && e.data <= oggiIso())
    .sort((a, b) => b.data.localeCompare(a.data));
  const tutte = serie(d.analiti, d.misure);
  const scelta = p.analita_id ? tutte.find((s) => s.a.id === p.analita_id) ?? null : null;
  return { perc, cure, delPercorso, referti, serie: tutte.filter((s) => s.a.aree.includes(p.area)), scelta };
}

/** Una lineetta fra i valori registrati, sulla sua scala: l'andamento, non un giudizio. */
function Lineetta({ s, w = 116, h = 30 }: { s: Serie; w?: number; h?: number }) {
  const vs = s.misure.map((m) => m.valore).filter((v): v is number => v !== null).slice(-6);
  if (vs.length < 2) return null;
  const lo = Math.min(...vs), hi = Math.max(...vs), r = hi - lo || 1;
  const pt = vs.map((v, i) => [4 + (i * (w - 8)) / (vs.length - 1), h - 4 - ((v - lo) / r) * (h - 8)] as const);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="qc-lin">
      <path d={`M${pt.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' L')}`} />
      <circle cx={pt.at(-1)![0]} cy={pt.at(-1)![1]} r="3.5" />
    </svg>
  );
}
const ultimo = (s: Serie) => s.misure.at(-1)!;
const mostra = (s: Serie) => { const m = ultimo(s); return m.valore !== null ? numero(m.valore) : m.testo; };

/** Condividere il riepilogo: il menu del telefono se c'è, altrimenti il testo copiato. */
export function useCondividi(c: Comuni) {
  const [fatto, setFatto] = useState('');
  const condividi = async () => {
    const nome = [c.d.profilo.nome, c.d.profilo.cognome].filter(Boolean).join(' ');
    const testo = [`Riepilogo per il medico — ${nome}`, ...comeStaAndando(c.d)].join('\n\n');
    try {
      if (navigator.share) { await navigator.share({ title: `Riepilogo — ${nome}`, text: testo }); return; }
      await navigator.clipboard.writeText(testo); setFatto('Copiato: incollalo dove vuoi');
    } catch (x) {
      if ((x as Error)?.name !== 'AbortError') setFatto('Non riesco a condividerlo da qui: aprilo e copialo a mano');
    }
  };
  return { condividi, fatto };
}

function RiepilogoBreve({ c }: { c: Comuni }) {
  const righe = comeStaAndando(c.d);
  const { condividi, fatto } = useCondividi(c);
  const primo = righe.find((x) => x.startsWith('Condizioni registrate')) ?? righe[0] ?? '';
  return (
    <section className="og-box qc-riep-b" aria-label="Riepilogo per il medico">
      <div className="qc-riep-t">
        <span className="qc-pal" style={{ ['--c' as string]: 'var(--visita)' } as CSSProperties} aria-hidden="true">🏥</span>
        <span><b>Riepilogo per il medico</b><small>condizioni, cure, ultimi 30 giorni, prossimi impegni</small></span>
      </div>
      {primo && <p className="qc-riep-p">«{primo.length > 190 ? `${primo.slice(0, 190).replace(/\s+\S*$/, '')}…` : primo}»</p>}
      <div className="qc-az">
        <button type="button" className="og-prim" onClick={() => c.vai('riepilogo')}>Leggilo intero</button>
        <button type="button" className="og-sec" onClick={() => void condividi()}>Condividi</button>
      </div>
      {fatto && <p className="qc-nota" role="status">{fatto}</p>}
    </section>
  );
}

export function QuadroPagina({ c }: { c: Comuni }) {
  const { d, aree, nuovo, puoScrivere } = c;
  const [filtro, setFiltro] = useState<string | null>(null);
  const inCorso = d.condizioni.filter((p) => p.stato !== 'risolto');
  const risolte = d.condizioni.filter((p) => p.stato === 'risolto');
  const [vediRisolte, setVediRisolte] = useState(false);
  const areeQui = aree.tutte.filter((a) => inCorso.some((p) => p.area === a.id));
  const mostrate = (vediRisolte ? risolte : inCorso).filter((p) => !filtro || p.area === filtro);
  return (
    <div className="qc">
      {!vediRisolte && <RiepilogoBreve c={c} />}
      {areeQui.length > 0 && !vediRisolte && (
        <div className="qc-aree" style={{ gridTemplateColumns: `repeat(${Math.min(3, areeQui.length)}, minmax(0, 1fr))` }}>
          {areeQui.map((a) => {
            const qui = inCorso.filter((p) => p.area === a.id);
            const cure = d.farmaci.filter((f) => !f.sospeso && f.aree.includes(a.id)).length;
            const on = filtro === a.id;
            return (
              <button key={a.id} type="button" aria-pressed={on} className={`qc-area${on ? ' on' : ''}${filtro && !on ? ' spenta' : ''}`}
                style={{ ['--c' as string]: a.colore } as CSSProperties} onClick={() => setFiltro(on ? null : a.id)}>
                <span className="qc-pal" aria-hidden="true">{aree.icona(a.id)}</span>
                <b>{a.nome}</b>
                <small>{qui.length} {qui.length === 1 ? 'condizione' : 'condizioni'} · {cure} {cure === 1 ? 'cura' : 'cure'}</small>
              </button>
            );
          })}
        </div>
      )}
      {vediRisolte && <p className="tf-lab">Risolte · {risolte.length}</p>}
      {mostrate.length === 0 && <p className="empty">{vediRisolte ? 'Nessuna diagnosi risolta.' : 'Nessuna diagnosi registrata: si aggiungono dalla scheda di una visita, o qui sotto se sono già note.'}</p>}
      {mostrate.map((p) => <Scheda key={p.id} p={p} c={c} />)}
      <div className="qc-piede">
        {puoScrivere && <button type="button" className="qc-agg" onClick={() => nuovo('condizioni')}>
          <span className="qc-agg-piu" aria-hidden="true">＋</span>
          <span className="qc-agg-t"><b>Aggiungi una diagnosi già nota</b><small>quelle nuove si registrano dalla visita in cui il medico le ha indicate</small></span>
        </button>}
        <button type="button" className="qc-ris" onClick={() => { setVediRisolte(!vediRisolte); setFiltro(null); }}>{vediRisolte ? '‹ Torna a quelle in corso' : `Vedi le risolte · ${risolte.length}`}</button>
      </div>
      <p className="qc-nota">I valori sono quelli stampati sui referti, nell’ordine in cui sono arrivati. Quadro non li giudica.</p>
    </div>
  );
}

function Scheda({ p, c }: { p: Condizione; c: Comuni }) {
  const { aree, vai, d } = c;
  const x = intorno(p, c);
  const ref = x.referti[0];
  const valoriDi = (e: Evento) => d.misure.filter((m) => m.evento_id === e.id).length;
  const nomeP = x.perc ? d.nomiPercorso.get(x.perc.radice.id) ?? x.perc.radice.tit : '';
  return (
    <div className="qc-sc" style={{ ['--c' as string]: aree.colore(p.area) } as CSSProperties}>
      <button type="button" className="qc-sc-apri" onClick={() => vai('condizione', p.id)} aria-label={`${p.nome}: apri`}>
        <span className="qc-sc-t"><b>{p.nome}</b><small>{aree.icona(p.area)} {daQuanto(p.dal)}{p.stato !== 'attivo' ? ` · ${p.stato}` : ''}</small></span>
        <span className="qc-sc-corpo">
          <span className="qc-sc-sx">
            <small className="qc-lab">{x.delPercorso ? 'Si segue con' : x.cure.length ? 'Cure dell’area' : 'Cure'}</small>
            {x.cure.length ? <span className="qc-chips">{x.cure.map((f) => <span key={f.id} className="qc-chip"><i aria-hidden="true">💊</i>{f.nome}</span>)}</span>
              : <span className="qc-vuoto">nessuna cura registrata</span>}
            {p.note && <span className="qc-nota-m">«{p.note}»</span>}
          </span>
          <span className="qc-sc-dx">
            {x.scelta ? <>
              <small className="qc-lab">{x.scelta.a.nome}</small>
              <span className="qc-val"><b>{mostra(x.scelta)}</b> <small>{x.scelta.um}</small></span>
              <Lineetta s={x.scelta} />
              <small className="qc-quando">{breve(ultimo(x.scelta).data)} · {x.scelta.misure.length} {x.scelta.misure.length === 1 ? 'misura' : 'misure'}</small>
            </> : ref ? <>
              <small className="qc-lab">Ultimo referto</small>
              <span className="qc-ref">{ref.tit || TIPI_EVENTO[ref.tipo]?.eti}</span>
              <small className="qc-quando">{breve(ref.data)}{valoriDi(ref) ? ` · ${valoriDi(ref)} ${valoriDi(ref) === 1 ? 'valore' : 'valori'}` : ''}</small>
            </> : <><small className="qc-lab">Referti</small><span className="qc-vuoto">ancora nessuno</span></>}
          </span>
        </span>
      </button>
      <div className="qc-sc-piede">
        {x.perc ? <button type="button" onClick={() => vai('percorso', x.perc!.radice.id)}>Percorso: {nomeP} ›</button>
          : <span className="qc-vuoto">nessun percorso</span>}
        <span>{x.referti.length} {x.referti.length === 1 ? 'referto' : 'referti'}</span>
      </div>
    </div>
  );
}

/** Testata del pannello di una condizione: banda nel colore dell'area, come le Linee. */
export function bandaCondizione(p: Condizione, c: Comuni): { titolo: string; sotto?: string; banda?: Banda } {
  return { titolo: p.nome, sotto: `${c.aree.nome(p.area)}${p.dal ? ` · dal ${corto(p.dal)}` : ''}`, banda: { colore: c.aree.colore(p.area), icona: c.aree.icona(p.area) } };
}

export function CondizionePagina({ p, c }: { p: Condizione; c: Comuni }) {
  const { d, aree, vai, modifica, esegui, puoScrivere } = c;
  const x = intorno(p, c);
  const [vista, setVista] = useState<string | null>(null);
  /* il valore mostrato: quello toccato, poi quello seguito; altrimenti l'ultimo referto con i suoi valori */
  const tutteSerie = useMemo(() => serie(d.analiti, d.misure), [d]);
  const s = tutteSerie.find((y) => y.chiave === vista) ?? x.scelta ?? null;
  const conValori = x.referti.find((e) => d.misure.some((m) => m.evento_id === e.id)) ?? null;
  const valoriRef = conValori ? tutteSerie.filter((y) => y.misure.some((m) => m.evento_id === conValori.id)) : [];
  /* le scelte in alto: i valori dell'area, più quello mostrato se viene da un'altra area */
  const scelte = s && !x.serie.some((y) => y.chiave === s.chiave) ? [...x.serie, s] : x.serie;
  const origine = p.origine_id ? d.eventi.find((e) => e.id === p.origine_id) : null;
  const nomeP = x.perc ? d.nomiPercorso.get(x.perc.radice.id) ?? x.perc.radice.tit : '';
  const segui = (analita: string | null) => void esegui(azioni.modifica('condizioni', p.id, { analita_id: analita }));
  return (
    <div className="qc qc-cond">
      <section className="og-box" aria-label="Valori registrati">
        {s ? <>
          {vista && !x.scelta && <button type="button" className="tf-link" onClick={() => setVista(null)}>‹ ultimo referto</button>}
          {scelte.length > 1 && (
            <div className="qc-schede" role="group" aria-label="Quale valore">
              {scelte.map((y) => <button key={y.chiave} type="button" aria-pressed={y.chiave === s.chiave} className={y.chiave === s.chiave ? 'on' : undefined} onClick={() => setVista(y.chiave)}>{y.a.nome}{y.spec && ` ${y.spec}`}</button>)}
            </div>)}
          <div className="qc-big"><b>{mostra(s)}</b> <small>{s.um} · {corto(ultimo(s).data)}</small></div>
          <Grafico s={s} cure={x.cure} />
          <p className="qc-nota">Come stampato sui referti. Nessuna soglia, nessun giudizio.</p>
          {puoScrivere && (x.scelta?.chiave === s.chiave
            ? <button type="button" className="tf-link" onClick={() => segui(null)}>È il valore seguito nel quadro · torna all’ultimo referto</button>
            : <button type="button" className="tf-link" onClick={() => segui(s.a.id)}>Segui {s.a.nome} nel quadro clinico</button>)}
        </> : conValori ? <>
          <small className="qc-lab">Ultimo referto</small>
          <button type="button" className="qc-ref-t" onClick={() => vai('storia', conValori.id)}><b>{conValori.tit || TIPI_EVENTO[conValori.tipo]?.eti}</b><small>{[conValori.dove, corto(conValori.data)].filter(Boolean).join(' · ')} ›</small></button>
          <div className="qc-valori">
            {valoriRef.map((y) => { const m = y.misure.find((z) => z.evento_id === conValori.id)!; return (
              <button key={y.chiave} type="button" onClick={() => setVista(y.chiave)}>
                <span>{y.a.nome}{y.spec && ` ${y.spec}`}</span><b>{m.valore !== null ? numero(m.valore) : m.testo}</b><small>{y.um}</small>
              </button>); })}
          </div>
          <p className="qc-nota">Tocca un valore per vederne l’andamento e, se vuoi, seguirlo nel quadro clinico.</p>
        </> : <p className="empty">Nessun valore registrato per {aree.nome(p.area)}.</p>}
      </section>

      {x.cure.length > 0 && <>
        <p className="tf-lab">{x.delPercorso ? 'Si segue con' : 'Cure dell’area'}</p>
        <div className="og-box qc-righe">
          {x.cure.map((f) => (
            <button key={f.id} type="button" className="qc-riga" onClick={() => vai('farmaco', f.id)}>
              <i className="qc-pal-m" aria-hidden="true" style={{ borderColor: 'var(--terapia)' }}>💊</i>
              <span><b>{[f.nome, f.dose].filter(Boolean).join(' ')}</b><small>{[f.freq, f.dal && `dal ${corto(f.dal)}`].filter(Boolean).join(' · ')}</small></span>
              <span aria-hidden="true">›</span>
            </button>))}
        </div>
      </>}

      {x.referti.length > 0 && <>
        <p className="tf-lab">Referti · {x.referti.length}</p>
        <div className="og-box qc-righe">
          {x.referti.slice(0, 6).map((e) => (
            <button key={e.id} type="button" className="qc-riga" onClick={() => vai('storia', e.id)}>
              <i className="qc-pal-m" aria-hidden="true" style={{ borderColor: TIPI_EVENTO[e.tipo]?.colore }}>{aree.icona(p.area)}</i>
              <span><b>{e.tit || TIPI_EVENTO[e.tipo]?.eti}</b><small>{[e.dove, corto(e.data)].filter(Boolean).join(' · ')}</small></span>
              <span aria-hidden="true">›</span>
            </button>))}
          {x.referti.length > 6 && <button type="button" className="qc-riga" onClick={() => vai('documenti')}><span><small>e altri {x.referti.length - 6} nell’archivio</small></span><span aria-hidden="true">›</span></button>}
        </div>
      </>}

      <section className="og-box qc-fondo">
        {p.note && <><small className="qc-lab">Nota del medico</small><p className="qc-nota-m">«{p.note}»</p></>}
        <div className="qc-legami">
          <span>nasce da {origine ? <button type="button" className="tf-link" onClick={() => vai('storia', origine.id)}>{origine.tit || TIPI_EVENTO[origine.tipo]?.eti}, {corto(origine.data)} ›</button>
            : puoScrivere ? <button type="button" className="tf-link" onClick={() => modifica('condizioni', p.id)}>+ collega la visita</button> : '—'}</span>
          {x.perc && <span>si segue nel <button type="button" className="tf-link" onClick={() => vai('percorso', x.perc!.radice.id)}>percorso {nomeP} ›</button></span>}
        </div>
        {puoScrivere && <button type="button" className="og-sec" style={{ marginTop: 10 }} onClick={() => modifica('condizioni', p.id)}>Modifica la diagnosi</button>}
      </section>
    </div>
  );
}

/** Il grafico dei valori: punti con il valore e la data, e una riga tratteggiata dove è iniziata una cura. */
function Grafico({ s, cure }: { s: Serie; cure: Farmaco[] }) {
  const pt = s.misure.filter((m) => m.valore !== null).slice(-8);
  if (pt.length < 2) return null;
  const W = 340, H = 132;
  const t = (iso: string) => new Date(`${iso}T00:00:00`).getTime();
  const t0 = t(pt[0]!.data), t1 = t(pt.at(-1)!.data), dt = t1 - t0 || 1;
  const X = (iso: string) => 16 + ((t(iso) - t0) / dt) * (W - 32);
  const vs = pt.map((m) => m.valore!), lo = Math.min(...vs), hi = Math.max(...vs), r = hi - lo || 1;
  const Y = (v: number) => 98 - ((v - lo) / r) * 58;
  const inizi = cure.filter((f) => f.dal && f.dal > pt[0]!.data && f.dal < pt.at(-1)!.data);
  return (
    <svg className="qc-graf" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${s.a.nome}: ${pt.map((m) => `${breve(m.data)} ${numero(m.valore!)}`).join(', ')}`}>
      <line x1="0" y1="112" x2={W} y2="112" className="asse" />
      {inizi.map((f) => <g key={f.id} className="cura"><line x1={X(f.dal)} y1="8" x2={X(f.dal)} y2="112" /><text x={X(f.dal) + 5} y="16">{f.nome} dal {breve(f.dal)}</text></g>)}
      <path d={`M${pt.map((m) => `${X(m.data).toFixed(1)} ${Y(m.valore!).toFixed(1)}`).join(' L')}`} className="linea" />
      {pt.map((m, i) => {
        const anc = i === 0 ? 'start' : i === pt.length - 1 ? 'end' : 'middle';
        return (
          <g key={m.id}>
            <circle cx={X(m.data)} cy={Y(m.valore!)} r="5" className="punto" />
            <text x={X(m.data)} y={Y(m.valore!) - 11} textAnchor={anc} className="v">{numero(m.valore!)}</text>
            <text x={X(m.data)} y="128" textAnchor={anc} className="d">{breve(m.data)}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function RiepilogoPagina({ c }: { c: Comuni }) {
  const { condividi, fatto } = useCondividi(c);
  return (
    <div className="qc">
      <p className="qc-nota" style={{ marginTop: 0 }}>Da leggere o mostrare al medico: solo fatti registrati, nessun giudizio.</p>
      <div className="og-box">{comeStaAndando(c.d).map((x, i) => <p key={i} className="qc-riep">{x}</p>)}</div>
      <div className="qc-az"><button type="button" className="og-prim" onClick={() => void condividi()}>Condividi</button></div>
      {fatto && <p className="qc-nota" role="status">{fatto}</p>}
    </div>
  );
}
