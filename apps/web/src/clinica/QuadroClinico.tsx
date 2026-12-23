/*
 * Il quadro clinico (si apre da Oggi, nel pannello): cosa ha la persona, con cosa si segue, cosa
 * dicono i referti. Le Linee raccontano cosa succede nel tempo; qui non si ripetono i passi, si
 * rimanda al percorso. Mockup approvato il 12/12/2026 (canvas «Quadro: il foglio del passo sul
 * binario», terza versione del quadro clinico).
 * Regola 5: i valori sono quelli stampati, in grigio, senza soglie né colori di giudizio. Il valore
 * da seguire di una condizione lo sceglie l'utente (0023); se non l'ha scelto si mostra l'ultimo
 * referto dell'area.
 */
import { icoCura } from './scorte';
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { curaIl, type Condizione, type Evento, type Farmaco } from '@quadro/shared';
import { TIPI_EVENTO, corto, oggiIso, cortoEv } from './comuni';
import { z } from 'zod';
import { chiama, post } from '../api';
import { azioni } from './dati';
import { percorsi } from './Percorsi';
import { serie, type Serie } from './Valori';
import { cureDi, daChiedere, proposteCure, proposteReferti, refertiDi, TIPI_REFERTO } from './legamiCondizione';
import { comeStaAndando } from './Panoramica';
import type { Comuni } from './Quadro';
import { comeDetta } from './DaScrivere';
import { DoveSta, Fondo, nodoCura, nodoEvento } from './Scheda';
import type { Banda } from './Pannello';
import { CosaManca, Info, Parte, TestoLungo, type Voce } from './Parti';
import { FoglioBasso } from './Telefono';

const numero = (v: number) => v.toLocaleString('it-IT', { maximumFractionDigits: 2 });
const breve = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', ...(iso.slice(0, 4) === oggiIso().slice(0, 4) ? {} : { year: 'numeric' }) }).replace('.', '');
function daQuanto(dal: string): string {
  if (!dal) return '';
  const [a, m] = dal.split('-').map(Number) as [number, number];
  const [oa, om] = oggiIso().split('-').map(Number) as [number, number];
  const mesi = (oa - a) * 12 + (om - m);
  return mesi < 1 ? 'da questo mese' : mesi === 1 ? 'da 1 mese' : mesi < 24 ? `da ${mesi} mesi` : `da ${Math.floor(mesi / 12)} anni`;
}

/* ---- cosa sta attorno a una condizione: i SUOI legami (0024), scelti dall'utente, e le proposte.
   Niente più dall'area: sotto «pressione alta» usciva la statina del colesterolo. */
