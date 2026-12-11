/*
 * Storia: cronologia di eventi e impegni (vecchia app: vistaStoria, carta,
 * cartaScadenza, _catenaEvento) con le terapie come barre sotto l'asse.
 */
import { useEffect, useState } from 'react';
import { ICONE_MODALITA, NOMI_MODALITA, type Evento, type Impegno } from '@quadro/shared';
import { TIPI_EVENTO, corto, gg, giorno, type Aree } from './comuni';
import type { Comuni } from './Quadro';
import { azioni, type Dati } from './dati';
import { nomeDi, percorsi, percorsoDi } from './Percorsi';
import { PercorsiElenco, PercorsoPagina, passiDi } from './Cammino';
import { AgendaRighe } from './Agenda';
import { CollegatoA, RichiestoDa, ValoriRichiesti } from './Legami';
import { Esami } from './Esami';
import { Documenti, LinkDoc } from './Documenti';
import { Corsie, FiloTelefono } from './Timeline';
import { FiltroArea, useTelefono } from './Telefono';

const TIPI_STORIA = ['visita', 'esame', 'imaging', 'terapia', 'nota'] as const;
type Voce = { data: string; tit: string; t: string; fut: boolean; ev?: Evento; sc?: Impegno; id: string };
const tipoStoria = (t: string) => ((TIPI_STORIA as readonly string[]).includes(t) ? t : 'nota');

/* Due sezioni condividono questo contenitore: «Percorsi» (elenco, mappa, agenda, cronologia: cio' che
   succede e cosa viene dopo) e «Archivio» (visite ed esami, documenti: cio' che si e' conservato). */
type Vista = 'elenco' | 'mappa' | 'tempo' | 'esami' | 'documenti';
const VISTE = {
  percorsi: [['elenco', '🚇', 'Percorsi'], ['tempo', '🕰', 'Tempo']],
  archivio: [['esami', '🩻', 'Visite ed esami'], ['documenti', '📄', 'Documenti']],
} as const;
export type Gruppo = keyof typeof VISTE;

