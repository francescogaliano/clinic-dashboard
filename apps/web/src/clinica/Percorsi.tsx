/*
 * Percorsi di cura (vecchia app: _percorsi, vistaPercorsi): ogni percorso parte
 * da un evento senza origine e raccoglie cio' che ne e' derivato tramite
 * «nasce da», piu' gli impegni prescritti, le condizioni emerse e le terapie
 * avviate. Protetto dai giri (A nasce da B che nasce da A) e dalla profondita'.
 */
import { Punti } from './Passaggi';
import { useState } from 'react';
import type { Condizione, Evento, Farmaco, Impegno } from '@quadro/shared';
import { TIPI_EVENTO, corto } from './comuni';
import type { Comuni } from './Quadro';
import type { Dati } from './dati';

type Percorso = { radice: Evento; membri: { ev: Evento; liv: number }[]; attesa: Impegno[]; cond: Condizione[]; ter: { f: Farmaco; tipo: 'avvio' | 'variazione'; testo: string }[]; dal: string; al: string };

/* Albero a cascata: ogni nodo sta sotto cio' da cui e' nato. Impegni in attesa, terapie e condizioni
   si attaccano al passo che li ha generati. Gli «incroci» sono i collegamenti manuali fra eventi. */
type Nodo =
  | { k: string; tipo: 'evento'; ev: Evento; figli: Nodo[] }
  | { k: string; tipo: 'impegno'; s: Impegno; figli: Nodo[] }
  | { k: string; tipo: 'terapia'; f: Farmaco; come: 'avvio' | 'variazione'; testo: string; figli: Nodo[] }
  | { k: string; tipo: 'condizione'; c: Condizione; figli: Nodo[] };

export function albero(d: Dati, radice: Evento): Nodo {
  const figliEv = new Map<string, Evento[]>();
  d.eventi.forEach((e) => { if (e.origine_id) figliEv.set(e.origine_id, [...(figliEv.get(e.origine_id) ?? []), e]); });
  const visti = new Set<string>();
  const nodo = (ev: Evento, liv: number): Nodo => {
    visti.add(ev.id);
    const figli: Nodo[] = [];
    if (liv < 12) {
      for (const f of [...(figliEv.get(ev.id) ?? [])].sort((a, b) => (a.data < b.data ? -1 : 1))) if (!visti.has(f.id)) figli.push(nodo(f, liv + 1));
    }
    d.agenda.filter((s) => s.origine_id === ev.id && !s.evento_id && !s.fatto).forEach((s) => figli.push({ k: 's' + s.id, tipo: 'impegno', s, figli: [] }));
    d.farmaci.forEach((f) => {
      if (f.origine_id === ev.id) figli.push({ k: 'f' + f.id, tipo: 'terapia', f, come: 'avvio', testo: [f.dose, f.freq].filter(Boolean).join(' '), figli: [] });
      f.fasi.forEach((fa, i) => { if (fa.origine_id === ev.id) figli.push({ k: `f${f.id}-${i}`, tipo: 'terapia', f, come: 'variazione', testo: [fa.dose, fa.freq].filter(Boolean).join(' '), figli: [] }); });
    });
    d.condizioni.filter((c) => c.origine_id === ev.id).forEach((c) => figli.push({ k: 'c' + c.id, tipo: 'condizione', c, figli: [] }));
    return { k: 'e' + ev.id, tipo: 'evento', ev, figli };
  };
  return nodo(radice, 0);
}

export function percorsi(d: Dati): Percorso[] {
  const per = new Map(d.eventi.map((e) => [e.id, e]));
  const figli = new Map<string, Evento[]>();
  d.eventi.forEach((e) => { if (e.origine_id && per.has(e.origine_id)) figli.set(e.origine_id, [...(figli.get(e.origine_id) ?? []), e]); });
  // radici: senza origine; in un giro senza ingresso si parte dal piu' vecchio, cosi' nessun evento si perde
  const radici = d.eventi.filter((e) => !e.origine_id || !per.has(e.origine_id));
  const visti = new Set<string>();
  const costruisci = (r: Evento): Percorso => {
    const membri: Percorso['membri'] = [];
    const raccogli = (ev: Evento, liv: number) => {
      if (visti.has(ev.id) || liv > 12) return;
      visti.add(ev.id);
      membri.push({ ev, liv });
      [...(figli.get(ev.id) ?? [])].sort((a, b) => (a.data < b.data ? -1 : 1)).forEach((f) => raccogli(f, liv + 1));
    };
    raccogli(r, 0);
    const ids = new Set(membri.map((m) => m.ev.id));
    const ter: Percorso['ter'] = [];
    d.farmaci.forEach((f) => {
      if (f.origine_id && ids.has(f.origine_id)) ter.push({ f, tipo: 'avvio', testo: [f.dose, f.freq].filter(Boolean).join(' ') });
      f.fasi.forEach((fa) => { if (fa.origine_id && ids.has(fa.origine_id)) ter.push({ f, tipo: 'variazione', testo: [fa.dose, fa.freq].filter(Boolean).join(' ') }); });
    });
    const date = membri.map((m) => m.ev.data).sort();
    return {
      radice: r, membri, ter, dal: date[0] ?? '', al: date.at(-1) ?? '',
      attesa: d.agenda.filter((s) => s.origine_id && ids.has(s.origine_id) && !s.evento_id && !s.fatto),
      cond: d.condizioni.filter((p) => p.origine_id && ids.has(p.origine_id)),
    };
  };
  const out = radici.map(costruisci);
  for (const e of [...d.eventi].sort((a, b) => (a.data < b.data ? -1 : 1))) if (!visti.has(e.id)) out.push(costruisci(e));
  return out.sort((a, b) => (a.al < b.al ? 1 : -1));
}

