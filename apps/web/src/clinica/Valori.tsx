/*
 * Valori: i parametri per area, poi per disciplina e pannello (vecchia app:
 * vistaValori, schedaValore, dettaglio, grafico).
 *
 * Regola 5 — differenze VOLUTE dalla vecchia app:
 * - niente «Quello che non torna», niente «nella norma / sta migliorando /
 *   direzione sbagliata», niente valori o punti in rosso;
 * - la fascia nel grafico e' l'intervallo STAMPATO dal laboratorio sull'ultima
 *   misura, in grigio, con l'etichetta che lo dice; nessun confronto calcolato.
 * Serie = stesso parametro, stessa specificazione, stessa GRANDEZZA. Le unita'
 * della stessa grandezza si convertono con l'aritmetica (packages/shared/src/
 * unita.ts) nell'unita' della serie, e accanto resta sempre il valore stampato;
 * grandezze diverse non si mescolano mai.
 */
import { useEffect, useState } from 'react';
import { VOCI, converti, grandezzaDi, stessaUnita, type Analita, type Misura } from '@quadro/shared';
import { corto, numero } from './comuni';
import type { Comuni } from './Quadro';
import { AvvisoSistemare, FoglioSistemare, SeparaDiNuovo, useDaSistemare, useFusioni } from './Sistemare';
import { FiltroArea, useTelefono } from './Telefono';

/** Una misura nell'unita' della serie; `orig` c'e' solo se e' stata convertita. */
type Punto = Misura & { orig: { valore: number | null; min: number | null; max: number | null; um: string } | null };
type Serie = { chiave: string; a: Analita; spec: string; um: string; misure: Punto[] };

function serie(analiti: Analita[], misure: Misura[]): Serie[] {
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
    /* unita' della serie: quella del catalogo, poi quella del parametro, poi l'ultima usata */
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
  const telefono = useTelefono();
  return telefono ? <ValoriTelefono {...c} /> : <ValoriLarga {...c} />;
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
  const [pagina, setPagina] = useState<string | null>(null);
  const { coda, ignora } = useDaSistemare(c);
  const [sistemare, setSistemare] = useState(false);
  useEffect(() => {
    if (fuoco?.startsWith('evento:')) { setEvento(fuoco.slice(7)); setArea('tutte'); }
    else if (fuoco) { setArea(fuoco); setEvento(null); }
  }, [fuoco]);
  /* la pagina di un valore e' un passo nella cronologia: «indietro» torna all'elenco */
  useEffect(() => {
    const indietro = (e: PopStateEvent) => { if (!(e.state as { valore?: string } | null)?.valore) setPagina(null); };
    window.addEventListener('popstate', indietro);
    return () => window.removeEventListener('popstate', indietro);
  }, []);
  const apri = (k: string) => { history.pushState({ ...(history.state ?? {}), valore: k }, '', location.hash); setPagina(k); window.scrollTo({ top: 0 }); };
  const chiudi = () => { if ((history.state as { valore?: string } | null)?.valore) history.back(); else setPagina(null); };

  const tutte = serie(d.analiti, evento ? d.misure.filter((m) => m.evento_id === evento) : d.misure);
  const aperta = pagina ? tutte.find((x) => x.chiave === pagina) : null;
  if (aperta) return <ValorePagina s={aperta} c={c} chiudi={chiudi} />;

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
        {eventoSel && <div className="tf-flt" style={{ background: 'var(--panel)' }}><span style={{ flex: 1, fontSize: 14 }}>Solo i valori di <b>{eventoSel.tit}</b> del {corto(eventoSel.data)}</span>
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
        <small>{[sotto, `ultimo ${corto(u.data)}`, s.misure.length === 1 ? '1 misura' : `${s.misure.length} misure`].filter(Boolean).join(' · ')}</small></span>
      <span className="tf-num"><span><b>{mostra(u)}</b>{s.um && <small> {s.um}</small>}</span>{s.misure.length > 1 && <Mini s={s} />}</span>
    </button>
  );
}

