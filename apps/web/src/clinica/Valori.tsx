/*
 * Valori: i parametri per area, poi per disciplina e pannello (vecchia app:
 * vistaValori, schedaValore, dettaglio, grafico).
 *
 * Regola 5 — differenze VOLUTE dalla vecchia app:
 * - niente «Quello che non torna», niente «nella norma / sta migliorando /
 *   direzione sbagliata», niente valori o punti in rosso;
 * - la fascia nel grafico è l'intervallo STAMPATO dal laboratorio sull'ultima
 *   misura, in grigio, con l'etichetta che lo dice; nessun confronto calcolato.
 * Serie = stesso parametro, stessa specificazione, stessa GRANDEZZA. Le unità
 * della stessa grandezza si convertono con l'aritmetica (packages/shared/src/
 * unita.ts) nell'unita' della serie, e accanto resta sempre il valore stampato;
 * grandezze diverse non si mescolano mai.
 */
import { Info, TestoLungo } from './Parti';
import { useEffect, useRef, useState } from 'react';
import { VOCI, converti, grandezzaDi, stessaUnita, type Analita, type Misura } from '@quadro/shared';
import { corto, numero, cortoEv, delEv, ilEv } from './comuni';
import { chiama } from '../api';
import { z } from 'zod';
import type { Comuni } from './Quadro';
import { AvvisoSistemare, FoglioSistemare, SeparaDiNuovo, useDaSistemare, useFusioni } from './Sistemare';
import { FiltroArea } from './Telefono';
import type { Dati } from './dati';

/** Una misura nell'unita' della serie; `orig` c'è solo se è stata convertita. */
type Punto = Misura & { orig: { valore: number | null; min: number | null; max: number | null; um: string } | null };
export type Serie = { chiave: string; a: Analita; spec: string; um: string; misure: Punto[] };

export function serie(analiti: Analita[], misure: Misura[]): Serie[] {
  const per = new Map(analiti.map((a) => [a.id, a]));
  const m = new Map<string, { a: Analita; spec: string; g: string | null; misure: Misura[] }>();
  for (const x of misure) {
    const a = per.get(x.analita_id); if (!a) continue;
    const um = x.um || a.um;
    const g = grandezzaDi(um);
    const k = `${x.analita_id}|${x.spec}|${g ?? 'u:' + um}`;
    if (!m.has(k)) m.set(k, { a, spec: x.spec, g, misure: [] });
    m.get(k)!.misure.push({ ...x, um });
  }
  return [...m].map(([chiave, x]) => {
    x.misure.sort((p, q) => (p.data < q.data ? -1 : p.data > q.data ? 1 : 0));
    /* unità della serie: quella del catalogo, poi quella del parametro, poi l'ultima usata */
    const voce = x.a.catalogo ? VOCI.get(x.a.catalogo) : undefined;
    const um = x.g && voce?.um && voce.grandezza === x.g ? voce.um
      : x.g && grandezzaDi(x.a.um) === x.g ? x.a.um : x.misure.at(-1)!.um;
    const punti: Punto[] = x.misure.map((p) => {
      if (stessaUnita(p.um, um)) return { ...p, orig: null };
      const c = (v: number | null) => (v === null ? null : converti(v, p.um, um));
      return { ...p, valore: c(p.valore), min: c(p.min), max: c(p.max), um, orig: { valore: p.valore, min: p.min, max: p.max, um: p.um } };
    });
    return { chiave, a: x.a, spec: x.spec, um, misure: punti };
  });
}
const mostra = (x: Misura) => (x.valore !== null ? numero(x.valore) : x.testo);
const intervallo = (x: Pick<Misura, 'min' | 'max'>) => (x.min !== null && x.max !== null ? `${numero(x.min)}–${numero(x.max)}` : x.min !== null ? `≥ ${numero(x.min)}` : x.max !== null ? `≤ ${numero(x.max)}` : '');

export function Valori(c: Comuni) {
  return <ValoriNuovi {...c} />;
}

/* ------------------------------------------------------------ Valori (15/12/2026, mockup Val0-Val5)
   Tre viste, una cosa per vista: l'ultimo esame (i suoi valori accanto a quelli dell'esame prima), tutti i
   valori (per area, con la linea di ognuno) e quelli da seguire (scelti da chi segue la persona).
   Regola 5: niente colori che giudicano, niente «alto/basso»; la fascia è quella scritta sul referto. */
type Vista = 'ultimo' | 'tutti' | 'seguiti';
const VISTE: [Vista, string][] = [['ultimo', 'Ultimo esame'], ['tutti', 'Tutti i valori'], ['seguiti', 'Da seguire']];

function ValoriNuovi(c: Comuni) {
  const { d, puoScrivere, nuovo, fuoco } = c;
  const tutte = serie(d.analiti, d.misure);
  /* gli esami con valori, dal più recente */
  const conValori = d.eventi.filter((e) => d.misure.some((m) => m.evento_id === e.id));
  /* gli esami veri; il diario (attacchi, misure a casa) solo se non c'è nessun esame */
  const esami = (conValori.some((e) => e.tipo === 'esame') ? conValori.filter((e) => e.tipo === 'esame') : conValori).sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
  const [vista, setVista] = useState<Vista>(() => {
    try { const v = localStorage.getItem('quadro-vista-valori'); if (v === 'ultimo' || v === 'tutti' || v === 'seguiti') return v; } catch { /* niente */ }
    return 'ultimo';
  });
  const scegli = (v: Vista) => { setVista(v); try { localStorage.setItem('quadro-vista-valori', v); } catch { /* solo in memoria */ } };
  const [iEsame, setIEsame] = useState(0);
  useEffect(() => {
    if (fuoco?.startsWith('evento:')) { const i = esami.findIndex((e) => e.id === fuoco.slice(7)); if (i >= 0) { setIEsame(i); setVista('ultimo'); } }
    else if (fuoco) setVista('tutti');
  }, [fuoco]); // eslint-disable-line react-hooks/exhaustive-deps
  const { coda, ignora } = useDaSistemare(c);
  const [sistemare, setSistemare] = useState(false);
  if (!tutte.length) return (
    <div className="tf">
      <p className="empty">Ancora niente. I valori arrivano dai referti degli esami.</p>
      {puoScrivere && <button type="button" className="mini" onClick={() => nuovo('esame')}>＋ un esame con il referto</button>}
    </div>
  );
  const v = vista === 'ultimo' && !esami.length ? 'tutti' : vista;
  return (
    <div className="tf vl">
      <div className="vl-viste" role="tablist" aria-label="Come guardare i valori">
        {VISTE.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={v === k} className={v === k ? 'on' : ''} onClick={() => scegli(k)}>{t}</button>)}
      </div>
      {v === 'ultimo' && <UltimoEsame c={c} tutte={tutte} esami={esami} i={Math.min(iEsame, esami.length - 1)} sposta={setIEsame} />}
      {v === 'tutti' && <TuttiValori c={c} tutte={tutte} />}
      {v === 'seguiti' && <DaSeguire c={c} tutte={tutte} />}
      {sistemare && <FoglioSistemare c={c} coda={coda} ignora={ignora} chiudi={() => setSistemare(false)} />}
      {puoScrivere && coda.length > 0 && <button type="button" className="vl-sistemare" onClick={() => setSistemare(true)}>
        <span aria-hidden="true">🧩</span><span>{coda.length === 1 ? '1 cosa da sistemare' : `${coda.length} cose da sistemare`}: nomi doppi, unità</span><span aria-hidden="true">›</span></button>}
    </div>
  );
}