export function Percorsi({ d, aree, vai, modifica, nuovo, puoScrivere }: Comuni) {
  const [aperto, setAperto] = useState<string | null>(null);
  const ps = percorsi(d);
  const multi = ps.filter((p) => p.membri.length > 1 || p.attesa.length || p.ter.length);
  const soli = ps.filter((p) => !multi.includes(p));
  const prima = multi[0]?.radice.id ?? null;
  return (
    <>
      <p style={{ fontSize: 12.5, color: 'var(--ink-3)', margin: '0 0 12px' }}>Ogni percorso parte da una visita e segue ciò che ne è nato: esami, controlli, terapie. Si costruisce dal campo «nasce da».</p>
      {!multi.length && <p className="empty">Nessun percorso ancora. Apri un referto e imposta «nasce da», oppure programma un controllo da una visita.</p>}
      {multi.map((p) => {
        const ap = (aperto ?? prima) === p.radice.id;
        const tipo = TIPI_EVENTO[p.radice.tipo];
        const area = p.radice.aree[0];
        return (
          <div key={p.radice.id} className="perc">
            <button className="perc-testa" onClick={() => setAperto(ap ? '' : p.radice.id)} aria-expanded={ap}>
              <span className="perc-ico" style={{ background: area ? aree.colore(area) : tipo?.colore }}>{area ? aree.icona(area) : tipo?.icona}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="perc-tit">{p.radice.tit}</span>
                <span className="perc-meta">
                  <span>{corto(p.dal)}{p.al !== p.dal && ` → ${corto(p.al)}`}</span>
                  <span>{p.membri.length} {p.membri.length === 1 ? 'tappa' : 'tappe'}</span>
                  {p.attesa.length > 0 && <span style={{ color: 'var(--terapia)', borderColor: 'var(--terapia)' }}>⏳ {p.attesa.length} da fare</span>}
                  {p.ter.length > 0 && <span>💊 {p.ter.length}</span>}
                  {p.cond.length > 0 && <span>⚕ {p.cond.length}</span>}
                </span>
              </span>
              <span style={{ fontSize: 12, color: 'var(--ink-3)', transition: 'transform .15s', transform: ap ? 'rotate(180deg)' : undefined }}>▼</span>
            </button>
            {ap && (
              <div className="perc-corpo">
                <ul className="alb" role="tree" aria-label={`Percorso ${p.radice.tit}`}>
                  <Ramo n={albero(d, p.radice)} c={{ d, vai, modifica, nuovo, puoScrivere, membri: new Set(p.membri.map((m) => m.ev.id)) }} liv={0} />
                </ul>
              </div>
            )}
          </div>
        );
      })}
      {soli.length > 0 && <>
        <p className="lead" style={{ marginTop: 22 }}>Eventi non ancora in un percorso ({soli.length})</p>
        <div className="box" style={{ padding: 0, overflow: 'hidden' }}><div className="righe" style={{ padding: 0 }}>
          {soli.map((p) => (
            <div key={p.radice.id} className="r" style={{ padding: '9px 14px' }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: TIPI_EVENTO[p.radice.tipo]?.colore, flex: 'none' }} />
              <span className="w" style={{ fontSize: 12, minWidth: 74 }}>{corto(p.radice.data)}</span>
              <span className="m">{p.radice.tit}</span>
              {puoScrivere && <button className="mini" onClick={() => modifica('eventi', p.radice.id)}>collega</button>}
            </div>
          ))}
        </div></div>
      </>}
    </>
  );
}

type Ctx = Pick<Comuni, 'd' | 'vai' | 'modifica' | 'nuovo' | 'puoScrivere'> & { membri: Set<string> };

