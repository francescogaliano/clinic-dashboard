/*
 * Storia: cronologia di eventi e impegni (vecchia app: vistaStoria, carta,
 * cartaScadenza, _catenaEvento) con le terapie come barre sotto l'asse.
 */
import { useEffect, useState } from 'react';
import type { Evento, Impegno } from '@quadro/shared';
import { TIPI_EVENTO, corto, gg, giorno, type Aree } from './comuni';
import type { Comuni } from './Quadro';
import { azioni, type Dati } from './dati';
import { Percorsi } from './Percorsi';
import { Esami } from './Esami';
import { Documenti, LinkDoc } from './Documenti';

const TIPI_STORIA = ['visita', 'esame', 'imaging', 'terapia', 'nota'] as const;
type Voce = { data: string; tit: string; t: string; fut: boolean; ev?: Evento; sc?: Impegno; id: string };
const tipoStoria = (t: string) => ((TIPI_STORIA as readonly string[]).includes(t) ? t : 'nota');

export function Storia(c: Comuni) {
  const { d, aree, vai, modifica, fuoco } = c;
  type Vista = 'cronologia' | 'esami' | 'percorsi' | 'documenti';
  const vistaDa = (f?: string): Vista => (f?.startsWith('vista:') ? (f.slice(6) as Vista) : f?.startsWith('doc:') ? 'documenti' : 'cronologia');
  const [vista, setVista] = useState<Vista>(vistaDa(fuoco));
  useEffect(() => { if (fuoco) setVista(vistaDa(fuoco)); }, [fuoco]);
  const [tipi, setTipi] = useState<Record<string, boolean>>({ visita: true, esame: true, imaging: true, terapia: true, nota: true });
  const [area, setArea] = useState('tutte');
  const [zoom, setZoom] = useState<'anno' | 'tutto'>('anno');
  const [sel, setSel] = useState<string | null>(fuoco ?? null);
  // il grafico e' un di piu': si parte dall'elenco per mese, che si legge
  const [grafico, setGrafico] = useState(() => { try { return localStorage.getItem('quadro-grafico') === '1'; } catch { return false; } });
  useEffect(() => { if (fuoco && !fuoco.includes(':')) { setSel(fuoco); setZoom('tutto'); } }, [fuoco]);

  const usate = new Set([...d.eventi, ...d.agenda].flatMap((e) => e.aree));
  let lista: Voce[] = ([
    ...d.eventi.map((e): Voce => ({ data: e.data, tit: e.tit || TIPI_EVENTO[e.tipo]?.eti || 'Evento', t: e.tipo, fut: false, ev: e, id: e.id })),
    ...d.agenda.filter((s) => !s.fatto && s.data).map((s): Voce => ({ data: s.data!, tit: s.tit, t: tipoStoria(s.tipo), fut: true, sc: s, id: s.id })),
  ] as Voce[]).filter((x) => tipi[x.t] && (area === 'tutte' || (x.ev ?? x.sc)!.aree.includes(area)) && !Number.isNaN(gg(x.data)));
  if (zoom === 'anno') lista = lista.filter((x) => gg(x.data) >= -365 || x.id === sel);
  lista.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));

  const scambio = (
    <div className="viste-storia" role="tablist" aria-label="Viste della storia">
      {([['cronologia', '📈 Cronologia'], ['esami', '🩻 Visite ed esami'], ['percorsi', '🔗 Percorsi'], ['documenti', '📄 Documenti']] as const).map(([v, eti]) => (
        <button key={v} role="tab" aria-selected={vista === v} onClick={() => setVista(v)}>{eti}</button>
      ))}
    </div>
  );
  if (vista === 'percorsi') return <>{scambio}<Percorsi {...c} /></>;
  if (vista === 'esami') return <>{scambio}<Esami {...c} /></>;
  if (vista === 'documenti') return <>{scambio}<Documenti {...c} fuoco={fuoco?.startsWith('doc:') ? fuoco.slice(4) : undefined} /></>;
  const filtri = (
    <div className="filters">
      {TIPI_STORIA.map((k) => (
        <button key={k} className="chip" aria-pressed={tipi[k]} onClick={() => setTipi({ ...tipi, [k]: !tipi[k] })}>
          <i style={{ background: TIPI_EVENTO[k]!.colore }} />{TIPI_EVENTO[k]!.eti}</button>
      ))}
      <span className="sep" />
      <button className="chip area" aria-pressed={area === 'tutte'} onClick={() => setArea('tutte')}>Tutto</button>
      {aree.tutte.filter((a) => usate.has(a.id)).map((a) => (
        <button key={a.id} className="chip area" aria-pressed={area === a.id} onClick={() => setArea(a.id)}>{aree.icona(a.id)} {a.nome}</button>
      ))}
      <span className="zoom">
        <button aria-pressed={zoom === 'anno'} onClick={() => setZoom('anno')}>1 anno</button>
        <button aria-pressed={zoom === 'tutto'} onClick={() => setZoom('tutto')}>tutto</button>
      </span>
    </div>
  );
  if (!lista.length) return <>{scambio}{filtri}<div className="axisbox"><p className="empty">Niente con questi filtri.</p></div></>;

  return (
    <>
      {scambio}
      {filtri}
      {/* ogni punto e ogni riga aprono il dettaglio in un foglio sopra la pagina: si resta dove si era */}
      <button className="mini" style={{ margin: '4px 0 10px' }} onClick={() => { setGrafico(!grafico); try { localStorage.setItem('quadro-grafico', grafico ? '0' : '1'); } catch { /* solo in memoria */ } }}
        aria-expanded={grafico}>{grafico ? '▾ nascondi il grafico' : '📈 mostra il grafico nel tempo'}</button>
      {grafico && <Asse lista={lista} d={d} sel={sel} scegli={(id) => { const x = lista.find((y) => y.id === id); if (x) vai(x.fut ? 'agenda' : 'storia', id); }} />}
      <div className="evlist">
        {perMese(lista.slice().reverse()).map(([m, voci]) => (
          <section key={m} className="mese">
            <h4 className="mese-tit">{m}</h4>
            {voci.map((x) => x.fut
              ? <CartaImpegno key={x.id} s={x.sc!} aperta={false} apri={() => vai('agenda', x.id)} aree={aree} d={d} vai={vai} modifica={modifica} />
              : <CartaEvento key={x.id} e={x.ev!} aperta={false} apri={() => vai('storia', x.id)} aree={aree} d={d} vai={vai} modifica={modifica} esegui={c.esegui} puoScrivere={c.puoScrivere} />)}
          </section>
        ))}
      </div>
    </>
  );
}