const fascia = (m: Pick<Misura, 'min' | 'max'>) => (m.min !== null && m.max !== null ? `${numero(m.min)}–${numero(m.max)}` : m.max !== null ? `fino a ${numero(m.max)}` : m.min !== null ? `da ${numero(m.min)}` : '');
const differenza = (a: number | null, b: number | null) => {
  if (a === null || b === null) return '';
  const x = Math.round((b - a) * 100) / 100;
  return `${x > 0 ? '+' : x < 0 ? '−' : '±'}${numero(Math.abs(x))}`;
};
const nomeDi = (s: Serie) => s.a.nome;

function UltimoEsame({ c, tutte, esami, i, sposta }: { c: Comuni; tutte: Serie[]; esami: Dati['eventi']; i: number; sposta: (i: number) => void }) {
  const e = esami[i]!;
  const prima = esami[i + 1];
  const righe = tutte.flatMap((s) => {
    const k = s.misure.findIndex((m) => m.evento_id === e.id);
    if (k < 0) return [];
    return [{ s, m: s.misure[k]!, prec: k > 0 ? s.misure[k - 1]! : null }];
  });
  return (
    <section className="vl-esame" aria-label={`Valori di ${e.tit}`}>
      <div className="vl-esame-testa">
        <span className="vl-pall" aria-hidden="true">🧪</span>
        <span className="vl-esame-t"><b>{e.tit || 'Esame'}</b><small>{[cortoEv(e), e.dove, `${righe.length} ${righe.length === 1 ? 'valore' : 'valori'}`].filter(Boolean).join(' · ')}</small></span>
        <button type="button" className="tf-link" onClick={() => c.vai('storia', e.id)}>referto ›</button>
      </div>
      <div className="vl-col" aria-hidden="true"><span>Valore</span><span>prima</span><span className="on">{corto(e.data).slice(0, 5)}</span></div>
      {righe.map(({ s, m, prec }) => (
        <button type="button" key={s.chiave} className="vl-riga-e" onClick={() => c.vai('valore', s.chiave)}>
          <span className="vl-t"><b>{nomeDi(s)}</b><small>{fascia(m) ? `sul referto: ${fascia(m)} ${s.um}` : s.um}{prec ? ` · prima ${ilEv(prec)}` : ''}</small></span>
          <span className="vl-prima">{prec ? mostra(prec) : '—'}</span>
          <span className="vl-ora"><b>{mostra(m)}</b>{m.orig && <small>era {numero(m.orig.valore)} {m.orig.um}</small>}</span>
        </button>
      ))}
      <div className="vl-naviga">
        {prima ? <button type="button" className="tf-link" onClick={() => sposta(i + 1)}>‹ esame prima · {cortoEv(prima)}</button> : <span />}
        {i > 0 && <button type="button" className="tf-link" onClick={() => sposta(i - 1)}>esame dopo · {corto(esami[i - 1]!.data)} ›</button>}
      </div>
    </section>
  );
}

function TuttiValori({ c, tutte }: { c: Comuni; tutte: Serie[] }) {
  const { aree, d } = c;
  const [cerca, setCerca] = useState('');
  const [area, setArea] = useState('tutte');
  const q = cerca.toLowerCase().trim();
  const trovate = tutte.filter((x) => !q || [x.a.nome, x.a.comune, x.a.disciplina, x.um, ...x.a.alias].join(' ').toLowerCase().includes(q));
  const conta = new Map<string, number>();
  for (const x of trovate) if (x.a.aree[0]) conta.set(x.a.aree[0], (conta.get(x.a.aree[0]) ?? 0) + 1);
  const usate = aree.tutte.filter((a) => conta.has(a.id));
  return (
    <>
      <input className="tf-cerca" type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="🔍 Cerca un valore: colesterolo, TSH…" aria-label="Cerca un valore" />
      {usate.length > 1 && <div className="vl-aree" role="tablist" aria-label="Aree">
        <button type="button" role="tab" aria-selected={area === 'tutte'} className={area === 'tutte' ? 'on' : ''} onClick={() => setArea('tutte')}>Tutte</button>
        {usate.map((a) => <button key={a.id} type="button" role="tab" aria-selected={area === a.id} className={area === a.id ? 'on' : ''} onClick={() => setArea(a.id)}>{a.nome}</button>)}
      </div>}
      {q && !trovate.length && <p className="empty">Nessun valore per «{cerca}».</p>}
      {usate.filter((a) => area === 'tutte' || area === a.id).map((a) => {
        const suoi = trovate.filter((x) => x.a.aree[0] === a.id);
        const visti = new Set<string>(); const ordinate: Serie[] = [];
        for (const p of d.pannelli.filter((p) => p.area === a.id)) for (const x of suoi) if (!visti.has(x.chiave) && p.righe.some((r) => r.analita_id === x.a.id)) { visti.add(x.chiave); ordinate.push(x); }
        ordinate.push(...suoi.filter((x) => !visti.has(x.chiave)));
        return (
          <section key={a.id}>
            <div className="tf-sez"><span className="tf-lab">{aree.icona(a.id)} {a.nome} · {suoi.length}</span></div>
            <div className="vl-gruppo">{ordinate.map((x) => <RigaLinea key={x.chiave} s={x} apri={() => c.vai('valore', x.chiave)} />)}</div>
          </section>
        );
      })}
    </>
  );
}

function RigaLinea({ s, apri }: { s: Serie; apri: () => void }) {
  const u = s.misure.at(-1)!; const p = s.misure.at(-2);
  const sotto = p ? `${cortoEv(u)} · ${differenza(p.valore, u.valore)} dal ${corto(p.data).slice(0, 5)}` : `${cortoEv(u)} · una misura`;
  return (
    <button type="button" className="vl-riga" onClick={apri}>
      <span className="vl-t"><b>{s.a.seguito && <span className="vl-stella" aria-label="da seguire">★</span>}{nomeDi(s)}</b><small>{sotto}</small></span>
      <Linea s={s} w={84} h={34} />
      <span className="vl-ora"><b>{mostra(u)}</b><small>{s.um}</small></span>
    </button>
  );
}

function DaSeguire({ c, tutte }: { c: Comuni; tutte: Serie[] }) {
  const seguite = tutte.filter((s) => s.a.seguito);
  if (!seguite.length) return <p className="empty">Nessun valore da seguire. Apri un valore e tocca «★ Seguo questo valore»: di solito quelli di cui parla il medico. L’app non sceglie per te.</p>;
  return (
    <div className="vl-gruppo">
      {seguite.map((s) => {
        const u = s.misure.at(-1)!; const p = s.misure.at(-2);
        return (
          <button type="button" key={s.chiave} className="vl-grande" onClick={() => c.vai('valore', s.chiave)}>
            <span className="vl-grande-testa"><b>{nomeDi(s)}</b><span className="vl-ora"><b>{mostra(u)}</b><small>{s.um}</small></span></span>
            <Linea s={s} w={320} h={70} piena />
            <span className="vl-grande-date"><span>{corto(s.misure[0]!.data)}</span>{p && <span>{differenza(p.valore, u.valore)} dal {corto(p.data).slice(0, 5)}</span>}<span>{cortoEv(u)}</span></span>
          </button>
        );
      })}
    </div>
  );
}