/* Albero verticale compatto: una riga per passo, rientrata sotto cio' da cui e' nato.
   Un passo con dei seguiti si chiude e si apre (▾/▸). Terapie e condizioni non sono passi:
   stanno come etichette sulla riga che le ha generate. Si apre sempre il dettaglio in un foglio. */
function Ramo({ n, c, liv }: { n: Nodo; c: Ctx; liv: number }) {
  const passi = n.figli.filter((f) => f.tipo === 'evento' || f.tipo === 'impegno');
  const etichette = n.figli.filter((f) => f.tipo === 'terapia' || f.tipo === 'condizione');
  const [aperto, setAperto] = useState(liv < 8);
  const conta = (x: Nodo): number => x.figli.filter((f) => f.tipo === 'evento' || f.tipo === 'impegno').reduce((t, f) => t + 1 + conta(f), 0);
  return (
    <li role="treeitem" aria-expanded={passi.length ? aperto : undefined} className={passi.length ? 'con-figli' : ''}>
      <div className="alb-riga">
        {passi.length > 0
          ? <button className="alb-gira" onClick={() => setAperto(!aperto)} aria-label={aperto ? 'chiudi i seguiti' : 'apri i seguiti'}>{aperto ? '▾' : '▸'}</button>
          : <span className="alb-gira" aria-hidden="true" />}
        <Riga n={n} c={c} />
        {!aperto && passi.length > 0 && <button className="alb-chiuso" onClick={() => setAperto(true)}>+{conta(n)} {conta(n) === 1 ? 'passo' : 'passi'}</button>}
      </div>
      {etichette.length > 0 && <div className="alb-etichette">{etichette.map((f) => <Etichetta key={f.k} n={f} c={c} />)}</div>}
      {aperto && passi.length > 0 && <ul role="group">{passi.map((f) => <Ramo key={f.k} n={f} c={c} liv={liv + 1} />)}</ul>}
    </li>
  );
}

function Riga({ n, c }: { n: Nodo; c: Ctx }) {
  const { d, vai, nuovo, puoScrivere, membri } = c;
  if (n.tipo === 'evento') {
    const ev = n.ev;
    const t = TIPI_EVENTO[ev.tipo];
    const valori = d.misure.filter((m) => m.evento_id === ev.id).length;
    const docs = d.documenti.filter((x) => x.evento_id === ev.id).length;
    const incroci = ev.collegati.map((id) => d.eventi.find((e) => e.id === id)).filter((e): e is Evento => Boolean(e));
    return (
      <span className="alb-voce" style={{ ['--c' as string]: t?.colore }}>
        <button className="alb-tit" onClick={() => vai('storia', ev.id)} title="apri il dettaglio">
          <span className="alb-su"><i className="alb-pt" /><span className="alb-data">{corto(ev.data)}</span>
            <span className="alb-meta">{[t?.eti, valori ? `📊 ${valori}` : '', docs ? `📎 ${docs}` : ''].filter(Boolean).join(' · ')}</span></span>
          <b>{ev.tit}</b>
        </button>
        {incroci.map((e) => (
          <button key={e.id} className="link-int incr" onClick={() => vai('storia', e.id)} title={membri.has(e.id) ? 'collegato, in questo percorso' : 'collegato, in un altro percorso'}>
            ↔ {e.tit}{!membri.has(e.id) && <em> · altro percorso</em>}
          </button>
        ))}
        {puoScrivere && <button className="alb-passo" onClick={() => nuovo(`agenda:da:${ev.id}`)} title="programma un passo che nasce da qui">＋</button>}
      </span>
    );
  }
  if (n.tipo === 'impegno') {
    const s = n.s;
    return (
      <span className="alb-voce attesa" style={{ ['--c' as string]: 'var(--terapia)' }}>
        <button className="alb-tit" onClick={() => vai('agenda', s.id)} title="apri il dettaglio">
          <span className="alb-su"><i className="alb-pt" /><span className="alb-data">{s.data ? corto(s.data) : 'da fissare'}</span>
            <span className="alb-meta">⏳ {s.entro && !s.data ? `entro ${corto(s.entro)}` : 'in programma'}</span></span>
          <b>{s.tit}</b>
          <Punti s={s} />
        </button>
      </span>
    );
  }
  return null;
}

function Etichetta({ n, c }: { n: Nodo; c: Ctx }) {
  if (n.tipo === 'terapia') return <button className="alb-et" style={{ ['--c' as string]: 'var(--terapia)' }} onClick={() => c.vai('cure', n.f.id)}>💊 {n.f.nome} <em>{n.come}{n.testo && ` · ${n.testo}`}</em></button>;
  if (n.tipo === 'condizione') return <button className="alb-et" style={{ ['--c' as string]: 'var(--male)' }} onClick={() => c.modifica('condizioni', n.c.id)}>⚕ {n.c.nome}</button>;
  return null;
}