/** Raggruppa per mese («dicembre 2026»), nell'ordine ricevuto. */
function perMese(lista: Voce[]): [string, Voce[]][] {
  const out: [string, Voce[]][] = [];
  for (const x of lista) {
    const m = giorno(x.data)!.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
    if (out.at(-1)?.[0] === m) out.at(-1)![1].push(x); else out.push([m, [x]]);
  }
  return out;
}

function Asse({ lista, d, sel, scegli }: { lista: Voce[]; d: Dati; sel: string | null; scegli: (id: string) => void }) {
  const ggs = lista.map((x) => gg(x.data));
  let g0 = Math.min(...ggs), g1 = Math.max(...ggs);
  if (g1 - g0 < 30) g1 = g0 + 30;
  const pad = (g1 - g0) * 0.05 + 6; g0 -= pad; g1 += pad;
  const pos = (g: number) => ((g - g0) / (g1 - g0)) * 100;
  const oggi = giorno(new Date().toISOString().slice(0, 10))!;
  const da = new Date(oggi.getTime() + g0 * 86_400_000), a2 = new Date(oggi.getTime() + g1 * 86_400_000);
  const ticks: { px: number; eti: string }[] = [];
  let m = new Date(da.getFullYear(), da.getMonth() + 1, 1), k = 0;
  const tot = (a2.getFullYear() - m.getFullYear()) * 12 + (a2.getMonth() - m.getMonth());
  const passo = tot > 60 ? 12 : tot > 36 ? 6 : tot > 16 ? 3 : tot > 8 ? 2 : 1;
  while (m < a2) {
    if (k % passo === 0) ticks.push({ px: pos(Math.round((m.getTime() - oggi.getTime()) / 86_400_000)), eti: m.toLocaleDateString('it-IT', { month: 'short', year: '2-digit' }) });
    m = new Date(m.getFullYear(), m.getMonth() + 1, 1); k++;
  }
  const larghezza = Math.max(700, Math.round(((g1 - g0) / 365) * 420));
  const soglia = Math.round((3150 / larghezza) * 10) / 10;
  const corsie = [-99, -99, -99], alt = [26, 60, 94];
  const punti = lista.map((x) => {
    const px = pos(gg(x.data)); let L = 0;
    for (let j = 0; j < 3; j++) { L = j; if (px - corsie[j]! > soglia) break; }
    corsie[L] = px;
    return { x, px, top: alt[L]! };
  });
  const terapie = d.farmaci.filter((f) => {
    if (!f.dal) return false;
    const chiusura = f.sospeso?.data || f.fine;
    return gg(f.dal) <= g1 && (!chiusura || gg(chiusura) >= g0);
  }).sort((a, b) => (a.dal < b.dal ? -1 : 1));
  const TOP = 158, H = 14, GAP = 4;
  const altezza = terapie.length ? TOP + terapie.length * (H + GAP) + 12 : 170;
  return (
    <div className="axisbox">
      <div className="axis" style={{ minWidth: larghezza, height: altezza }}>
        <span className="base" />
        {ticks.map((t, i) => <span key={i}><span className="tick" style={{ left: `${t.px}%` }} /><span className="tlab" style={{ left: `${t.px}%` }}>{t.eti}</span></span>)}
        <span className="today" style={{ left: `${pos(0)}%`, bottom: 6 }}><b>oggi</b></span>
        {punti.map(({ x, px, top }) => {
          const c = TIPI_EVENTO[x.t]!.colore;
          return (
            <span key={x.id} className={`ev${x.fut ? ' fut' : ''}`} aria-pressed={sel === x.id} style={{ left: `${px}%`, top }}>
              <span className="stem" style={{ top: 13, height: 113 - top }} />
              <span className="cap">{x.tit.length > 34 ? `${x.tit.slice(0, 32)}…` : x.tit}</span>
              <button className="dot" style={{ background: c, borderColor: c, color: c }} aria-label={`${x.tit}, ${corto(x.data)}`} onClick={() => scegli(x.id)} />
            </span>
          );
        })}
        {terapie.length > 0 && <>
          <span className="fbar-lane-sep" style={{ top: TOP - 8 }} />
          <span className="fbar-lane-hdr" style={{ top: TOP - 17 }}>Terapie</span>
          {terapie.map((f, i) => {
            const fine = f.sospeso?.data || f.fine;
            const left = Math.max(0, pos(gg(f.dal)));
            let right = fine ? Math.min(100, pos(gg(fine))) : Math.min(100, pos(0));
            if (right - left < 0.15) right = left + 0.15;
            const attiva = !f.sospeso;
            return (
              <span key={f.id} className="fbar" title={`${f.nome}${f.dose ? ` — ${f.dose}` : ''}${attiva ? ' (in corso)' : ` (sospesa ${corto(f.sospeso!.data)})`}`}
                style={{ left: `${left.toFixed(1)}%`, width: `${(right - left).toFixed(1)}%`, top: TOP + i * (H + GAP), background: attiva ? 'var(--terapia)' : 'var(--ink-3)', opacity: attiva ? 0.82 : 0.38, borderRadius: 4 }}>
                {f.nome.length > 24 ? `${f.nome.slice(0, 22)}…` : f.nome}{f.dose && <span style={{ opacity: 0.7, marginLeft: 4 }}>{f.dose}</span>}
              </span>
            );
          })}
        </>}
      </div>
    </div>
  );
}