/** La linea di un valore: la scala è quella dei valori (non della fascia), la fascia scritta sul referto si vede se ci cade. */
function Linea({ s, w, h, piena }: { s: Serie; w: number; h: number; piena?: boolean }) {
  const ms = s.misure.filter((m) => m.valore !== null);
  if (!ms.length || s.a.tipo === 'testo') return <span className="vl-linea-vuota" />;
  const vs = ms.map((m) => m.valore!);
  let lo = Math.min(...vs), hi = Math.max(...vs);
  const pad = Math.max((hi - lo) * 0.6, Math.abs(hi) * 0.04, 0.05); lo -= pad; hi += pad;
  const t = ms.map((m) => new Date(m.data).getTime()); const t0 = t[0]!, t1 = t.at(-1)!;
  const X = (i: number) => (t1 === t0 ? w / 2 : 4 + ((t[i]! - t0) / (t1 - t0)) * (w - 8));
  const Y = (v: number) => h - 4 - ((v - lo) / (hi - lo)) * (h - 8);
  const cl = (y: number) => Math.max(0, Math.min(h, y));
  const rif = [...ms].reverse().find((m) => m.min !== null || m.max !== null);
  return (
    <svg className={`vl-linea${piena ? ' piena' : ''}`} width={piena ? '100%' : w} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      {rif && rif.min !== null && rif.max !== null && <rect x="0" y={cl(Y(rif.max))} width={w} height={Math.max(0, cl(Y(rif.min)) - cl(Y(rif.max)))} className="vl-fascia" />}
      {rif && (rif.min === null) !== (rif.max === null) && (() => { const y = Y((rif.max ?? rif.min)!); return y >= 0 && y <= h ? <line x1="0" x2={w} y1={y} y2={y} className="vl-limite" /> : null; })()}
      <polyline points={ms.map((m, i) => `${X(i).toFixed(1)},${Y(m.valore!).toFixed(1)}`).join(' ')} className="vl-traccia" vectorEffect="non-scaling-stroke" />
      {ms.map((m, i) => <circle key={m.id} cx={X(i)} cy={Y(m.valore!)} r={i === ms.length - 1 ? 3.4 : 2.6} className={i === ms.length - 1 ? 'vl-punto ult' : 'vl-punto'} vectorEffect="non-scaling-stroke" />)}
    </svg>
  );
}

/* ------------------------------------------------------------ telefono
   Elenco dei parametri per area, ognuno con l'ultimo valore e un mini-grafico; toccandolo si apre
   la sua pagina (grafico largo quanto lo schermo, tutte le misure). Niente schede che si aprono
   dentro l'elenco: sul telefono il grafico ci usciva fuori. */
const PRIMI_PER_AREA = 5;

function ValoriTelefono(c: Comuni) {
  const { d, aree, nuovo, fuoco, puoScrivere } = c;
  const [cerca, setCerca] = useState('');
  const [area, setArea] = useState('tutte');
  const [evento, setEvento] = useState<string | null>(null);
  const [aperte, setAperte] = useState<Set<string>>(new Set());
  const { coda, ignora } = useDaSistemare(c);
  const [sistemare, setSistemare] = useState(false);
  useEffect(() => {
    if (fuoco?.startsWith('evento:')) { setEvento(fuoco.slice(7)); setArea('tutte'); }
    else if (fuoco) { setArea(fuoco); setEvento(null); }
  }, [fuoco]);
  /* la pagina di un valore si apre nel pannello dei dettagli */
  const apri = (k: string) => c.vai('valore', k);

  const tutte = serie(d.analiti, evento ? d.misure.filter((m) => m.evento_id === evento) : d.misure);

  const q = cerca.toLowerCase().trim();
  const trovate = tutte.filter((x) => !q || [x.a.nome, x.a.comune, x.a.disciplina, x.um, ...x.a.alias].join(' ').toLowerCase().includes(q));
  const conta = new Map<string, number>();
  for (const x of trovate) if (x.a.aree[0]) conta.set(x.a.aree[0], (conta.get(x.a.aree[0]) ?? 0) + 1);
  const eventoSel = evento ? d.eventi.find((e) => e.id === evento) : null;
  const tuttoAperto = area !== 'tutte' || Boolean(q) || Boolean(evento);

  return (
    <div className="tf">
      {puoScrivere && <AvvisoSistemare n={coda.length} apri={() => setSistemare(true)} />}
      {sistemare && <FoglioSistemare c={c} coda={coda} ignora={ignora} chiudi={() => setSistemare(false)} />}
      {!tutte.length && !evento ? <>
        <p className="empty">Ancora niente. Inizia inserendo un referto.</p>
        {puoScrivere && <button type="button" className="mini" onClick={() => nuovo('esame')}>＋ referto</button>}
      </> : <>
        {eventoSel && <div className="tf-flt" style={{ background: 'var(--panel)' }}><span style={{ flex: 1, fontSize: 14 }}>Solo i valori di <b>{eventoSel.tit}</b> {delEv(eventoSel)}</span>
          <button type="button" className="tf-link" onClick={() => setEvento(null)}>tutti</button></div>}
        <input className="tf-cerca" type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="🔍 Cerca un valore: colesterolo, MMSE…" aria-label="Cerca un valore" />
        <div className="tf-flt">
          <FiltroArea aree={aree} conta={conta} valore={area} scegli={setArea} />
          <span className="tf-vista">{d.misure.length} misure{puoScrivere && <> · <button type="button" className="tf-link" onClick={() => nuovo('esame')}>＋ referto</button></>}</span>
        </div>
        {q && !trovate.length && <p className="empty">Nessun valore per «{cerca}».</p>}
        {aree.tutte.filter((a) => (area === 'tutte' || area === a.id) && conta.has(a.id)).map((a) => {
          /* l'ordine dei pannelli dell'area, poi il resto */
          const suoi = trovate.filter((x) => x.a.aree[0] === a.id);
          const visti = new Set<string>();
          const ordinate: Serie[] = [];
          for (const p of d.pannelli.filter((p) => p.area === a.id)) {
            for (const x of suoi) if (!visti.has(x.chiave) && p.righe.some((r) => r.analita_id === x.a.id)) { visti.add(x.chiave); ordinate.push(x); }
          }
          ordinate.push(...suoi.filter((x) => !visti.has(x.chiave)));
          const tutteVisibili = tuttoAperto || aperte.has(a.id);
          const mostrate = tutteVisibili ? ordinate : ordinate.slice(0, PRIMI_PER_AREA);
          return (
            <section key={a.id}>
              <div className="tf-sez"><span className="tf-lab">{aree.icona(a.id)} {a.nome} · {suoi.length}</span></div>
              {mostrate.map((x) => <RigaValore key={x.chiave} s={x} apri={() => apri(x.chiave)} />)}
              {mostrate.length < ordinate.length && (
                <button type="button" className="tf-riga tf-fatti" onClick={() => setAperte(new Set([...aperte, a.id]))}>
                  <span className="tf-t"><b>altri {ordinate.length - mostrate.length} parametri</b></span><span className="tf-vai" aria-hidden="true">›</span>
                </button>
              )}
            </section>
          );
        })}
      </>}
    </div>
  );
}