export function Storia(c: Comuni & { gruppo: Gruppo }) {
  const { d, aree, vai, modifica, fuoco, gruppo } = c;
  const vistaDa = (f?: string): Vista => {
    /* «agenda» e «cronologia» sono le due meta' della scheda «Tempo» (sopra e sotto «oggi») */
    if (f?.startsWith('vista:')) { const v = f.slice(6); return (v === 'percorsi' ? 'elenco' : v === 'agenda' || v === 'cronologia' ? 'tempo' : v) as Vista; }
    if (f?.startsWith('doc:')) return 'documenti';
    if (f && !f.includes(':')) return gruppo === 'percorsi' ? 'tempo' : 'esami';
    return VISTE[gruppo][0][0];
  };
  const [vista, setVista] = useState<Vista>(vistaDa(fuoco));
  useEffect(() => { if (fuoco) setVista(vistaDa(fuoco)); }, [fuoco]); // eslint-disable-line react-hooks/exhaustive-deps
  type VistaT = 'filo' | 'corsie';
  const [vistaT, setVistaT] = useState<VistaT>(() => {
    try { const v = localStorage.getItem('quadro-vista-storia'); if (v === 'filo' || v === 'corsie') return v; } catch { /* nessuna preferenza */ }
    return window.innerWidth >= 900 ? 'corsie' : 'filo';
  });
  const scegliT = (v: VistaT) => { setVistaT(v); try { localStorage.setItem('quadro-vista-storia', v); } catch { /* solo in memoria */ } };
  const [area, setArea] = useState('tutte');
  const [zoom, setZoom] = useState<'anno' | 'tutto'>('anno');
  const [sel, setSel] = useState<string | null>(fuoco ?? null);
  // il grafico e' un di piu': si parte dall'elenco per mese, che si legge
  const [grafico, setGrafico] = useState(() => { try { return localStorage.getItem('quadro-grafico') === '1'; } catch { return false; } });
  useEffect(() => { if (fuoco && !fuoco.includes(':')) { setSel(fuoco); setZoom('tutto'); } }, [fuoco]);

  const usate = new Set([...d.eventi, ...d.agenda].flatMap((e) => e.aree));
  const telefono = useTelefono();

  /* la pagina di un percorso prende tutto lo spazio; «indietro» torna dove si era */
  if (gruppo === 'percorsi' && fuoco?.startsWith('percorso:')) {
    return <PercorsoPagina c={c} radice={fuoco.slice(9)} chiudi={() => history.back()} />;
  }

  /* sul telefono le schede sono solo testo, su una riga (l'icona va a capo e fa confusione) */
  const scambio = (
    <div className="viste-storia" role="tablist" aria-label={gruppo === 'percorsi' ? 'Viste dei percorsi' : "Viste dell'archivio"}>
      {VISTE[gruppo].map(([v, ico, eti]) => (
        <button key={v} role="tab" aria-selected={vista === v || (v === 'elenco' && vista === 'mappa')} onClick={() => setVista(v)}><span className="vs-ico" aria-hidden="true">{ico} </span>{eti}</button>
      ))}
    </div>
  );
  if (vista === 'elenco' || vista === 'mappa') return <>{scambio}<PercorsiElenco c={c} apri={(id) => vai('percorso', id)} mappa={vista === 'mappa'} scegli={(m) => setVista(m ? 'mappa' : 'elenco')} /></>;
  if (vista === 'esami') return <>{scambio}<Esami {...c} /></>;
  if (vista === 'documenti') return <>{scambio}<Documenti {...c} fuoco={fuoco?.startsWith('doc:') ? fuoco.slice(4) : undefined} /></>;
  // timeline: «filo del tempo» (telefono) o «corsie per area» (schermo largo); l'interruttore la cambia
  const filtri = (
    <div className="filters">
      <button className="chip area" aria-pressed={area === 'tutte'} onClick={() => setArea('tutte')}>Tutto</button>
      {aree.tutte.filter((a) => usate.has(a.id)).map((a) => (
        <button key={a.id} className="chip area" aria-pressed={area === a.id} onClick={() => setArea(a.id)}>{aree.icona(a.id)} {a.nome}</button>
      ))}
    </div>
  );
  if (telefono) {
    /* un filtro solo (l'area, in un foglio dal basso) e l'interruttore filo/corsie in testo */
    const conta = new Map<string, number>();
    for (const x of [...d.eventi, ...d.agenda.filter((s) => !s.fatto)]) for (const a of x.aree.slice(0, 1)) conta.set(a, (conta.get(a) ?? 0) + 1);
    return (
      <>
        {scambio}
        <div className="tf tf-flt">
          <FiltroArea aree={aree} conta={conta} valore={area} scegli={setArea} />
          <span className="tf-vista" role="tablist" aria-label="Come vedere la storia">
            <button type="button" role="tab" aria-selected={vistaT === 'filo'} onClick={() => scegliT('filo')}>Elenco</button> · <button type="button" role="tab" aria-selected={vistaT === 'corsie'} onClick={() => scegliT('corsie')}>Corsie</button>
          </span>
        </div>
        {vistaT === 'filo' ? <AsseTempo c={c} area={area} /> : <Corsie c={c} area={area} anno={zoom === 'anno'} />}
      </>
    );
  }
  return (
    <>
      {scambio}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <div className="vista-scelta" role="tablist" aria-label="Come vedere la storia">
          <button role="tab" aria-selected={vistaT === 'filo'} onClick={() => scegliT('filo')}>🧵 Elenco</button>
          <button role="tab" aria-selected={vistaT === 'corsie'} onClick={() => scegliT('corsie')}>🛤 Corsie per area</button>
        </div>
        {vistaT === 'corsie' && <span className="zoom" style={{ marginBottom: 12 }}>
          <button aria-pressed={zoom === 'anno'} onClick={() => setZoom('anno')}>1 anno</button>
          <button aria-pressed={zoom === 'tutto'} onClick={() => setZoom('tutto')}>tutto</button>
        </span>}
      </div>
      {filtri}
      {vistaT === 'filo' ? <AsseTempo c={c} area={area} /> : <Corsie c={c} area={area} anno={zoom === 'anno'} />}
    </>
  );
}