function ValorePagina({ s, c, chiudi }: { s: Serie; c: Comuni; chiudi: () => void }) {
  const { aree, puoScrivere } = c;
  const unioni = useFusioni(c).filter((f) => f.verso_id === s.a.id);
  const u = s.misure.at(-1)!;
  const rif = intervallo(u);
  const area = s.a.aree[0];
  const pannello = c.d.pannelli.find((p) => p.righe.some((r) => r.analita_id === s.a.id));
  return (
    <div className="tf tf-pagina">
      <div className="tf-pagina-testa">
        <button type="button" className="tf-link" onClick={chiudi}>‹ Valori</button>
        {puoScrivere && <button type="button" className="tf-link tf-grigio" onClick={() => c.modifica('analiti', s.a.id)}>modifica parametro</button>}
      </div>
      <span className="tf-lab">{[area ? `${aree.icona(area)} ${aree.nome(area)}` : '', pannello ? pannello.umano || pannello.nome : '', s.spec].filter(Boolean).join(' · ')}</span>
      <h2 className="tf-titolo">{s.a.comune || s.a.nome}</h2>
      {s.a.comune && <p className="tf-foglio-sotto" style={{ padding: 0 }}>{s.a.nome}</p>}
      {s.a.spiega && <p className="tf-spiega">{s.a.spiega}</p>}
      <div className="tf-ultimo"><b>{mostra(u)}</b><span>{s.um}</span><small>ultimo, {corto(u.data)}</small></div>
      <div className="tf-grafico"><Grafico s={s} /></div>
      <p className="tf-nota">{rif ? <>La fascia grigia e' l'intervallo stampato sull'ultimo referto: {rif} {s.um}. </> : 'Il laboratorio non ha indicato un intervallo. '}Quadro non giudica i valori.</p>
      {s.misure.some((m) => m.orig) && <p className="nota-conv">Tutte in {s.um}. I punti vuoti erano in {[...new Set(s.misure.filter((m) => m.orig).map((m) => m.orig!.um))].join(', ')} e sono stati convertiti: stessa grandezza, solo una moltiplicazione.</p>}
      {puoScrivere && unioni.map((f) => <SeparaDiNuovo key={f.id} c={c} f={f} />)}
      <div className="tf-sez" style={{ padding: '18px 0 6px' }}><span className="tf-lab">Tutte le misure · {s.misure.length}</span></div>
      {s.misure.slice().reverse().map((m) => {
        const e = m.evento_id ? c.d.eventi.find((x) => x.id === m.evento_id) : null;
        const dettagli = [intervallo(m) && `rif. ${intervallo(m)}`, m.lab || e?.tit || e?.dove].filter(Boolean).join(' · ');
        return (
          <button type="button" key={m.id} className="tf-riga tf-misura" disabled={!e} onClick={() => e && c.vai('storia', e.id)}>
            <span className="tf-t"><b>{corto(m.data)}</b>{dettagli && <small>{dettagli}</small>}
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
  const [aperta, setAperta] = useState<string | null>(null);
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
      <p style={{ fontSize: 12.5, color: 'var(--ink-3)', margin: '-4px 0 10px' }}>Valori e intervalli come stampati sui referti di ogni laboratorio. Quadro li archivia e li mette in fila, non li giudica.</p>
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
          <span style={{ flex: 1, fontSize: 13.5 }}>Solo i valori di <b>{eventoSel.tit}</b> del {corto(eventoSel.data)}</span>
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
                    {g.serie.map((s) => <Scheda key={s.chiave} s={s} aperta={aperta === s.chiave} apri={() => setAperta(aperta === s.chiave ? null : s.chiave)} c={c} />)}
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
        <span className="ptrend">{corto(u.data)}{s.misure.length > 1 ? ` · ${s.misure.length} misure` : ''}{rif && <><br />rif. lab {rif}</>}</span>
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
                  <td>{corto(m.data)}</td>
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
      <svg className="banda" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Andamento: ${ms.map((m) => `${corto(m.data)} ${numero(m.valore)}`).join(', ')}`}>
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
