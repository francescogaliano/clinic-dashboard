/*
 * Percorsi di cura (vecchia app: _percorsi, vistaPercorsi): ogni percorso parte
 * da un evento senza origine e raccoglie cio' che ne e' derivato tramite
 * «nasce da», piu' gli impegni prescritti, le condizioni emerse e le terapie
 * avviate. Protetto dai giri (A nasce da B che nasce da A) e dalla profondita'.
 */
import { useState, type ReactNode } from 'react';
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

export function Percorsi({ d, vai, modifica, nuovo, puoScrivere }: Comuni) {
  const [aperto, setAperto] = useState<string | null>(null);
  const ps = percorsi(d);
  const multi = ps.filter((p) => p.membri.length > 1 || p.attesa.length || p.ter.length);
  const soli = ps.filter((p) => !multi.includes(p));
  const titoletto = (t: string, extra?: ReactNode) => (
    <p style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.05em', color: 'var(--ink-3)', margin: '10px 0 4px', display: 'flex', alignItems: 'center', gap: 8 }}><span>{t}</span>{extra}</p>
  );
  return (
    <>
      <p style={{ fontSize: 12.5, color: 'var(--ink-3)', margin: '0 0 10px' }}>Ogni percorso parte da una visita e raccoglie ciò che ne è derivato. Si costruisce dal campo «nasce da» degli eventi e degli impegni.</p>
      {!multi.length && <p className="empty">Nessun percorso ancora collegato. Apri un referto e imposta «nasce da», oppure prescrivi un impegno da una visita.</p>}
      {multi.map((p) => {
        const ap = aperto === p.radice.id;
        const col = TIPI_EVENTO[p.radice.tipo]?.colore ?? 'var(--ink-3)';
        return (
          <div key={p.radice.id} className="box" style={{ padding: 0, overflow: 'hidden', marginBottom: 10, borderLeft: `3px solid ${col}` }}>
            <button onClick={() => setAperto(ap ? null : p.radice.id)} aria-expanded={ap} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 14px', width: '100%', textAlign: 'left' }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <b style={{ fontSize: 14, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.radice.tit}</b>
                <small style={{ color: 'var(--ink-3)', fontSize: 11.5 }}>
                  {corto(p.dal)}{p.al && p.al !== p.dal && ` → ${corto(p.al)}`} · {p.membri.length} event{p.membri.length === 1 ? 'o' : 'i'}
                  {p.attesa.length > 0 && ` · ${p.attesa.length} in attesa`}{p.cond.length > 0 && ` · ${p.cond.length} condizion${p.cond.length === 1 ? 'e' : 'i'}`}
                  {p.ter.length > 0 && ` · ${p.ter.length} terapi${p.ter.length === 1 ? 'a' : 'e'}`}</small>
              </span>
              <span style={{ fontSize: 11, color: 'var(--ink-3)' }}>{ap ? '▲' : '▼'}</span>
            </button>
            {ap && (
              <div style={{ padding: '0 14px 12px' }}>
                {p.membri.map(({ ev, liv }) => {
                  const n = d.misure.filter((m) => m.evento_id === ev.id).length;
                  return (
                    <div key={ev.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '5px 0', paddingLeft: liv * 16 }}>
                      {liv > 0 && <span style={{ color: 'var(--ink-3)', fontSize: 12 }}>└</span>}
                      <span style={{ width: 8, height: 8, borderRadius: '50%', background: TIPI_EVENTO[ev.tipo]?.colore, flex: 'none', marginTop: 5 }} />
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <button className="icon" onClick={() => vai('storia', ev.id)} style={{ fontSize: 13, textAlign: 'left', textDecoration: 'underline' }}>{ev.tit}</button>
                        <small style={{ display: 'block', color: 'var(--ink-3)', fontSize: 11 }}>{corto(ev.data)}{n > 0 && ` · ${n} valori`}{ev.dove && ` · ${ev.dove}`}</small>
                      </span>
                    </div>
                  );
                })}
                {titoletto('⏳ in attesa', puoScrivere && <button className="icon" onClick={() => nuovo(`agenda:da:${p.membri.at(-1)!.ev.id}`)} style={{ fontSize: 11, color: 'var(--acc)', textTransform: 'none', letterSpacing: 0, fontWeight: 400 }}>+ programma</button>)}
                {p.attesa.length ? p.attesa.map((s) => (
                  <div key={s.id} style={{ padding: '3px 0 3px 16px', fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <button className="icon" onClick={() => vai('agenda', s.id)} style={{ fontSize: 12.5, textAlign: 'left' }}>{s.tit}</button>
                    <span style={{ color: 'var(--ink-3)', fontSize: 11 }}>{s.data ? corto(s.data) : `da fissare${s.entro ? `, entro ${corto(s.entro)}` : ''}`}</span>
                    {puoScrivere && <button className="icon" onClick={() => modifica('agenda', s.id)} style={{ fontSize: 11, color: 'var(--ink-3)' }} title="modifica">✏</button>}
                  </div>
                )) : <p style={{ paddingLeft: 16, fontSize: 12, color: 'var(--ink-3)', margin: 0 }}>Nessun impegno in attesa.</p>}
                {p.ter.length > 0 && <>{titoletto('💊 terapia')}{p.ter.map((t, i) => (
                  <div key={i} style={{ padding: '3px 0 3px 16px', fontSize: 12.5 }}>
                    <button className="icon" onClick={() => vai('cure', t.f.id)} style={{ fontSize: 12.5, textAlign: 'left' }}>{t.f.nome}</button>
                    <span style={{ color: 'var(--ink-3)', fontSize: 11 }}> · {t.tipo}: {t.testo}</span>
                  </div>))}</>}
                {p.cond.length > 0 && <>{titoletto('⚕ condizioni emerse')}<div style={{ paddingLeft: 16, display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {p.cond.map((c) => <button key={c.id} className="tag" style={{ cursor: 'pointer' }} onClick={() => modifica('condizioni', c.id)}>{c.nome}</button>)}</div></>}
              </div>
            )}
          </div>
        );
      })}
      {soli.length > 0 && <>
        <p className="lead" style={{ marginTop: 18 }}>Eventi non collegati ({soli.length})</p>
        <p style={{ fontSize: 12, color: 'var(--ink-3)', margin: '0 0 8px' }}>Apri un referto e imposta «nasce da» per inserirlo in un percorso.</p>
        <div className="box" style={{ padding: 0, overflow: 'hidden' }}>
          {soli.map((p) => (
            <div key={p.radice.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px', borderTop: '1px solid var(--line-soft)' }}>
              <span style={{ fontSize: 11.5, color: 'var(--ink-3)', minWidth: 74 }}>{corto(p.radice.data)}</span>
              <button className="icon" onClick={() => puoScrivere ? modifica('eventi', p.radice.id) : vai('storia', p.radice.id)} style={{ flex: 1, minWidth: 0, fontSize: 13, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.radice.tit}</button>
            </div>
          ))}
        </div>
      </>}
    </>
  );
}