/** La scheda «Tempo» in elenco: sopra la riga «oggi» cio' che c'e' da fare, sotto cio' che e' successo. */
function AsseTempo({ c, area }: { c: Comuni; area: string }) {
  const oggi = new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <div className="tempo">
      <AgendaRighe c={c} area={area} />
      <div className="tempo-oggi" role="separator">oggi · {oggi}</div>
      <FiloTelefono c={c} area={area} senzaArrivo />
    </div>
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

/* ------------------------------------------------------------------ dettaglio
   La scheda di un evento nel foglio sopra la pagina: testata con tipo, data e titolo; poi sezioni
   con un'etichetta ciascuna (cosa e' successo, documenti, valori, da dove viene, cosa ne e' nato);
   le azioni in fondo. Ogni rimando apre un altro dettaglio nello stesso foglio. */
export function DettaglioEvento({ e, c, chiudi }: { e: Evento; c: Comuni; chiudi: () => void }) {
  const { d, aree, vai, modifica, esegui, puoScrivere } = c;
  const t = TIPI_EVENTO[e.tipo] ?? TIPI_EVENTO.nota!;
  const medico = e.medico_id ? d.medici.find((m) => m.id === e.medico_id) : null;
  const valori = d.misure.filter((m) => m.evento_id === e.id);
  const padre = e.origine_id ? d.eventi.find((x) => x.id === e.origine_id) : null;
  const figli = d.eventi.filter((x) => x.origine_id === e.id || x.anche_da.includes(e.id)).sort((a, b) => (a.data < b.data ? -1 : 1));
  const prescritti = d.agenda.filter((x) => (x.origine_id === e.id || x.anche_da.includes(e.id)) && !x.evento_id);
  const terapie = d.farmaci.filter((f) => f.origine_id === e.id);
  const condizioni = d.condizioni.filter((x) => x.origine_id === e.id);
  const ancheDa = e.anche_da.map((id) => d.eventi.find((x) => x.id === id)).filter((x): x is Evento => Boolean(x));
  const chiuso = d.agenda.find((x) => x.evento_id === e.id);
  const perc = percorsoDi(percorsi(d)).get(e.id);
  /* un esame (o un'immagine) con origini: «Richiesto da», con cosa chiedeva ogni medico */
  const richiesto = (e.tipo === 'esame' || e.tipo === 'imaging') && (padre || ancheDa.length > 0);
  const conRichieste = d.richieste.some((r) => r.evento_id === e.id);
  const nelPercorso = perc && (perc.membri.length > 1 || perc.attesa.length > 0) ? perc : null;
  const passiTot = nelPercorso ? (({ eventi, aperti }) => eventi.length + aperti.length)(passiDi(nelPercorso, d)) : 0;
  const Rimando = ({ ico, col, tit, sotto, onClick, tratteggio }: { ico: string; col?: string; tit: string; sotto?: string; onClick: () => void; tratteggio?: boolean }) => (
    <button className={`dt-rim${tratteggio ? ' fut' : ''}`} onClick={onClick} style={{ ['--r' as string]: col ?? 'var(--ink-3)' }}>
      <span className="dt-rim-ico">{ico}</span><span className="dt-rim-t"><b>{tit}</b>{sotto && <small>{sotto}</small>}</span><span className="dt-vai">›</span>
    </button>
  );
  return (
    <div className="dt" style={{ ['--t' as string]: t.colore }}>
      <div className="dt-testa">
        <span className="dt-ico" aria-hidden="true">{t.icona}</span>
        <div className="dt-tt">
          <span className="dt-q"><b>{t.eti}</b>{ICONE_MODALITA[e.modalita] && ` ${ICONE_MODALITA[e.modalita]} ${NOMI_MODALITA[e.modalita]}`} · {corto(e.data)}{e.ora && ` · ore ${e.ora}`}</span>
          <h2>{e.tit || t.eti}</h2>
          {(e.dove || medico || e.chi || e.disciplina) && <span className="dt-sotto">{[e.dove, medico?.nome ?? e.chi, e.disciplina].filter(Boolean).join(' · ')}</span>}
        </div>
        <div className="dt-az">
          {puoScrivere && <button className="mini" onClick={() => modifica('eventi', e.id)}>✎ modifica</button>}
          <button className="icon" onClick={chiudi} aria-label="chiudi">✕</button>
        </div>
      </div>
      {e.aree.length > 0 && <div className="dt-aree">{e.aree.map((a) => <span key={a} className="fchip a" style={{ ['--c' as string]: aree.colore(a) }}>{aree.icona(a)} {aree.nome(a)}</span>)}</div>}

      {nelPercorso && <button type="button" className="dt-perc" onClick={() => vai('percorso', nelPercorso.radice.id)}>
        <span aria-hidden="true">🧭</span><span className="dt-perc-t">Nel percorso <b>«{nomeDi(nelPercorso, d)}»</b> · {passiTot} {passiTot === 1 ? 'passo' : 'passi'}</span><span className="dt-vai" aria-hidden="true">›</span>
      </button>}

      {e.testo && <section className="dt-sez"><h3>Cosa e' successo</h3><p className="dt-testo">{e.testo}</p></section>}

      {(e.allegati.length > 0 || (valori.length > 0 && !conRichieste)) && <section className="dt-sez"><h3>{conRichieste ? 'Documenti' : 'Documenti e valori'}</h3>
        <div className="dt-lista">
          {e.allegati.map((a) => <LinkDoc key={a.id} a={a} className="dt-doc" />)}
          {valori.length > 0 && !conRichieste && <Rimando ico="📊" col="var(--esame)" tit={`${valori.length} ${valori.length === 1 ? 'valore' : 'valori'} di questo referto`} sotto={valori.slice(0, 3).map((m) => d.analiti.find((a) => a.id === m.analita_id)?.nome).filter(Boolean).join(', ') + (valori.length > 3 ? '…' : '')} onClick={() => { chiudi(); vai('valori', `evento:${e.id}`); }} />}
        </div></section>}

      {richiesto && <RichiestoDa e={e} c={c} />}
      <ValoriRichiesti e={e} c={c} />

      {((padre && !richiesto) || chiuso) && <section className="dt-sez"><h3>Da dove viene</h3><div className="dt-lista">
        {padre && !richiesto && <Rimando ico={TIPI_EVENTO[padre.tipo]?.icona ?? '•'} col={TIPI_EVENTO[padre.tipo]?.colore} tit={padre.tit} sotto={`nasce da · ${corto(padre.data)}`} onClick={() => vai('storia', padre.id)} />}
        {!richiesto && ancheDa.map((x) => <Rimando key={'da' + x.id} ico={TIPI_EVENTO[x.tipo]?.icona ?? '•'} col={TIPI_EVENTO[x.tipo]?.colore} tit={x.tit} sotto={`nasce anche da · ${corto(x.data)}`} onClick={() => vai('storia', x.id)} />)}
        {chiuso && <Rimando ico="📅" tit={chiuso.tit} sotto="l'impegno in agenda che questo evento ha chiuso" onClick={() => vai('agenda', chiuso.id)} />}
      </div></section>}

      {(figli.length > 0 || prescritti.length > 0 || terapie.length > 0 || condizioni.length > 0) && <section className="dt-sez"><h3>Cosa ne e' nato</h3><div className="dt-lista">
        {figli.map((x) => <Rimando key={x.id} ico={TIPI_EVENTO[x.tipo]?.icona ?? '•'} col={TIPI_EVENTO[x.tipo]?.colore} tit={x.tit} sotto={`${TIPI_EVENTO[x.tipo]?.eti ?? ''} · ${corto(x.data)}`} onClick={() => vai('storia', x.id)} />)}
        {prescritti.map((x) => <Rimando key={x.id} ico="⏳" col="var(--terapia)" tratteggio tit={x.tit} sotto={x.data ? `fissato il ${corto(x.data)}` : `da fissare${x.entro ? ` · entro ${corto(x.entro)}` : ''}`} onClick={() => vai('agenda', x.id)} />)}
        {terapie.map((f) => <Rimando key={f.id} ico="💊" col="var(--terapia)" tit={f.nome} sotto={['terapia avviata', f.dose, f.freq].filter(Boolean).join(' · ')} onClick={() => { chiudi(); vai('cure', f.id); }} />)}
        {condizioni.map((x) => <Rimando key={x.id} ico="⚕" col="var(--male)" tit={x.nome} sotto="condizione emersa" onClick={() => modifica('condizioni', x.id)} />)}
      </div></section>}

      <CollegatoA x={{ tipo: 'evento', id: e.id }} c={c} propri={e.allegati.map((a) => `documento:${a.id}`)} />

      {puoScrivere && <section className="dt-sez dt-piede">
        {e.tipo === 'visita' && <button className="mini" onClick={() => modifica('prescrizioni', e.id)}>＋ cosa ha detto il medico</button>}
        <button className="mini" onClick={() => c.nuovo(`agenda:da:${e.id}`)}>＋ programma il seguito</button>
        <button className="mini" onClick={() => modifica('riunisci:', e.id)}>＋ un passo che nasce da qui</button>
        <Legami e={e} d={d} esegui={esegui} />
      </section>}
    </div>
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
export function Legami({ e, d, esegui }: { e: Evento; d: Dati; esegui: Comuni['esegui'] }) {
  /* i collegamenti stanno in «Collegato a»; qui resta l'unione di due eventi che sono la stessa cosa */
  const [unisci, setUnisci] = useState(false);
  const altri = d.eventi.filter((x) => x.id !== e.id).sort((a, b) => Math.abs(Date.parse(a.data) - Date.parse(e.data)) - Math.abs(Date.parse(b.data) - Date.parse(e.data)));
  if (!unisci) return <button className="ghost" style={{ fontSize: 12, padding: '3px 10px' }} onClick={() => setUnisci(true)}>⊕ unisci con…</button>;
  return (
    <span style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', width: '100%' }}>
      <small style={{ color: 'var(--ink-2)' }}>Unisci in «{e.tit}» (l'altro sparisce, i suoi valori e documenti passano qui):</small>
      <select defaultValue="" aria-label="Evento" style={{ width: 'auto', maxWidth: '100%', fontSize: 13 }} onChange={(ev) => {
        const id = ev.target.value; if (!id) return;
        const altro = d.eventi.find((x) => x.id === id)!;
        if (!confirm(`Unire «${altro.tit}» del ${corto(altro.data)} in «${e.tit}»? Non si può annullare.`)) { ev.target.value = ''; return; }
        void esegui(azioni.fondi(e.id, id)).then(() => setUnisci(false));
      }}>
        <option value="">scegli…</option>
        {altri.slice(0, 40).map((x) => <option key={x.id} value={x.id}>{corto(x.data)} — {x.tit}</option>)}
      </select>
      <button className="icon" onClick={() => setUnisci(false)}>annulla</button>
    </span>
  );
}
