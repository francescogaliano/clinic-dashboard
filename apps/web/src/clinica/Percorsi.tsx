/*
 * Percorsi di cura (vecchia app: _percorsi, vistaPercorsi): ogni percorso parte
 * da un evento senza origine e raccoglie cio' che ne e' derivato tramite
 * «nasce da», piu' gli impegni prescritti, le condizioni emerse e le terapie
 * avviate. Protetto dai giri (A nasce da B che nasce da A) e dalla profondita'.
 */
import { useState } from 'react';
import type { Condizione, Evento, Farmaco, Impegno } from '@quadro/shared';
import { TIPI_EVENTO, corto } from './comuni';
import type { Comuni } from './Quadro';
import type { Dati } from './dati';

type Percorso = { radice: Evento; membri: { ev: Evento; liv: number }[]; attesa: Impegno[]; cond: Condizione[]; ter: { f: Farmaco; tipo: 'avvio' | 'variazione'; testo: string }[]; dal: string; al: string };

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
        const ultimo = p.membri.at(-1)!.ev;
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
                <div className="perc-linea">
                  {p.membri.map(({ ev }) => {
                    const n = d.misure.filter((m) => m.evento_id === ev.id).length;
                    const docs = d.documenti.filter((x) => x.evento_id === ev.id).length;
                    const t = TIPI_EVENTO[ev.tipo];
                    return (
                      <div key={ev.id} className="perc-nodo" style={{ ['--c' as string]: t?.colore }}>
                        <div className="q">{corto(ev.data)} · {t?.eti}</div>
                        <button className="t" onClick={() => vai('storia', ev.id)}>{ev.tit}</button>
                        <small>{[ev.dove, n ? `📊 ${n} valori` : '', docs ? `📎 ${docs}` : ''].filter(Boolean).join('  ·  ')}</small>
                      </div>
                    );
                  })}
                  {p.attesa.map((s) => (
                    <div key={s.id} className="perc-nodo attesa" style={{ ['--c' as string]: 'var(--terapia)' }}>
                      <div className="q" style={{ color: 'var(--terapia)', fontWeight: 600 }}>{s.data ? corto(s.data) : `da fissare${s.entro ? ` · entro ${corto(s.entro)}` : ''}`}</div>
                      <button className="t" onClick={() => vai('agenda', s.id)}>{s.tit}</button>
                      {s.dove && <small>{s.dove}</small>}
                    </div>
                  ))}
                  {puoScrivere && (
                    <div className="perc-nodo attesa">
                      <button className="mini" onClick={() => nuovo(`agenda:da:${ultimo.id}`)}>+ programma il prossimo passo</button>
                    </div>
                  )}
                </div>
                {p.ter.length > 0 && <>
                  <div className="perc-sez">💊 Terapie decise in questo percorso</div>
                  {p.ter.map((t, i) => <button key={i} className="perc-chip" onClick={() => vai('cure', t.f.id)}><b>{t.f.nome}</b><span style={{ color: 'var(--ink-3)' }}>{t.tipo} · {t.testo}</span></button>)}
                </>}
                {p.cond.length > 0 && <>
                  <div className="perc-sez">⚕ Condizioni emerse</div>
                  {p.cond.map((c) => <button key={c.id} className="perc-chip" onClick={() => modifica('condizioni', c.id)}>{c.nome}</button>)}
                </>}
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