type PropsCarta = { aperta: boolean; apri: () => void; aree: Aree; d: Dati } & Pick<Comuni, 'vai' | 'modifica'> & Partial<Pick<Comuni, 'esegui' | 'puoScrivere'>>;

export function CartaEvento({ e, aperta, apri, aree, d, vai, modifica, esegui, puoScrivere }: PropsCarta & { e: Evento }) {
  const tipo = TIPI_EVENTO[e.tipo]!;
  const mis = d.misure.filter((m) => m.evento_id === e.id);
  const medico = e.medico_id ? d.medici.find((m) => m.id === e.medico_id) : null;
  if (!aperta) {
    return (
      <article className="card cc" onClick={apri} style={{ cursor: 'pointer' }}>
        <span className="mk" style={{ background: tipo.colore, alignSelf: 'center' }} />
        <div className="crow">
          <span className="kind" style={{ background: tipo.colore, color: '#fff', fontSize: 10, padding: '2px 7px', borderRadius: 4, flexShrink: 0 }}>{tipo.eti}</span>
          <h3>{e.tit || tipo.eti}</h3>
          {e.aree.slice(0, 2).map((a) => <span key={a} className="tag" style={{ fontSize: 11 }}>{aree.icona(a)} {aree.nome(a)}</span>)}
          {mis.length > 0 && <span className="tag" style={{ fontSize: 11 }}>📊 {mis.length} val.</span>}
          {e.allegati.length > 0 && <span style={{ fontSize: 12 }}>📎</span>}
          <span className="cdt">{corto(e.data)}</span>
        </div>
      </article>
    );
  }
  return (
    <article className="card on">
      <span className="mk" style={{ background: tipo.colore }} />
      <div>
        <div className="top"><h3>{e.tit || tipo.eti}</h3><span className="kind">{tipo.eti}</span>
          <button className="icon" onClick={() => modifica('eventi', e.id)}>modifica</button>
          <button className="icon" onClick={apri} aria-label="chiudi">▲</button></div>
        <p className="meta">{corto(e.data)}{e.ora && ` — ore ${e.ora}`}{e.dove && ` · ${e.dove}`}{(medico?.nome ?? e.chi) && ` · ${medico?.nome ?? e.chi}`}{e.disciplina && <> · <b>{e.disciplina}</b></>}</p>
        {e.testo && <p className="txt" style={{ whiteSpace: 'pre-line' }}>{e.testo}</p>}
        <div className="bot">
          {e.aree.map((a) => <span key={a} className="tag">{aree.icona(a)} {aree.nome(a)}</span>)}
          {e.allegati.map((a) => <LinkDoc key={a.id} a={a} className="drlink" />)}
          {mis.length > 0 && <button className="tag" style={{ cursor: 'pointer', fontWeight: 600 }} onClick={() => vai('valori', `evento:${e.id}`)}>📊 {mis.length} valor{mis.length === 1 ? 'e' : 'i'}</button>}
        </div>
        <Catena e={e} d={d} vai={vai} modifica={modifica} />
        {puoScrivere && e.tipo === 'visita' && <p style={{ margin: '8px 0 0' }}><button className="mini" onClick={() => modifica('prescrizioni', e.id)}>＋ cosa ha prescritto</button>
          <small style={{ color: 'var(--ink-3)', marginLeft: 6 }}>esami, visite, controlli: diventano impegni con i loro passaggi</small></p>}
        {puoScrivere && esegui && <Legami e={e} d={d} esegui={esegui} />}
      </div>
    </article>
  );
}