function RigaValore({ s, apri }: { s: Serie; apri: () => void }) {
  const u = s.misure.at(-1)!;
  const sotto = [s.a.comune ? s.a.nome : '', s.spec].filter(Boolean).join(' · ');
  return (
    <button type="button" className="tf-riga tf-valore" onClick={apri}>
      <span className="tf-t"><b>{s.a.comune || s.a.nome}</b>
        <small>{[sotto, `ultimo ${cortoEv(u)}`, s.misure.length === 1 ? '1 misura' : `${s.misure.length} misure`].filter(Boolean).join(' · ')}</small></span>
      <span className="tf-num"><span><b>{mostra(u)}</b>{s.um && <small> {s.um}</small>}</span>{s.misure.length > 1 && <Mini s={s} />}</span>
    </button>
  );
}

export function ValorePagina({ s, c, chiudi, nelPannello }: { s: Serie; c: Comuni; chiudi: () => void; nelPannello?: boolean }) {
  const { aree, puoScrivere } = c;
  const unioni = useFusioni(c).filter((f) => f.verso_id === s.a.id);
  const u = s.misure.at(-1)!;
  /* l'intervallo dell'ultimo referto che lo riporta (prova del 13/12: «nessun intervallo» se mancava solo nell'ultimo) */
  const conRif = [...s.misure].reverse().find((m) => intervallo(m));
  const rif = conRif ? intervallo(conRif) : '';
  const area = s.a.aree[0];
  const pannello = c.d.pannelli.find((p) => p.righe.some((r) => r.analita_id === s.a.id));
  /* le misure di un referto già portato a un medico: una visita nasce da quel referto */
  const portati = new Set(s.misure.filter((m) => m.evento_id && c.d.eventi.some((e) => e.origine_id === m.evento_id && e.tipo === 'visita')).map((m) => m.id));
  /* un punto del grafico scelto: la sua riga si evidenzia e, se non si vede, scorre fin sotto al
     grafico (che resta fermo in alto); niente salti se è già in vista */
  const [sel, setSel] = useState<string | null>(null);
  const scegli = (id: string) => {
    setSel(id);
    const riga = document.querySelector<HTMLElement>(`[data-misura="${id}"]`);
    if (!riga) return;
    const box = riga.closest<HTMLElement>('.pn-corpo');
    const graf = document.querySelector<HTMLElement>('.tf-grafico.fisso');
    const r = riga.getBoundingClientRect();
    const alto = (box ? box.getBoundingClientRect().top : 0) + (graf?.offsetHeight ?? 0) + 8;
    const basso = box ? box.getBoundingClientRect().bottom : window.innerHeight;
    if (r.top >= alto && r.bottom <= basso - 8) return;
    const delta = r.top - alto - 8;
    const lento = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (box) box.scrollBy({ top: delta, behavior: lento ? 'smooth' : 'auto' }); else window.scrollBy({ top: delta, behavior: lento ? 'smooth' : 'auto' });
  };
  return (
    <div className="tf tf-pagina">
      <div className="tf-pagina-testa">
        {!nelPannello && <button type="button" className="tf-link" onClick={chiudi}>‹ Valori</button>}
        {puoScrivere && <button type="button" className="tf-link tf-grigio" onClick={() => c.modifica('analiti', s.a.id)}>modifica parametro</button>}
      </div>
      {!nelPannello && <span className="tf-lab">{[area ? `${aree.icona(area)} ${aree.nome(area)}` : '', pannello ? pannello.umano || pannello.nome : '', s.spec].filter(Boolean).join(' · ')}</span>}
      {nelPannello && (pannello || s.spec) && <span className="tf-lab">{[pannello ? pannello.umano || pannello.nome : '', s.spec].filter(Boolean).join(' · ')}</span>}
      {!nelPannello && <h2 className="tf-titolo">{s.a.comune || s.a.nome}</h2>}
      {s.a.comune && <p className="tf-foglio-sotto" style={{ padding: 0 }}>{s.a.nome}</p>}
      {s.a.spiega && <div className="tf-spiega-c"><TestoLungo testo={s.a.spiega} righe={3} /></div>}
      <div className="tf-ultimo"><b>{mostra(u)}</b><span>{s.um}</span><small>ultimo, {cortoEv(u)}</small></div>
      <div className="tf-grafico fisso"><GraficoTempo s={s} c={c} sel={sel} scegli={scegli} portati={portati} rifDa={conRif} /></div>
      {puoScrivere && <button type="button" className={`vl-segui${s.a.seguito ? ' on' : ''}`} aria-pressed={s.a.seguito}
        onClick={() => void c.esegui(chiama(z.unknown(), `/api/analiti/${s.a.id}`, { method: 'PATCH', body: JSON.stringify({ seguito: !s.a.seguito }) }))}>
        {s.a.seguito ? '★ Lo segui: è in «Da seguire»' : '☆ Seguo questo valore'}</button>}
      {portati.size > 0 && <p className="tf-nota"><i className="gp-leg-portato" aria-hidden="true" /> cerchio blu: il referto è stato portato a una visita</p>}
      <p className="tf-nota">{rif ? <>Fascia grigia: {rif} {s.um}, dal referto {delEv(conRif!)}</> : 'Nessun intervallo sui referti'} <Info titolo="La fascia grigia">{rif ? <>La fascia grigia è l’intervallo stampato dal laboratorio sull’ultimo referto ({rif} {s.um}). Laboratori diversi possono usare intervalli diversi.</> : 'Il laboratorio non ha indicato un intervallo.'} Quadro non giudica i valori: per capire cosa significano, chiedi al medico.</Info></p>
      {s.misure.some((m) => m.orig) && <p className="nota-conv">Tutte in {s.um}. I punti vuoti erano in {[...new Set(s.misure.filter((m) => m.orig).map((m) => m.orig!.um))].join(', ')} e sono stati convertiti: stessa grandezza, solo una moltiplicazione.</p>}
      {puoScrivere && unioni.map((f) => <SeparaDiNuovo key={f.id} c={c} f={f} />)}
      <div className="tf-sez" style={{ padding: '18px 0 6px' }}><span className="tf-lab">Tutte le misure · {s.misure.length}</span></div>
      {s.misure.slice().reverse().map((m) => {
        const e = m.evento_id ? c.d.eventi.find((x) => x.id === m.evento_id) : null;
        const dettagli = [intervallo(m) && `rif. ${intervallo(m)}`, m.lab || e?.tit || e?.dove].filter(Boolean).join(' · ');
        return (
          <button type="button" key={m.id} data-misura={m.id} className={`tf-riga tf-misura${sel === m.id ? ' scelta' : ''}`} disabled={!e} onClick={() => e && c.vai('storia', e.id)}>
            <span className="tf-t"><b>{cortoEv(m)}</b>{dettagli && <small>{dettagli}</small>}
              {m.orig && <em><span className="conv">convertito</span> da {numero(m.orig.valore)} {m.orig.um}</em>}</span>
            <span className="tf-num"><b>{mostra(m)}</b></span>
            {e && <span className="tf-vai" aria-hidden="true">›</span>}
          </button>
        );
      })}
      {(s.a.alias.length > 0 || s.a.loinc) && <p className="tf-nota" style={{ marginTop: 14 }}>
        {s.a.alias.length > 0 && <>Compare anche come: {s.a.alias.join(', ')}</>}{s.a.alias.length > 0 && s.a.loinc && ' · '}{s.a.loinc && <span className="lo">LOINC {s.a.loinc}</span>}</p>}
    </div>
  );
}