export function intorno(p: Condizione, c: Comuni) {
  const { d } = c;
  const oggi = oggiIso();
  const perc = percorsi(d).find((x) => x.cond.some((y) => y.id === p.id)) ?? null;
  const delPercorso = new Set(perc ? perc.ter.filter((t) => t.tipo === 'avvio').map((t) => t.f.id) : []);
  const cure = cureDi(p, d.farmaci);
  const referti = refertiDi(p, d.eventi, oggi);
  const propCure = proposteCure(p, d.farmaci, delPercorso);
  const propRef = proposteReferti(p, d.eventi, d.misure, oggi);
  const tutte = serie(d.analiti, d.misure);
  const scelta = p.analita_id ? tutte.find((s) => s.a.id === p.analita_id) ?? null : null;
  /* i valori dei suoi referti (per scegliere cosa seguire), e quelli dell'area finché non ne ha */
  const suoi = new Set(referti.map((e) => e.id));
  const daiReferti = tutte.filter((s) => s.misure.some((m) => m.evento_id && suoi.has(m.evento_id)));
  return { perc, cure, referti, propCure, propRef, proposte: propCure.length + propRef.length, scelta,
    serie: daiReferti.length ? daiReferti : scelta ? [] : tutte.filter((s) => s.a.aree.includes(p.area)) };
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
  const primo = righe.find((x) => x.startsWith('Diagnosi registrate')) ?? righe[0] ?? '';
  return (
    <section className="og-box qc-riep-b" aria-label="Riepilogo per il medico">
      <div className="qc-riep-t">
        <span className="qc-pal" style={{ ['--c' as string]: 'var(--visita)' } as CSSProperties} aria-hidden="true">🏥</span>
        <span><b>Riepilogo per il medico</b><small>diagnosi, cure, ultimi 30 giorni, prossimi impegni</small></span>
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
  const daConfermare = inCorso.map((p) => ({ p, n: intorno(p, c).proposte })).filter((x) => x.n > 0);
  const totProposte = daConfermare.reduce((t, x) => t + x.n, 0);
  return (
    <div className="qc">
      {!vediRisolte && <RiepilogoBreve c={c} />}
      {areeQui.length > 0 && !vediRisolte && (
        <div className="qc-aree" style={{ gridTemplateColumns: `repeat(${Math.min(3, areeQui.length)}, minmax(0, 1fr))` }}>
          {areeQui.map((a) => {
            const qui = inCorso.filter((p) => p.area === a.id);
            const cure = d.farmaci.filter((f) => !f.sospeso && qui.some((p) => p.id === f.condizione_id)).length;
            const on = filtro === a.id;
            return (
              <button key={a.id} type="button" aria-pressed={on} className={`qc-area${on ? ' on' : ''}${filtro && !on ? ' spenta' : ''}`}
                style={{ ['--c' as string]: a.colore } as CSSProperties} onClick={() => setFiltro(on ? null : a.id)}>
                <span className="qc-pal" aria-hidden="true">{aree.icona(a.id)}</span>
                <b>{a.nome}</b>
                <small>{qui.length} diagnosi · {cure} {cure === 1 ? 'cura' : 'cure'}</small>
              </button>
            );
          })}
        </div>
      )}
      {!vediRisolte && daConfermare.length > 0 && (
        <button type="button" className="qc-banner" onClick={() => c.vai('condizione', daConfermare[0]!.p.id)}>
          <i className="qc-pal-m tratt" aria-hidden="true" style={{ borderColor: 'var(--terapia)' }}>💡</i>
          <span><b>{totProposte} {totProposte === 1 ? 'legame da confermare' : 'legami da confermare'}</b>
            <small>cure e referti che sembrano di {daConfermare.length === 1 ? daConfermare[0]!.p.nome.toLowerCase() : `${daConfermare.length} diagnosi`}: decidi tu</small></span>
          <span aria-hidden="true">›</span>
        </button>)}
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
      <p className="qc-nota">Valori come stampati <Info titolo="I valori">I valori sono quelli stampati sui referti, nell’ordine in cui sono arrivati. Quadro non li giudica.</Info></p>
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
        <span className="qc-sc-t"><b>{p.nome}</b><small>{comeDetta(p) && <em className="qc-detta">{comeDetta(p)} · </em>}{aree.icona(p.area)} {daQuanto(p.dal)}{p.stato !== 'attivo' ? ` · ${p.stato}` : ''}</small></span>
        <span className="qc-sc-corpo">
          <span className="qc-sc-sx">
            <small className="qc-lab">Si cura con</small>
            {x.cure.length ? <span className="qc-chips">{x.cure.map((f) => <span key={f.id} className="qc-chip"><i aria-hidden="true">{icoCura(f)}</i>{f.nome}</span>)}</span>
              : <span className="qc-vuoto">{x.propCure.length ? 'da confermare' : 'nessuna cura collegata'}</span>}
            {p.note && <span className="qc-nota-m">«{p.note}»</span>}
          </span>
          <span className="qc-sc-dx">
            {x.scelta ? <>
              <small className="qc-lab">{x.scelta.a.nome}</small>
              <span className="qc-val"><b>{mostra(x.scelta)}</b> <small>{x.scelta.um}</small></span>
              <Lineetta s={x.scelta} />
              <small className="qc-quando">{breve(ultimo(x.scelta).data)} · {x.scelta.misure.length} {x.scelta.misure.length === 1 ? 'misura' : 'misure'}</small>
            </> : ref ? <>
              <small className="qc-lab">Ultimo referto suo</small>
              <span className="qc-ref">{ref.tit || TIPI_EVENTO[ref.tipo]?.eti}</span>
              <small className="qc-quando">{breve(ref.data)}{valoriDi(ref) ? ` · ${valoriDi(ref)} ${valoriDi(ref) === 1 ? 'valore' : 'valori'}` : ''}</small>
            </> : <><small className="qc-lab">Referti</small><span className="qc-vuoto">nessuno collegato</span></>}
          </span>
        </span>
      </button>
      <div className="qc-sc-piede">
        {x.perc ? <button type="button" onClick={() => vai('percorso', x.perc!.radice.id)}>Percorso: {nomeP} ›</button>
          : <span className="qc-vuoto">nessun percorso</span>}
        {x.proposte > 0 ? <button type="button" className="qc-da-conf" onClick={() => vai('condizione', p.id)}>{x.proposte} da confermare ›</button>
          : <span>{x.referti.length} {x.referti.length === 1 ? 'referto suo' : 'referti suoi'}</span>}
      </div>
    </div>
  );
}

/** Testata del pannello di una condizione: banda nel colore dell'area, come le Linee. */
export function bandaCondizione(p: Condizione, c: Comuni): { titolo: string; sotto?: string; banda?: Banda } {
  return { titolo: p.nome, sotto: `${comeDetta(p) ? comeDetta(p).replace(/^./, (l) => l.toUpperCase()) : 'Diagnosi'}${p.dal ? ` · dal ${corto(p.dal)}` : ''}`, banda: { colore: 'var(--diagnosi)', icona: c.aree.icona(p.area), area: `${c.aree.icona(p.area)} ${c.aree.nome(p.area).split(',')[0]!}`, chip: p.stato === 'risolto' ? { t: 'Passata', cl: 'chiuso' } : p.stato === 'cronico' ? { t: 'Nel tempo', cl: 'attesa' } : { t: 'In corso', cl: 'ok' } } };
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
  const manca: Voce[] = puoScrivere && p.stato !== 'risolto' ? [
    { ico: '🩺', t: 'Da quale visita', s: 'dove il medico l’ha detta', ok: Boolean(origine), az: ['＋ Visita', () => modifica('condizioni:chi', p.id)], col: 'var(--visita)' },
    { ico: '💊', t: 'Le cure', s: x.propCure.length ? `${x.propCure.length} da confermare qui sotto` : 'le medicine che prende per questa diagnosi', ok: x.cure.length > 0, az: null, col: 'var(--terapia)' },
    { ico: '📄', t: 'I referti', s: x.propRef.length ? `${x.propRef.length} da confermare qui sotto` : 'visite ed esami che la riguardano', ok: x.referti.length > 0, az: null, col: 'var(--esame)' },
  ] : [];
  return (
    <div className="qc qc-cond im sn" style={{ ['--t' as string]: 'var(--diagnosi)' }}>
      <DoveSta perc={x.perc ? { nome: nomeP, apri: () => vai('percorso', x.perc!.radice.id) } : null} prima={origine ? [nodoEvento(origine, c)] : []}
        qui={{ t: p.nome, s: [comeDetta(p), p.dal ? `dal ${corto(p.dal)}` : ''].filter(Boolean).join(' · ') || 'in corso', ico: aree.icona(p.area), col: 'var(--diagnosi)' }} vuoto="non è scritto in quale visita è stata detta"
        dopo={x.cure.map((f) => { const n = nodoCura(f, c); return { ...n, nato: false, s: `si cura con · ${n.s}` }; })} cambia={puoScrivere ? () => modifica('condizioni', p.id) : null} />
      <CosaManca voci={manca} />
      {(p.volte.length > 0 || p.stato === 'risolto') && <section className="og-box qc-volte" aria-label="Le volte prima">
        {p.stato === 'risolto' && <div className="qc-v-ora"><span><b>Passata{p.risolta_il ? ` dal ${corto(p.risolta_il)}` : ''}</b><small>se ritorna, riapri questa: la storia resta insieme</small></span>
          {puoScrivere && <button type="button" className="tf-link" onClick={() => void esegui(azioni.tornata(p.id))}>È tornata</button>}</div>}
        {p.volte.length > 0 && <><div className="tf-lab">{p.volte.length === 1 ? 'La volta prima' : `Le ${p.volte.length} volte prima`}</div>
          {[...p.volte].sort((a, b2) => b2.al.localeCompare(a.al)).map((v) => <div key={`${v.dal}-${v.al}`} className="qc-v-riga">{v.dal ? `dal ${corto(v.dal)} al ${corto(v.al)}` : `fino al ${corto(v.al)}`}</div>)}</>}
      </section>}
      {(s || conValori) && <section className="og-box" aria-label="Valori registrati">
        {s ? <>
          {vista && !x.scelta && <button type="button" className="tf-link" onClick={() => setVista(null)}>‹ ultimo referto</button>}
          {scelte.length > 1 && (
            <div className="qc-schede" role="group" aria-label="Quale valore">
              {scelte.map((y) => <button key={y.chiave} type="button" aria-pressed={y.chiave === s.chiave} className={y.chiave === s.chiave ? 'on' : undefined} onClick={() => setVista(y.chiave)}>{y.a.nome}{y.spec && ` ${y.spec}`}</button>)}
            </div>)}
          {scelte.length <= 1 && <p className="pv-eti">{s.a.nome}{s.spec && ` ${s.spec}`}</p>}
          <div className="qc-big"><b>{mostra(s)}</b> <small>{s.um} · {corto(ultimo(s).data)}</small></div>
          <Grafico s={s} cure={x.cure} />
          <p className="qc-nota">Come stampato sui referti <Info titolo="I valori">Quadro mostra i valori come sono scritti sui referti. Non mette soglie, non colora in rosso o in verde, non giudica: per capire cosa significano, chiedi al medico.</Info></p>
          {puoScrivere && (x.scelta?.chiave === s.chiave
            ? <button type="button" className="tf-link" onClick={() => segui(null)}>È il valore seguito nel quadro · torna all’ultimo referto</button>
            : <button type="button" className="tf-link" onClick={() => segui(s.a.id)}>Segui {s.a.nome} nel quadro clinico</button>)}
        </> : conValori ? <>
          <small className="qc-lab">Ultimo referto</small>
          <button type="button" className="qc-ref-t" onClick={() => vai('storia', conValori.id)}><b>{conValori.tit || TIPI_EVENTO[conValori.tipo]?.eti}</b><small>{[conValori.dove, cortoEv(conValori)].filter(Boolean).join(' · ')} ›</small></button>
          <div className="qc-valori">
            {valoriRef.map((y) => { const m = y.misure.find((z) => z.evento_id === conValori.id)!; return (
              <button key={y.chiave} type="button" onClick={() => setVista(y.chiave)}>
                <span>{y.a.nome}{y.spec && ` ${y.spec}`}</span><b>{m.valore !== null ? numero(m.valore) : m.testo}</b><small>{y.um}</small>
              </button>); })}
          </div>
          <p className="qc-nota">Tocca un valore <Info titolo="Seguire un valore">Toccando un valore vedi come è andato nel tempo. Se vuoi, lo «segui»: diventa il valore mostrato in grande per questa diagnosi.</Info></p>
        </> : null}
      </section>}

      <Parte ico="💊" tit="Si cura con" col="var(--terapia)" n={x.cure.length} max={3}
        vuoto={x.propCure.length ? undefined : 'Nessuna cura collegata a questa diagnosi.'}
        voci={x.cure.map((f) => (
          <button key={f.id} type="button" className="qc-riga" onClick={() => vai('farmaco', f.id)}>
            <i className="qc-pal-m" aria-hidden="true" style={{ borderColor: 'var(--terapia)' }}>{icoCura(f)}</i>
            <span><b>{[f.nome, curaIl(f, oggiIso()).dose].filter(Boolean).join(' ')}</b><small>{[curaIl(f, oggiIso()).freq, f.dal && `dal ${corto(f.dal)}`].filter(Boolean).join(' · ')}</small></span>
            <span aria-hidden="true">›</span>
          </button>))}
        dopo={<>
          <InFila titolo={`Cure da confermare per «${p.nome}»`} voci={x.propCure.map(({ f, perche }) => (
            <Proposta key={f.id} ico={icoCura(f)} col="var(--terapia)" tit={`${f.nome} è per ${p.nome.toLowerCase()}?`}
              perche={perche} puo={puoScrivere}
              si={() => esegui(azioni.curaPer(f.id, p.id))} no={() => esegui(azioni.scarta(p.id, f.id))}
              nonSo={() => esegui(azioni.curaPer(f.id, null, true))} />))} />
          {puoScrivere && <Collega etichetta="Collega una cura" voci={d.farmaci.filter((f) => !f.sospeso && f.condizione_id !== p.id).map((f) => ({
            id: f.id, tit: f.nome, sotto: f.condizione_id ? `ora per ${d.condizioni.find((y) => y.id === f.condizione_id)?.nome ?? 'un’altra diagnosi'}` : f.condizione_da_chiedere ? 'da chiedere al medico' : 'per nessuna diagnosi',
          }))} vuoto="Non ci sono altre cure in corso." scegli={(id) => esegui(azioni.curaPer(id, p.id))} />}
        </>} />

      <Parte ico="📄" tit="Referti suoi" col="var(--esame)" n={x.referti.length} max={3}
        vuoto={x.propRef.length ? undefined : 'Nessun referto collegato: collegali da qui o dalla scheda del referto.'}
        voci={x.referti.map((e) => (
          <div key={e.id} className="qc-riga-c">
            <button type="button" className="qc-riga" onClick={() => vai('storia', e.id)}>
              <i className="qc-pal-m" aria-hidden="true" style={{ borderColor: TIPI_EVENTO[e.tipo]?.colore }}>{TIPI_EVENTO[e.tipo]?.icona ?? aree.icona(p.area)}</i>
              <span><b>{e.tit || TIPI_EVENTO[e.tipo]?.eti}</b><small>{[e.dove, cortoEv(e)].filter(Boolean).join(' · ')}</small></span>
              <span aria-hidden="true">›</span>
            </button>
            {puoScrivere && <button type="button" className="qc-togli" aria-label={`Scollega ${e.tit || 'il referto'}`} onClick={() => void esegui(azioni.togliReferto(p.id, e.id))}>✕</button>}
          </div>))}
        dopo={<>
          <InFila tutteSi={puoScrivere && x.propRef.length > 1 ? ['Sì a tutti', () => esegui(Promise.all(x.propRef.map(({ e }) => azioni.collegaReferto(p.id, e.id))))] : null}
            titolo={`Referti da confermare per «${p.nome}»`} voci={x.propRef.map(({ e, perche }) => (
            <Proposta key={e.id} ico={TIPI_EVENTO[e.tipo]?.icona ?? '🧪'} col={TIPI_EVENTO[e.tipo]?.colore ?? 'var(--esame)'} tit={`${e.tit || TIPI_EVENTO[e.tipo]?.eti}, ${cortoEv(e)}`}
              perche={`${perche} La metto fra i referti di «${p.nome}»?`} puo={puoScrivere} si={() => esegui(azioni.collegaReferto(p.id, e.id))} no={() => esegui(azioni.scarta(p.id, e.id))} />))} />
          {puoScrivere && <Collega etichetta="Collega un referto" voci={d.eventi.filter((e) => TIPI_REFERTO.has(e.tipo) && e.data <= oggiIso() && !p.referti.includes(e.id))
            .sort((a, b) => b.data.localeCompare(a.data)).slice(0, 30).map((e) => ({ id: e.id, tit: e.tit || TIPI_EVENTO[e.tipo]?.eti || 'Referto', sotto: [cortoEv(e), e.dove].filter(Boolean).join(' · ') }))}
            vuoto="Non ci sono altri referti registrati." scegli={(id) => esegui(azioni.collegaReferto(p.id, id))} />}
        </>} />

      {p.note && <section className="im-sez qc-nota-c"><h3>Nota del medico</h3><TestoLungo testo={p.note} righe={4} /></section>}


      {puoScrivere && <Fondo><button type="button" className="sn-prim" onClick={() => modifica('condizioni', p.id)}>Apri e cambia</button></Fondo>}
    </div>
  );
}

/** Le proposte una alla volta: la prima aperta, le altre in un foglio dal basso, così la parte non si allunga. */
function InFila({ voci, titolo, tutteSi }: { voci: ReactNode[]; titolo: string; tutteSi?: [string, () => Promise<unknown>] | null }) {
  const [aperto, setAperto] = useState(false);
  if (!voci.length) return null;
  return <>
    {voci[0]}
    {voci.length > 1 && <div className="qc-fila">
      <button type="button" className="pt-tutti" onClick={() => setAperto(true)}>Altre {voci.length - 1} da confermare ›</button>
      {tutteSi && <button type="button" className="pt-az" onClick={() => void tutteSi[1]()}>{tutteSi[0]}</button>}
    </div>}
    {aperto && <FoglioBasso titolo={titolo} chiudi={() => setAperto(false)}>{voci.slice(1)}</FoglioBasso>}
  </>;
}

/** Una proposta da confermare: Quadro l'ha trovata nei fatti registrati, decide l'utente. */
function Proposta({ ico, col, tit, perche, puo, si, no, nonSo }: {
  ico: string; col: string; tit: string; perche: string; puo: boolean;
  si: () => Promise<unknown>; no: () => Promise<unknown>; nonSo?: () => Promise<unknown>;
}) {
  return (
    <div className="qc-prop">
      <div className="qc-prop-t"><i className="qc-pal-m tratt" aria-hidden="true" style={{ borderColor: col }}>{ico}</i><span><b>{tit}</b><small>{perche}</small></span></div>
      {puo && <div className="qc-prop-az">
        <button type="button" className="og-prim" onClick={() => void si()}>Sì</button>
        <button type="button" className="og-sec" onClick={() => void no()}>No</button>
        {nonSo && <button type="button" className="og-sec lungo" onClick={() => void nonSo()}>Non lo so</button>}
      </div>}
      {nonSo && <p className="qc-nota qc-prop-info">Cosa vuol dire ciascuno <Info titolo="Sì, No, Non lo so"><p><b>Sì</b>: la prende per questa diagnosi.</p><p><b>No</b>: la prende per altro, o non per una diagnosi (un integratore, per prevenire). Non te la ripropone.</p><p><b>Non lo so</b>: diventa una domanda in «cosa portare al medico» per la prossima visita.</p></Info></p>}
    </div>
  );
}

/** «＋ Collega…»: si apre un elenco da cui scegliere. */
function Collega({ etichetta, voci, vuoto, scegli }: { etichetta: string; voci: { id: string; tit: string; sotto: string }[]; vuoto: string; scegli: (id: string) => Promise<unknown> }) {
  const [aperto, setAperto] = useState(false);
  return <>
    <button type="button" className="qc-collega" aria-expanded={aperto} onClick={() => setAperto(!aperto)}><i aria-hidden="true">{aperto ? '−' : '＋'}</i>{etichetta}</button>
    {aperto && <FoglioBasso titolo={etichetta} chiudi={() => setAperto(false)}>{voci.length ? <div className="qc-scegli">{voci.map((v) => (
      <button key={v.id} type="button" onClick={() => { setAperto(false); void scegli(v.id); }}><b>{v.tit}</b><small>{v.sotto}</small></button>))}</div>
      : <p className="qc-vuoto qc-pad">{vuoto}</p>}</FoglioBasso>}
  </>;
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

/** Una pagina pulita con il solo riepilogo, da stampare o salvare come PDF dal telefono. */
function stampaRiepilogo(c: Comuni) {
  const nome = [c.d.profilo.nome, c.d.profilo.cognome].filter(Boolean).join(' ');
  const esc = (t: string) => t.replace(/[&<>]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[x]!);
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.write(`<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Riepilogo — ${esc(nome)}</title>
<style>body{font:15px/1.5 Georgia,serif;max-width:680px;margin:32px auto;padding:0 20px;color:#111}h1{font-size:22px;margin:0 0 4px}small{color:#555}p{margin:12px 0}</style></head>
<body><h1>Riepilogo per il medico — ${esc(nome)}</h1><small>Preparato il ${new Date().toLocaleDateString('it-IT')} con Quadro: solo fatti registrati, nessun giudizio.</small>
${comeStaAndando(c.d).map((x) => `<p>${esc(x)}</p>`).join('')}</body></html>`);
  w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
}

export function RiepilogoPagina({ c }: { c: Comuni }) {
  const { condividi, fatto } = useCondividi(c);
  return (
    <div className="qc">
      <p className="qc-nota" style={{ marginTop: 0 }}>Da mostrare al medico <Info titolo="Il riepilogo">Un riassunto da leggere o mostrare al medico: solo fatti registrati (diagnosi, medicine, ultimi referti), nessun giudizio.</Info></p>
      <div className="og-box">{comeStaAndando(c.d).map((x, i) => <p key={i} className="qc-riep">{x}</p>)}</div>
      <div className="qc-az"><button type="button" className="og-prim" onClick={() => void condividi()}>Condividi</button>
        <button type="button" className="og-sec" onClick={() => stampaRiepilogo(c)}>🖨 Stampa o salva PDF</button></div>
      {fatto && <p className="qc-nota" role="status">{fatto}</p>}
    </div>
  );
}

/** Nella scheda di una cura: per quale diagnosi si prende. La sceglie l'utente; «Non lo so» diventa una domanda per il medico. */
export function PerQualeDiagnosi({ f, c }: { f: Farmaco; c: Comuni }) {
  const { d, aree, vai, esegui, puoScrivere } = c;
  const [cambia, setCambia] = useState(false);
  const cond = f.condizione_id ? d.condizioni.find((p) => p.id === f.condizione_id) : null;
  const scelte = d.condizioni.filter((p) => p.stato !== 'risolto' && p.id !== f.condizione_id);
  const scegliendo = puoScrivere && (cambia || (!cond && !f.condizione_da_chiedere));
  return (
    <section className="qc-perq" aria-label="Per quale diagnosi">
      <small className="qc-lab">Per quale diagnosi</small>
      {cond ? <button type="button" className="qc-riga" onClick={() => vai('condizione', cond.id)}>
          <i className="qc-pal-m" aria-hidden="true" style={{ borderColor: aree.colore(cond.area) }}>{aree.icona(cond.area)}</i>
          <span><b>{cond.nome}</b><small>scelta da te · nel quadro clinico</small></span><span aria-hidden="true">›</span></button>
        : f.condizione_da_chiedere ? <div className="qc-domanda"><b>Da chiedere al medico</b><small>Hai risposto «Non lo so»: è fra le domande da portare alla prossima visita.</small></div>
          : <p className="qc-vuoto">Non è indicata. Se il referto o la ricetta non lo dicono, chiedilo al medico.</p>}
      {scegliendo ? <>
        {scelte.length > 0 && <div className="qc-chips qc-chips-sc">{scelte.map((p) => (
          <button key={p.id} type="button" className="qc-chip" onClick={() => { setCambia(false); void esegui(azioni.curaPer(f.id, p.id)); }}>
            <i aria-hidden="true">{aree.icona(p.area)}</i>{p.nome}</button>))}</div>}
        <NuovaDiagnosiPer f={f} c={c} fatto={() => setCambia(false)} />
        {!f.condizione_da_chiedere && <button type="button" className="tf-link" onClick={() => { setCambia(false); void esegui(azioni.curaPer(f.id, null, true)); }}>Non lo so: lo chiedo al medico</button>}
        {cond && <button type="button" className="tf-link" onClick={() => { setCambia(false); void esegui(azioni.curaPer(f.id, null)); }}>Togli il collegamento</button>}
      </> : puoScrivere && <button type="button" className="tf-link" onClick={() => setCambia(true)}>{cond ? 'Cambia' : 'Il medico me l’ha detto: scegli la diagnosi'}</button>}
    </section>
  );
}

/** «＋ Un’altra diagnosi»: la scelta non resta chiusa su quelle che ci sono (13/12/2026). */
function NuovaDiagnosiPer({ f, c, fatto }: { f: Farmaco; c: Comuni; fatto: () => void }) {
  const [apri, setApri] = useState(false);
  const [nome, setNome] = useState('');
  const crea = async () => {
    const n = nome.trim(); if (!n) return;
    const gia = c.d.condizioni.find((p) => p.nome.trim().toLowerCase() === n.toLowerCase());
    const id = gia?.id ?? (await chiama(z.object({ id: z.string() }).passthrough(), `/api/persone/${c.personaId}/condizioni`, post({ nome: n, area: f.aree[0] ?? (c.d.aree.find((a) => a.id === 'generale')?.id ?? c.d.aree[0]?.id ?? 'generale') }))).id;
    await c.esegui(azioni.curaPer(f.id, id)); setNome(''); setApri(false); fatto();
  };
  return apri ? <div className="gd-nuovo" style={{ borderTop: 0, padding: '6px 0' }}>
      <input autoFocus value={nome} placeholder="con le parole del medico" aria-label="Un’altra diagnosi" onChange={(e) => setNome(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void crea(); }} />
      <button type="button" disabled={!nome.trim()} onClick={() => void crea()}>Aggiungi</button></div>
    : <button type="button" className="tf-link" onClick={() => setApri(true)}>＋ Un’altra diagnosi</button>;
}

/** Le domande aperte per il medico («Non lo so»), da portare alla prossima visita. */
export function DomandeMedico({ c, chiudi }: { c: Comuni; chiudi?: () => void }) {
  const domande = daChiedere(c.d.farmaci);
  /* gli esami a cui si è risposto «Non lo so» su a cosa servono (13/12/2026) */
  const esami = c.d.eventi.filter((e) => e.scopo === 'non_so');
  if (!domande.length && !esami.length) return null;
  return (
    <div className="qc-dom">
      <small className="qc-lab">Domande per il medico</small>
      {domande.map((f) => (
        <button key={f.id} type="button" className="qc-dom-r" onClick={() => { chiudi?.(); c.vai('farmaco', f.id); }}>
          <i className="qc-pal-m tratt" aria-hidden="true" style={{ borderColor: 'var(--terapia)' }}>❓</i>
          <span><b>A cosa serve {f.nome}?</b><small>per quale diagnosi: quando te lo dice, la scegli qui</small></span><span aria-hidden="true">›</span>
        </button>))}
      {esami.map((e) => (
        <button key={e.id} type="button" className="qc-dom-r" onClick={() => { chiudi?.(); c.vai('storia', e.id); }}>
          <i className="qc-pal-m tratt" aria-hidden="true" style={{ borderColor: 'var(--imaging)' }}>❓</i>
          <span><b>A cosa serve «{e.tit}»?</b><small>{cortoEv(e)} · quando te lo dice, lo scrivi nella sua scheda</small></span><span aria-hidden="true">›</span>
        </button>))}
    </div>
  );
}