function Catena({ e, d, vai, modifica }: { e: Evento; d: Dati } & Pick<Comuni, 'vai' | 'modifica'>) {
  const padre = e.origine_id ? d.eventi.find((x) => x.id === e.origine_id) : null;
  const figli = d.eventi.filter((x) => x.origine_id === e.id).sort((a, b) => (a.data < b.data ? -1 : 1));
  const prescritti = d.agenda.filter((s) => s.origine_id === e.id && !s.evento_id);
  const terapie = d.farmaci.filter((f) => f.origine_id === e.id);
  const condizioni = d.condizioni.filter((p) => p.origine_id === e.id);
  if (!padre && !figli.length && !prescritti.length && !terapie.length && !condizioni.length) return null;
  const eti = (t: string) => <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '.05em' }}>{t}</span>;
  const pill = (x: Evento) => (
    <button key={x.id} className="icon" onClick={() => vai('storia', x.id)} style={{ fontSize: 12, color: TIPI_EVENTO[x.tipo]?.colore, background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 20, padding: '2px 9px' }}>
      {x.tit} <span style={{ color: 'var(--ink-3)', fontWeight: 400 }}>{corto(x.data)}</span></button>
  );
  const fila = { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } as const;
  return (
    <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--line-soft)', display: 'flex', flexDirection: 'column', gap: 5 }}>
      {padre && <div style={fila}>{eti('↑ nasce da')}{pill(padre)}</div>}
      {figli.length > 0 && <div style={fila}>{eti('↓ ha portato a')}{figli.map(pill)}</div>}
      {prescritti.length > 0 && <div style={fila}>{eti('⏳ prescritti')}{prescritti.map((s) => (
        <button key={s.id} className="icon" onClick={() => modifica('agenda', s.id)} style={{ fontSize: 12, color: 'var(--ink-2)', background: 'var(--panel)', border: '1px dashed var(--line)', borderRadius: 20, padding: '2px 9px' }}>
          {s.tit} <span style={{ color: 'var(--ink-3)' }}>{s.data ? corto(s.data) : `da fissare${s.entro ? `, entro ${corto(s.entro)}` : ''}`}</span></button>))}</div>}
      {terapie.length > 0 && <div style={fila}>{eti('💊 terapia')}{terapie.map((f) => (
        <button key={f.id} className="icon" onClick={() => vai('cure', f.id)} style={{ fontSize: 12, color: 'var(--terapia)', background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 20, padding: '2px 9px' }}>
          {f.nome} <span style={{ color: 'var(--ink-3)', fontWeight: 400 }}>{[f.dose, f.freq].filter(Boolean).join(' ')}</span></button>))}</div>}
      {condizioni.length > 0 && <div style={fila}>{eti('⚕ condizioni')}{condizioni.map((p) => <button key={p.id} className="tag" style={{ cursor: 'pointer' }} onClick={() => modifica('condizioni', p.id)}>⚕ {p.nome}</button>)}</div>}
    </div>
  );
}