function ValoriLarga(c: Comuni) {
  const { d, aree, nuovo, modifica, fuoco, puoScrivere } = c;
  const [cerca, setCerca] = useState('');
  const [area, setArea] = useState('tutte');
  const [evento, setEvento] = useState<string | null>(null);
  const [aperte, setAperte] = useState<Set<string>>(new Set());
  const { coda, ignora } = useDaSistemare(c);
  const [sistemare, setSistemare] = useState(false);
  useEffect(() => {
    if (fuoco?.startsWith('evento:')) { setEvento(fuoco.slice(7)); setArea('tutte'); }
    else if (fuoco) { setArea(fuoco); setEvento(null); }
  }, [fuoco]);

  const tutte = serie(d.analiti, evento ? d.misure.filter((m) => m.evento_id === evento) : d.misure);
  const q = cerca.toLowerCase().trim();
  const trovate = tutte.filter((s) => !q || [s.a.nome, s.a.comune, s.a.disciplina, s.um, ...s.a.alias].join(' ').toLowerCase().includes(q));
  const conDati = new Set(trovate.map((s) => s.a.aree[0]));
  const eventoSel = evento ? d.eventi.find((e) => e.id === evento) : null;
  /* aree chiuse di partenza (pagina corta); aperte se scelte, cercate o filtrate per referto */
  const areaAperta = (id: string) => aperte.has(id) || area !== 'tutte' || Boolean(q) || Boolean(evento);

  const testa = (
    <>
      <p className="lead">{d.misure.length} misure archiviate
        {puoScrivere && <><button className="act" onClick={() => nuovo('esame')}>+ referto</button><button className="act" onClick={() => nuovo('valore')}>+ valore singolo</button></>}</p>
      <p className="tf-nota" style={{ margin: '-4px 0 10px' }}>Come stampati sui referti <Info titolo="I valori">Valori e intervalli sono quelli stampati sui referti di ogni laboratorio. Quadro li archivia e li mette in fila, non li giudica.</Info></p>
      {puoScrivere && <AvvisoSistemare n={coda.length} apri={() => setSistemare(true)} />}
      {sistemare && <FoglioSistemare c={c} coda={coda} ignora={ignora} chiudi={() => setSistemare(false)} />}
    </>
  );
  if (!tutte.length && !evento) return <>{testa}<p className="empty">Ancora niente. Inizia inserendo un referto.</p></>;

  return (
    <>
      {testa}
      {eventoSel && (
        <div className="box" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', marginBottom: 10 }}>
          <span style={{ flex: 1, fontSize: 13.5 }}>Solo i valori di <b>{eventoSel.tit}</b> {delEv(eventoSel)}</span>
          <button className="mini" onClick={() => setEvento(null)}>mostra tutti</button>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
        <input type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="🔍  Cerca un valore: colesterolo, MMSE, creatinina…" aria-label="Cerca un valore" style={{ flex: 1, minWidth: 180, fontSize: 13 }} />
      </div>
      <div className="filters">
        <button className="chip area" aria-pressed={area === 'tutte'} onClick={() => setArea('tutte')}>Tutte le aree</button>
        {aree.tutte.filter((a) => conDati.has(a.id)).map((a) => (
          <button key={a.id} className="chip area" aria-pressed={area === a.id} onClick={() => setArea(a.id)}>{aree.icona(a.id)} {a.nome}</button>
        ))}
      </div>
      {q && !trovate.length && <p className="empty">Nessun valore per «{cerca}».</p>}

      {aree.tutte.filter((a) => (area === 'tutte' || area === a.id) && conDati.has(a.id)).map((a) => {
        const suoi = trovate.filter((s) => s.a.aree[0] === a.id);
        const visti = new Set<string>();
        const gruppi: { titolo: string; id?: string; serie: Serie[] }[] = [];
        for (const p of d.pannelli.filter((p) => p.area === a.id)) {
          const righe = suoi.filter((s) => !visti.has(s.chiave) && p.righe.some((r) => r.analita_id === s.a.id));
          if (!righe.length) continue;
          righe.forEach((s) => visti.add(s.chiave));
          gruppi.push({ titolo: p.umano || p.nome, id: p.id, serie: righe });
        }
        const resto = suoi.filter((s) => !visti.has(s.chiave));
        if (resto.length) gruppi.push({ titolo: gruppi.length ? 'altri valori' : '', serie: resto });
        return (
          <div key={a.id}>
            <div style={{ marginTop: 12, padding: '12px 14px', background: 'var(--panel)', borderRadius: areaAperta(a.id) ? '10px 10px 0 0' : 10, border: '1px solid var(--line)', borderLeft: `4px solid ${a.colore}`, display: 'flex', alignItems: 'center', gap: 10 }}>
              <button onClick={() => { const n = new Set(aperte); if (n.has(a.id)) n.delete(a.id); else n.add(a.id); setAperte(n); }} aria-expanded={areaAperta(a.id)}
                style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0, textAlign: 'left' }}>
              <span style={{ fontSize: 17, flexShrink: 0 }}>{aree.icona(a.id)}</span>
              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <h3 style={{ fontSize: 15, fontWeight: 600, margin: 0, fontFamily: 'inherit', lineHeight: 1.3 }}>{a.nome}</h3>
                <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>{suoi.length} {suoi.length === 1 ? 'parametro' : 'parametri'} · ultimo {corto(suoi.map((x) => x.misure.at(-1)!.data).sort().at(-1))}</span>
              </span>
              <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--ink-3)', transform: areaAperta(a.id) ? 'rotate(180deg)' : undefined }}>▼</span>
              </button>
              {puoScrivere && <button className="act" style={{ marginLeft: 'auto', fontSize: 11 }} onClick={() => nuovo('esame')}>+ referto</button>}
            </div>
            {areaAperta(a.id) && <div style={{ border: '1px solid var(--line)', borderTop: 'none', borderRadius: '0 0 10px 10px', padding: '10px 14px 14px', marginBottom: 4 }}>
              {gruppi.map((g, i) => (
                <div key={i}>
                  {g.titolo && <p style={{ fontSize: 12, fontWeight: 600, color: g.id ? 'var(--ink-2)' : 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '.05em', margin: '14px 0 4px', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span>{g.titolo}</span>{g.id && puoScrivere && <button className="icon" style={{ fontSize: 11, opacity: 0.5 }} onClick={() => modifica('pannelli', g.id!)} title="modifica il gruppo">✏</button>}</p>}
                  <div className="plist-area">
                    {g.serie.map((s) => <Scheda key={s.chiave} s={s} aperta={false} apri={() => c.vai('valore', s.chiave)} c={c} />)}
                  </div>
                </div>
              ))}
            </div>}
          </div>
        );
      })}
    </>
  );
}

function Scheda({ s, aperta, apri, c }: { s: Serie; aperta: boolean; apri: () => void; c: Comuni }) {
  const u = s.misure.at(-1)!;
  const nome = s.a.comune || s.a.nome;
  const sotto = [s.a.comune ? s.a.nome : '', s.spec].filter(Boolean).join(' · ');
  const rif = intervallo(u);
  return (
    <>
      <button className={`plist-row${aperta ? ' exp' : ''}`} onClick={apri} aria-expanded={aperta}>
        <span className="pst na" />
        <span className="pnm">{nome}{sotto && <small>{sotto}</small>}</span>
        <span className="pval">{mostra(u)}{s.um && ` ${s.um}`}</span>
        <span className="ptrend">{cortoEv(u)}{s.misure.length > 1 ? ` · ${s.misure.length} misure` : ''}{rif && <><br />rif. lab {rif}</>}</span>
        <Mini s={s} />
      </button>
      {aperta && <div className="pdet"><Dettaglio s={s} c={c} /></div>}
    </>
  );
}

function valori(s: Serie): number[] {
  return s.misure.map((m) => (m.valore !== null ? m.valore : NaN));
}

function Mini({ s }: { s: Serie }) {
  const vs = valori(s).filter((v) => !Number.isNaN(v));
  if (!vs.length || s.a.tipo === 'testo') return <span />;
  const W = 76, H = 28;
  let lo = Math.min(...vs), hi = Math.max(...vs);
  const pad = ((hi - lo) || 1) * 0.15; lo -= pad; hi += pad;
  const Y = (v: number) => (((hi - v) / ((hi - lo) || 1)) * H).toFixed(1);
  const X = (i: number) => ((i * (W - 2)) / Math.max(1, vs.length - 1) + 1).toFixed(1);
  return (
    <svg className="plist-mini" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <polyline points={vs.map((v, i) => `${X(i)},${Y(v)}`).join(' ')} fill="none" stroke="var(--ink)" strokeWidth="1.4" vectorEffect="non-scaling-stroke" opacity=".65" />
      <circle cx={X(vs.length - 1)} cy={Y(vs.at(-1)!)} r="2.5" fill="var(--ink)" />
    </svg>
  );
}

function Dettaglio({ s, c }: { s: Serie; c: Comuni }) {
  const unioni = useFusioni(c).filter((f) => f.verso_id === s.a.id);
  const u = s.misure.at(-1)!;
  const rif = intervallo(u);
  return (
    <div className="det">
      {s.a.spiega && <><h4>Cosa vuol dire</h4><p className="spiega">{s.a.spiega}</p></>}
      <div className="g">
        <div>
          <h4>Come è andata nel tempo</h4>
          <Grafico s={s} />
          <p style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 8 }}>
            {rif ? <>La fascia grigia è l'intervallo stampato dal laboratorio sull'ultimo referto: {rif} {s.um}. </> : 'Il laboratorio non ha indicato un intervallo. '}
            {c.puoScrivere && <button className="icon" onClick={() => c.modifica('analiti', s.a.id)}>modifica parametro</button>}
          </p>
          {c.puoScrivere && unioni.map((f) => <SeparaDiNuovo key={f.id} c={c} f={f} />)}
          {s.misure.some((m) => m.orig) && <p className="nota-conv">Tutte in {s.um}. I punti vuoti erano in {[...new Set(s.misure.filter((m) => m.orig).map((m) => m.orig!.um))].join(', ')} e sono stati convertiti: stessa grandezza, solo una moltiplicazione.</p>}
          {(s.a.alias.length > 0 || s.a.loinc) && <p style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 4 }}>
            {s.a.alias.length > 0 && <>Compare anche come: {s.a.alias.join(', ')}</>}{s.a.alias.length > 0 && s.a.loinc && ' · '}{s.a.loinc && <span className="lo">LOINC {s.a.loinc}</span>}</p>}
        </div>
        <div>
          <h4>Tutte le misure</h4>
          <table className="hist"><tbody>
            {s.misure.slice().reverse().map((m) => {
              const e = m.evento_id ? c.d.eventi.find((x) => x.id === m.evento_id) : null;
              return (
                <tr key={m.id}>
                  <td>{cortoEv(m)}</td>
                  <td><b>{mostra(m)}</b>{intervallo(m) && <small style={{ color: 'var(--ink-3)', marginLeft: 6 }}>rif. {intervallo(m)}</small>}
                    {m.orig && <small className="orig" title={intervallo(m.orig) ? `rif. sul referto ${intervallo(m.orig)} ${m.orig.um}` : undefined}><span className="conv">convertito</span> da {numero(m.orig.valore)} {m.orig.um}</small>}</td>
                  <td className="src">{m.lab || e?.dove || ''}</td>
                  <td style={{ textAlign: 'right' }}>{e && <button className="icon" onClick={() => c.vai('storia', e.id)}>referto</button>}</td>
                </tr>
              );
            })}
          </tbody></table>
        </div>
      </div>
    </div>
  );
}

