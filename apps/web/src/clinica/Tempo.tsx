/*
 * Le cure nel tempo (14/12/2026, mockup Cu1–Cu4): una barra per medicina sui mesi, con la stessa scala per tutte.
 * La dose di prima è più chiara, quella di adesso piena, un cambio programmato tratteggiato, la fine segnata,
 * una linea per oggi. Solo date scritte: nessun calcolo clinico (regola 5).
 */
import type { Farmaco } from '@quadro/shared';
import { corto, oggiIso } from './comuni';
import { faseIl } from './scorte';

const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** La finestra: dal primo del mese di 5 mesi fa a fine del mese fra 2 mesi. */
export function finestra(oggi = oggiIso()) {
  const o = new Date(`${oggi}T12:00:00`);
  const da = new Date(o.getFullYear(), o.getMonth() - 5, 1, 12);
  const a = new Date(o.getFullYear(), o.getMonth() + 3, 0, 12);
  return { da: iso(da), a: iso(a), oggi };
}
type Finestra = ReturnType<typeof finestra>;
const pos = (w: Finestra, g: string) => {
  const t0 = +new Date(`${w.da}T12:00:00`), t1 = +new Date(`${w.a}T12:00:00`), t = +new Date(`${g}T12:00:00`);
  return Math.max(0, Math.min(100, ((t - t0) / (t1 - t0)) * 100));
};

export function Asse({ w }: { w: Finestra }) {
  const mesi: { g: string; t: string }[] = [];
  const d = new Date(`${w.da}T12:00:00`);
  while (iso(d) <= w.a) { mesi.push({ g: iso(d), t: MESI[d.getMonth()]! }); d.setMonth(d.getMonth() + 1); }
  const po = pos(w, w.oggi);
  return (
    <div className="ct-asse" aria-hidden="true">
      {mesi.filter((m) => Math.abs(pos(w, m.g) - po) > 8 && pos(w, m.g) < 96).map((m) => <small key={m.g} style={{ left: `${pos(w, m.g)}%` }}>{m.t}</small>)}
      <small className="oggi" style={{ left: `${po}%` }}>oggi</small>
    </div>
  );
}

/** I tratti di una medicina: ognuno con la sua dose, dall'inizio (o dal primo cambio) alla fine o a oggi in poi. */
export function tratti(f: Farmaco, w: Finestra) {
  const fasi = [...f.fasi].sort((x, y) => (x.dal < y.dal ? -1 : 1));
  const inizio = f.dal || fasi[0]?.dal || w.da;
  const fine = f.sospeso?.data || f.fine || '';
  const punti = [...(f.dose.trim() || !fasi.length || (fasi[0] && fasi[0].dal > inizio) ? [{ id: 'inizio', dal: inizio, dose: f.dose, sospesa: false }] : []),
    ...fasi.map((x) => ({ id: x.id, dal: x.dal, dose: x.dose, sospesa: x.sospesa }))];
  const ora = faseIl(f, w.oggi);
  const adesso = ora?.id ?? 'inizio';
  return punti.map((p, i) => {
    const dopo = punti[i + 1]?.dal ?? (fine || w.a);
    const stato = p.dal > w.oggi ? 'poi' : p.id === adesso && (!fine || fine >= w.oggi) ? 'adesso' : 'prima';
    return { ...p, al: fine && fine < dopo ? fine : dopo, stato: p.sospesa ? 'pausa' : stato };
  }).filter((t) => t.al >= w.da && t.dal <= w.a);
}

export function BarraCura({ f, w, etichette = true }: { f: Farmaco; w: Finestra; etichette?: boolean }) {
  const ts = tratti(f, w);
  const fine = f.sospeso?.data || f.fine || '';
  const finita = Boolean(f.sospeso) || (fine !== '' && fine < w.oggi);
  const titolo = ts.map((t) => `${t.dal ? `dal ${corto(t.dal)}` : ''}: ${t.dose || '—'}`).join(' · ');
  return (
    <div className={`ct-barra${finita ? ' finita' : ''}`} role="img" aria-label={`${f.nome} nel tempo: ${titolo}${fine ? `; fine ${corto(fine)}` : ''}`}>
      {ts.map((t) => { const l = pos(w, t.dal < w.da ? w.da : t.dal), r = pos(w, t.al); return (
        <span key={t.id} className={`ct-t ${t.stato}`} style={{ left: `${l}%`, width: `${Math.max(0.8, r - l)}%` }}>
          {etichette && (t.stato === 'adesso' || t.stato === 'poi') && r - l > 14 && t.dose && <small>{t.stato === 'poi' ? `${t.dose} dal ${corto(t.dal).slice(0, 5)}` : t.dose}</small>}
        </span>); })}
      {fine && fine >= w.da && fine <= w.a && <b className="ct-fine" style={{ left: `${pos(w, fine)}%` }} title={`fine ${corto(fine)}`} />}
      <i className="ct-oggi" style={{ left: `${pos(w, w.oggi)}%` }} />
    </div>
  );
}