function CartaImpegno({ s, aperta, apri, aree, modifica }: PropsCarta & { s: Impegno }) {
  const g = gg(s.data);
  const tipo = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!;
  if (!aperta) {
    return (
      <article className="card cc fut" onClick={apri} style={{ cursor: 'pointer' }}>
        <span className="mk" style={{ background: tipo.colore, alignSelf: 'center' }} />
        <div className="crow">
          <span className="kind" style={{ background: 'var(--ink-3)', color: '#fff', fontSize: 10, padding: '2px 7px', borderRadius: 4, flexShrink: 0 }}>Previsto</span>
          <h3>{s.tit}</h3>
          <span className="cdt" style={g < 0 ? { color: 'var(--male)' } : g <= 3 ? { color: 'var(--terapia)' } : undefined}>{corto(s.data)}</span>
        </div>
      </article>
    );
  }
  return (
    <article className="card on fut">
      <span className="mk" style={{ color: tipo.colore }} />
      <div>
        <div className="top"><h3>{s.tit}</h3><span className="kind">in programma</span>
          <button className="icon" onClick={() => modifica('agenda', s.id)}>modifica</button>
          <button className="icon" onClick={apri} aria-label="chiudi">▲</button></div>
        <p className="meta">{corto(s.data)}{s.ora && ` — ore ${s.ora}`} · {g < 0 ? `in ritardo di ${-g} giorni` : g === 0 ? 'oggi' : `fra ${g} giorni`}{s.dove && ` · ${s.dove}`}{s.chi && ` · ${s.chi}`}</p>
        {s.note && <p className="txt">{s.note}</p>}
        <div className="bot">
          {s.aree.map((a) => <span key={a} className="tag">{aree.icona(a)} {aree.nome(a)}</span>)}
          {s.porta && <span className="tag">da portare: {s.porta}</span>}
        </div>
      </div>
    </article>
  );
}

/** Collegare a mano due eventi e unire due fogli dello stesso esame (decisione dell'utente). */
function Legami({ e, d, esegui }: { e: Evento; d: Dati; esegui: Comuni['esegui'] }) {
  const [modo, setModo] = useState<'' | 'collega' | 'unisci'>('');
  const altri = d.eventi.filter((x) => x.id !== e.id).sort((a, b) => Math.abs(Date.parse(a.data) - Date.parse(e.data)) - Math.abs(Date.parse(b.data) - Date.parse(e.data)));
  const collegati = e.collegati.map((id) => d.eventi.find((x) => x.id === id)).filter((x): x is Evento => Boolean(x));
  return (
    <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--line-soft)', display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
      {collegati.map((x) => (
        <span key={x.id} className="tag" style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>🔗 {x.tit} <small style={{ color: 'var(--ink-3)' }}>{corto(x.data)}</small>
          <button className="icon" title="Togli il collegamento" aria-label={`Scollega ${x.tit}`} onClick={() => void esegui(azioni.scollega(e.id, x.id))}>×</button></span>
      ))}
      {!modo && <>
        <button className="ghost" style={{ fontSize: 12, padding: '3px 10px' }} onClick={() => setModo('collega')}>+ collega a un altro evento</button>
        <button className="ghost" style={{ fontSize: 12, padding: '3px 10px' }} onClick={() => setModo('unisci')}>⊕ unisci con…</button>
      </>}
      {modo && (
        <span style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', width: '100%' }}>
          <small style={{ color: 'var(--ink-2)' }}>{modo === 'collega' ? 'Collega a:' : `Unisci in «${e.tit}» (l'altro sparisce, i suoi valori e documenti passano qui):`}</small>
          <select defaultValue="" aria-label="Evento" style={{ width: 'auto', maxWidth: '100%', fontSize: 13 }} onChange={(ev) => {
            const id = ev.target.value; if (!id) return;
            const altro = d.eventi.find((x) => x.id === id)!;
            if (modo === 'unisci' && !confirm(`Unire «${altro.tit}» del ${corto(altro.data)} in «${e.tit}»? Non si può annullare.`)) { ev.target.value = ''; return; }
            void esegui(modo === 'collega' ? azioni.collega(e.id, id) : azioni.fondi(e.id, id)).then(() => setModo(''));
          }}>
            <option value="">scegli…</option>
            {altri.slice(0, 40).map((x) => <option key={x.id} value={x.id}>{corto(x.data)} — {x.tit}</option>)}
          </select>
          <button className="icon" onClick={() => setModo('')}>annulla</button>
        </span>
      )}
    </div>
  );
}