/* Il grafico della pagina di un valore: disegnato alla larghezza vera (niente stiramento), con le
   date in proporzione al tempo e i punti toccabili. Nessun colore che giudichi (regola 5). */
function GraficoPunti({ s, sel, scegli, portati, rifDa }: { s: Serie; sel: string | null; scegli: (id: string) => void; portati?: Set<string>; rifDa?: Pick<Misura, 'min' | 'max'> | undefined }) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(0);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const o = new ResizeObserver(() => setW(el.clientWidth));
    o.observe(el); setW(el.clientWidth);
    return () => o.disconnect();
  }, []);
  if (s.a.tipo === 'testo' || s.misure.every((m) => m.valore === null)) return <p style={{ fontSize: 13, color: 'var(--ink-3)', marginTop: 10 }}>Parametro scritto, senza grafico.</p>;
  const H = 160, pl = 44, pr = 16, pt = 26, pb = 24;
  const ms = s.misure.filter((m) => m.valore !== null);
  const u = rifDa ?? ms.at(-1)!;
  const mn = u.min, mx = u.max;
  const tutti = [...ms.map((m) => m.valore!), ...[mn, mx].filter((x): x is number => x !== null)];
  let lo = Math.min(...tutti), hi = Math.max(...tutti);
  const pad = ((hi - lo) || 1) * 0.15; lo -= pad; hi += pad;
  const t = ms.map((m) => new Date(m.data).getTime());
  const t0 = t[0]!, t1 = t.at(-1)!;
  const X = (i: number) => (t1 === t0 ? W / 2 : pl + ((t[i]! - t0) / (t1 - t0)) * (W - pl - pr));
  const Y = (v: number) => pt + ((hi - v) / ((hi - lo) || 1)) * (H - pt - pb);
  const banda = mn !== null || mx !== null ? { y1: Y(mx ?? hi), y2: Y(mn ?? lo) } : null;
  /* le date: mai una sopra l'altra (l'ultima c'è sempre; quella prima, se troppo vicina, si toglie) */
  const conData: number[] = [];
  ms.forEach((_, i) => { if (!conData.length || X(i) - X(conData.at(-1)!) >= 46) conData.push(i); });
  if (ms.length > 1 && conData.at(-1) !== ms.length - 1) { if (X(ms.length - 1) - X(conData.at(-1)!) < 46) conData.pop(); conData.push(ms.length - 1); }
  /* l'asse dei valori: il più basso e il più alto misurati, e quello a metà */
  const vmin = Math.min(...ms.map((m) => m.valore!)), vmax = Math.max(...ms.map((m) => m.valore!));
  const tacche = vmin === vmax ? [vmin] : [vmin, (vmin + vmax) / 2, vmax];
  const iSel = ms.findIndex((m) => m.id === sel);
  return (
    <div ref={box} className="gp">
      {W > 0 && <svg width={W} height={H} role="img" aria-label={`Andamento: ${ms.map((m) => `${cortoEv(m)} ${numero(m.valore)}`).join(', ')}`}>
        {banda && <rect x={0} y={Math.max(0, banda.y1)} width={W} height={Math.max(1, banda.y2 - banda.y1)} fill="var(--ink-3)" opacity=".12" />}
        {tacche.map((v, k) => <g key={k}><line x1={pl - 4} x2={W - pr} y1={Y(v)} y2={Y(v)} stroke="var(--line)" strokeDasharray="3 4" />
          <text x={pl - 8} y={Y(v) + 4} fontSize="11" fill="var(--ink-3)" textAnchor="end">{numero(Math.round(v * 10) / 10)}</text></g>)}
        <polyline points={ms.map((m, i) => `${X(i).toFixed(1)},${Y(m.valore!).toFixed(1)}`).join(' ')} fill="none" stroke="var(--ink)" strokeWidth="1.6" opacity=".7" />
        {conData.map((i) => { const m = ms[i]!; return (
          <text key={'d' + m.id} x={X(i)} y={H - 6} fontSize="11" fill="var(--ink-3)" textAnchor={i === 0 && ms.length > 1 ? 'start' : i === ms.length - 1 && ms.length > 1 ? 'end' : 'middle'}>{corto(m.data).slice(0, 5)}</text>); })}
        {ms.map((m, i) => {
          const scelto = i === iSel;
          return (
            <g key={m.id} className="gp-p" role="button" tabIndex={0} aria-label={`${cortoEv(m)}: ${mostra(m)} ${s.um}`} aria-pressed={scelto}
              onClick={() => scegli(m.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); scegli(m.id); } }}>
              <circle cx={X(i)} cy={Y(m.valore!)} r={16} fill="transparent" />
              {portati?.has(m.id) && <circle cx={X(i)} cy={Y(m.valore!)} r={7.5} fill="none" stroke="var(--visita)" strokeWidth="1.8" />}
              {scelto && <circle cx={X(i)} cy={Y(m.valore!)} r={10} fill="none" stroke="var(--visita)" strokeWidth="2.5" />}
              <circle cx={X(i)} cy={Y(m.valore!)} r={scelto || i === ms.length - 1 ? 5 : 4} fill={m.orig ? 'var(--paper)' : 'var(--ink)'} stroke="var(--ink)" strokeWidth={m.orig ? 1.6 : 0} />
            </g>
          );
        })}
        {iSel >= 0 && (() => {
          const m = ms[iSel]!, x = Math.min(Math.max(X(iSel), 40), W - 40), y = Math.max(14, Y(m.valore!) - 14);
          return <text x={x} y={y} textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--visita)">{mostra(m)}</text>;
        })()}
      </svg>}
    </div>
  );
}

function Grafico({ s }: { s: Serie }) {
  if (s.a.tipo === 'testo' || s.misure.every((m) => m.valore === null)) return <p style={{ fontSize: 13, color: 'var(--ink-3)', marginTop: 10 }}>Parametro scritto, senza grafico.</p>;
  const W = 300, H = 112, pl = 8, pr = 8, pt = 8, pb = 6;
  const ms = s.misure.filter((m) => m.valore !== null);
  const vs = ms.map((m) => m.valore!);
  const u = ms.at(-1)!;
  const mn = u.min, mx = u.max;
  const tutti = [...vs, ...[mn, mx].filter((x): x is number => x !== null)];
  let lo = Math.min(...tutti), hi = Math.max(...tutti);
  const pad = ((hi - lo) || 1) * 0.18; lo -= pad; hi += pad;
  const Y = (v: number) => pt + ((hi - v) / ((hi - lo) || 1)) * (H - pt - pb);
  const X = (i: number) => (ms.length === 1 ? W / 2 : pl + (i * (W - pl - pr)) / Math.max(1, ms.length - 1));
  const banda = mn !== null || mx !== null ? { y1: Math.max(0, Y(mx ?? hi) - 7), y2: Math.min(H, Y(mn ?? lo) + 7) } : null;
  const mostraEtichetta = (i: number) => ms.length <= 8 || i === 0 || i === ms.length - 1 || i % Math.ceil(ms.length / 6) === 0;
  return (
    <>
      <svg className="banda" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Andamento: ${ms.map((m) => `${cortoEv(m)} ${numero(m.valore)}`).join(', ')}`}>
        {banda && <rect x="0" y={banda.y1.toFixed(1)} width={W} height={Math.max(1, banda.y2 - banda.y1).toFixed(1)} fill="var(--ink-3)" opacity=".12" />}
        <polyline points={vs.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')} fill="none" stroke="var(--ink)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" opacity=".75" />
        {vs.map((v, i) => ms[i]!.orig
          ? <circle key={i} cx={X(i).toFixed(1)} cy={Y(v).toFixed(1)} r={i === vs.length - 1 ? 4 : 3} fill="var(--panel)" stroke="var(--ink)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
          : <circle key={i} cx={X(i).toFixed(1)} cy={Y(v).toFixed(1)} r={i === vs.length - 1 ? 4 : 3} fill="var(--ink)" />)}
      </svg>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 3, fontSize: 11, color: 'var(--ink-3)' }}>
        {ms.map((m, i) => <span key={m.id} style={{ flex: 1, textAlign: i === 0 ? 'left' : i === ms.length - 1 ? 'right' : 'center', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{mostraEtichetta(i) ? corto(m.data).slice(0, 5) : ''}</span>)}
      </div>
    </>
  );
}

/* Il grafico grande di un valore (mockup Val4): il tempo in mesi fino a oggi, ogni misura scritta sul suo punto, la fascia
   scritta sul referto; sotto, sulla stessa scala, le medicine e le visite di quel periodo. Nessun commento: si vede da sé. */
const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
function GraficoTempo({ s, c, sel, scegli, portati, rifDa }: { s: Serie; c: Comuni; sel: string | null; scegli: (id: string) => void; portati?: Set<string>; rifDa?: Pick<Misura, 'min' | 'max'> }) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(0);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const o = new ResizeObserver(() => setW(el.clientWidth)); o.observe(el); setW(el.clientWidth);
    return () => o.disconnect();
  }, []);
  if (s.a.tipo === 'testo' || s.misure.every((m) => m.valore === null)) return <p style={{ fontSize: 13, color: 'var(--ink-3)', marginTop: 10 }}>Parametro scritto, senza grafico.</p>;
  const ms = s.misure.filter((m) => m.valore !== null);
  const giorno = 86_400_000;
  const oggi = Date.now();
  const tm = ms.map((m) => new Date(m.data + 'T12:00:00').getTime());
  const t0 = Math.min(tm[0]! - 20 * giorno, oggi - 90 * giorno), t1 = oggi + 10 * giorno;
  const H = 190, pl = 8, pr = 34, pt = 24, pb = 22;
  const vs = ms.map((m) => m.valore!);
  let lo = Math.min(...vs), hi = Math.max(...vs);
  const lim = rifDa ? [rifDa.min, rifDa.max].filter((x): x is number => x !== null) : [];
  /* la riga della fascia entra nella scala solo se è vicina ai valori: altrimenti schiaccerebbe la linea */
  for (const x of lim) if (Math.abs(x - (lo + hi) / 2) <= Math.max((hi - lo) * 1.5, Math.abs(hi) * 0.4)) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
  const pad = Math.max((hi - lo) * 0.25, Math.abs(hi) * 0.05, 0.1); lo -= pad; hi += pad;
  const X = (t: number) => pl + ((t - t0) / (t1 - t0)) * (W - pl - pr);
  const Y = (v: number) => pt + ((hi - v) / (hi - lo)) * (H - pt - pb);
  const tacche = [lo + (hi - lo) * 0.15, (lo + hi) / 2, hi - (hi - lo) * 0.15].map((v) => Math.round(v * (Math.abs(v) < 10 ? 10 : 1)) / (Math.abs(v) < 10 ? 10 : 1));
  /* oltre un anno, o a cavallo di due, un mese senza l'anno non dice quale */
  const conAnno = new Date(t0).getFullYear() !== new Date(t1).getFullYear();
  const mesi: { x: number; t: string }[] = [];
  for (let d = new Date(t0); d.getTime() <= t1; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    const inizio = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    if (inizio >= t0) mesi.push({ x: X(inizio), t: MESI[d.getMonth()]! + (conAnno ? ` ${String(d.getFullYear()).slice(2)}` : '') });
  }
  const passo = Math.max(1, Math.ceil(mesi.length / Math.max(1, Math.floor((W - 40) / (conAnno ? 54 : 44)))));
  const iSel = ms.findIndex((m) => m.id === sel);
  /* sotto: le medicine e le visite dello stesso periodo */
  const cure = c.d.farmaci.map((f) => {
    const da = new Date((f.dal || '1970-01-01') + 'T12:00:00').getTime();
    const fine = f.sospeso?.data || f.fine;
    const a = fine ? new Date(fine + 'T12:00:00').getTime() : t1;
    return { f, da, a };
  }).filter((x) => x.a >= t0 && x.da <= t1 && (x.f.dal || x.f.fine));
  const visite = c.d.eventi.filter((e) => e.tipo === 'visita').map((e) => ({ e, t: new Date(e.data + 'T12:00:00').getTime() })).filter((x) => x.t >= t0 && x.t <= t1);
  return (
    <div ref={box} className="gt">
      {W > 0 && <svg width={W} height={H} role="img" aria-label={`Andamento: ${ms.map((m) => `${cortoEv(m)} ${numero(m.valore)}`).join(', ')}`}>
        {tacche.map((v, k) => <g key={k}><line x1={pl} x2={W - pr + 4} y1={Y(v)} y2={Y(v)} className="gt-griglia" />
          <text x={W - 2} y={Y(v) + 3.5} className="gt-asse" textAnchor="end">{numero(v)}</text></g>)}
        {rifDa && rifDa.min !== null && rifDa.max !== null && <rect x={pl} width={W - pl - pr} y={Math.max(0, Y(rifDa.max))} height={Math.max(0, Math.min(H - pb, Y(rifDa.min)) - Math.max(0, Y(rifDa.max)))} className="gt-fascia" />}
        {lim.map((x) => Y(x) > 2 && Y(x) < H - pb ? <g key={x}><line x1={pl} x2={W - pr} y1={Y(x)} y2={Y(x)} className="gt-limite" />
          <text x={pl + 2} y={Y(x) - 4} className="gt-asse">{numero(x)} · scritto sul referto</text></g> : null)}
        <line x1={X(oggi)} x2={X(oggi)} y1={pt - 14} y2={H - pb} className="gt-oggi" />
        <polyline points={ms.map((m, i) => `${X(tm[i]!).toFixed(1)},${Y(m.valore!).toFixed(1)}`).join(' ')} className="gt-traccia" />
        {ms.map((m, i) => {
          const x = X(tm[i]!), y = Y(m.valore!), scelto = i === iSel, ult = i === ms.length - 1;
          return (
            <g key={m.id} className="gp-p" role="button" tabIndex={0} aria-label={`${cortoEv(m)}: ${mostra(m)} ${s.um}`} aria-pressed={scelto}
              onClick={() => scegli(m.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); scegli(m.id); } }}>
              <circle cx={x} cy={y} r={16} fill="transparent" />
              {portati?.has(m.id) && <circle cx={x} cy={y} r={8} fill="none" stroke="var(--visita)" strokeWidth="1.8" />}
              {scelto && <circle cx={x} cy={y} r={10} fill="none" className="gt-scelto" />}
              <circle cx={x} cy={y} r={ult ? 5 : 4} className={ult ? 'gt-punto ult' : 'gt-punto'} />
              <text x={Math.min(Math.max(x, 14), W - pr - 6)} y={y - 10} textAnchor="middle" className="gt-num">{mostra(m)}</text>
            </g>
          );
        })}
        {mesi.filter((_, k) => k % passo === 0).map((m) => <text key={m.x} x={m.x} y={H - 5} className="gt-asse">{m.t}</text>)}
      </svg>}
      {W > 0 && (cure.length > 0 || visite.length > 0) && <div className="gt-sotto" data-sotto>
        <p className="tf-lab">Nello stesso periodo</p>
        {cure.map(({ f, da, a }) => {
          const x1 = Math.max(pl, X(da)), x2 = Math.min(W - pr, X(a));
          return (
            <button type="button" key={f.id} className="gt-corsia" onClick={() => c.vai('cure', f.id)}>
              <i style={{ left: x1, width: Math.max(6, x2 - x1) }} aria-hidden="true" />
              <span><b>{f.nome}</b> {da < t0 ? 'da prima' : `dal ${corto(f.dal)}`}{f.sospeso ? ` · sospesa ${ilEv(f.sospeso)}` : f.fine ? ` · fino al ${corto(f.fine)}` : ''}</span>
            </button>
          );
        })}
        {visite.length > 0 && <div className="gt-visite"><span className="gt-visite-t">visite</span>{visite.map(({ e, t }) =>
          <button type="button" key={e.id} style={{ left: X(t) }} onClick={() => c.vai('storia', e.id)} title={`${e.tit} · ${cortoEv(e)}`} aria-label={`Visita: ${e.tit}, ${cortoEv(e)}`}><span aria-hidden="true">🩺</span></button>)}</div>}
      </div>}
    </div>
  );
}
