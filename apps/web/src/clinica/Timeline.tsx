/*
 * Timeline della Storia, in due viste:
 * - «Filo del tempo» (telefono): in arrivo, la barra «oggi», poi il passato diviso per mese, a schede.
 * - «Corsie per area» (schermo largo): una corsia per area, il tempo da sinistra a destra,
 *   visite ed esami come pillole, terapie come bande; a destra della linea «oggi» cio' che deve venire.
 * Ogni voce apre il dettaglio nel foglio sopra la pagina (vai('storia'|'agenda', id)).
 */
import { useEffect, useRef, useState } from 'react';
import type { Evento, Impegno } from '@quadro/shared';
import { TIPI_EVENTO, corto, fraQuanto, gg, giorno, oggiIso } from './comuni';
import type { Comuni } from './Quadro';
import { prossimaMossa } from './Passaggi';
import { Data } from './Telefono';

const mese = (d: string) => giorno(d)!.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
const Maiusc = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/* ------------------------------------------------------------------ filo */
export function Filo({ c, area }: { c: Comuni; area: string }) {
  const { d, vai } = c;
  const [tutto, setTutto] = useState(false);
  const ok = (x: { aree: string[] }) => area === 'tutte' || x.aree.includes(area);
  const arrivo = d.agenda.filter((s) => !s.fatto && s.data && gg(s.data) >= 0 && ok(s)).sort((a, b) => (a.data! < b.data! ? -1 : 1));
  const passati = d.eventi.filter((e) => ok(e) && gg(e.data) <= 0).sort((a, b) => (a.data < b.data ? 1 : -1));
  const visibili = tutto ? passati : passati.filter((e) => gg(e.data) >= -365);
  const mesi: [string, Evento[]][] = [];
  for (const e of visibili) { const m = mese(e.data); if (mesi.at(-1)?.[0] === m) mesi.at(-1)![1].push(e); else mesi.push([m, [e]]); }
  const [primo, ...altri] = arrivo;
  const oggi = new Date().toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });

  return (
    <div className="filo-t">
      {primo && <div className="fiume fut">
        <div className="fmese"><b>In arrivo</b><em>{arrivo.length} {arrivo.length === 1 ? 'appuntamento' : 'appuntamenti'}</em></div>
        <SchedaImpegno s={primo} c={c} />
        {altri.length > 0 && <div className="fpila">
          {altri.slice(0, 4).map((s) => (
            <button key={s.id} className="fmini" onClick={() => vai('agenda', s.id)}>
              <span className="q">{corto(s.data)} · {TIPI_EVENTO[s.tipo]?.eti.toLowerCase() ?? 'impegno'}</span><b>{s.tit}</b>
            </button>
          ))}
          {altri.length > 4 && <button className="fmini piu" onClick={() => vai('agenda')}>+{altri.length - 4} in agenda</button>}
        </div>}
      </div>}
      <div className="foggi"><span>Oggi · {oggi}</span><i /></div>
      <div className="fiume">
        {!visibili.length && <p className="empty">Niente nell'ultimo anno{area !== 'tutte' ? ' per quest\'area' : ''}.</p>}
        {mesi.map(([m, evs]) => (
          <div key={m}>
            <div className="fmese"><b>{Maiusc(m)}</b><em>{evs.length} {evs.length === 1 ? 'evento' : 'eventi'}</em></div>
            {evs.map((e) => <SchedaEvento key={e.id} e={e} c={c} />)}
          </div>
        ))}
        {!tutto && passati.length > visibili.length && <button className="mini" style={{ margin: '14px 0 0' }} onClick={() => setTutto(true)}>mostra anche il resto ({passati.length - visibili.length} più vecchi)</button>}
      </div>
    </div>
  );
}

/** Il filo sul telefono: righe con la data a sinistra, il colore del tipo sulla barra, area e allegati in piccolo. */
export function FiloTelefono({ c, area, senzaArrivo = false }: { c: Comuni; area: string; senzaArrivo?: boolean }) {
  const { d, aree, vai } = c;
  const [tutto, setTutto] = useState(false);
  const ok = (x: { aree: string[] }) => area === 'tutte' || x.aree.includes(area);
  const arrivo = d.agenda.filter((s) => !s.fatto && s.data && gg(s.data) >= 0 && ok(s)).sort((a, b) => (a.data! < b.data! ? -1 : 1));
  const passati = d.eventi.filter((e) => ok(e) && gg(e.data) <= 0).sort((a, b) => (a.data < b.data ? 1 : -1));
  const visibili = tutto ? passati : passati.filter((e) => gg(e.data) >= -365);
  const mesi: [string, Evento[]][] = [];
  for (const e of visibili) { const m = mese(e.data); if (mesi.at(-1)?.[0] === m) mesi.at(-1)![1].push(e); else mesi.push([m, [e]]); }
  const piccolo = (x: { aree: string[] }, extra: (string | false)[]) => [x.aree[0] ? `${aree.icona(x.aree[0])} ${aree.nome(x.aree[0])}` : '', ...extra].filter(Boolean).join(' · ');
  return (
    <div className="tf">
      {!senzaArrivo && arrivo.length > 0 && <section>
        <div className="tf-sez"><span className="tf-lab">In arrivo · {arrivo.length}</span></div>
        {arrivo.slice(0, 5).map((s) => {
          const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.nota!;
          return (
            <button type="button" key={s.id} className="tf-riga tf-fut" style={{ ['--c' as string]: t.colore }} onClick={() => vai('agenda', s.id)}>
              <Data iso={s.data!} /><span className="tf-t"><b>{s.tit}</b><small>{t.eti}{s.ora && ` · ${s.ora}`}{s.dove && ` · ${s.dove}`} · {fraQuanto(s.data)}</small>
                {(() => { const m = prossimaMossa(s); return m && m.p.chiave !== 'fatto' ? <em>manca: {m.p.chiave === 'altro' ? m.p.etichetta : m.p.chiave}</em> : null; })()}</span>
              <span className="tf-vai" aria-hidden="true">›</span>
            </button>
          );
        })}
        {arrivo.length > 5 && <button type="button" className="tf-riga tf-fatti" onClick={() => vai('agenda')}><span className="tf-t"><b>altri {arrivo.length - 5} in agenda</b></span><span className="tf-vai">›</span></button>}
      </section>}
      {!visibili.length && <p className="empty">Niente nell'ultimo anno{area !== 'tutte' ? ' per quest\'area' : ''}.</p>}
      {mesi.map(([m, evs]) => (
        <section key={m}>
          <div className="tf-sez"><span className="tf-lab">{m} · {evs.length}</span></div>
          {evs.map((e) => {
            const t = TIPI_EVENTO[e.tipo] ?? TIPI_EVENTO.nota!;
            const valori = d.misure.filter((x) => x.evento_id === e.id).length;
            const docs = d.documenti.filter((x) => x.evento_id === e.id).length;
            return (
              <button type="button" key={e.id} className="tf-riga" style={{ ['--c' as string]: t.colore }} onClick={() => vai('storia', e.id)}>
                <Data iso={e.data} />
                <span className="tf-t"><b>{e.tit || t.eti}</b><small>{[t.eti, e.dove, valori > 0 && `${valori} ${valori === 1 ? 'valore' : 'valori'}`].filter(Boolean).join(' · ')}</small>
                  {(e.aree.length > 0 || docs > 0) && <em>{piccolo(e, [docs > 0 && `📎 ${docs}`])}</em>}</span>
                <span className="tf-vai" aria-hidden="true">›</span>
              </button>
            );
          })}
        </section>
      ))}
      {!tutto && passati.length > visibili.length && <button type="button" className="tf-riga tf-fatti" onClick={() => setTutto(true)}><span className="tf-t"><b>Mostra anche i {passati.length - visibili.length} più vecchi</b></span><span className="tf-vai">›</span></button>}
    </div>
  );
}

function SchedaEvento({ e, c }: { e: Evento; c: Comuni }) {
  const { d, aree, vai } = c;
  const t = TIPI_EVENTO[e.tipo] ?? TIPI_EVENTO.nota!;
  const valori = d.misure.filter((m) => m.evento_id === e.id).length;
  const docs = d.documenti.filter((x) => x.evento_id === e.id).length;
  return (
    <button className="fev" onClick={() => vai('storia', e.id)}>
      <span className="fnodo" style={{ background: t.colore }} aria-hidden="true">{t.icona}</span>
      <span className="q"><span className="tp" style={{ color: t.colore }}>{t.eti}</span>{corto(e.data)}{e.dove && ` · ${e.dove}`}</span>
      <b>{e.tit || t.eti}</b>
      {(e.aree.length > 0 || valori > 0 || docs > 0) && <span className="fchips">
        {e.aree.slice(0, 2).map((a) => <span key={a} className="fchip a" style={{ ['--c' as string]: aree.colore(a) }}>{aree.icona(a)} {aree.nome(a)}</span>)}
        {valori > 0 && <span className="fchip">📊 {valori} valori</span>}
        {docs > 0 && <span className="fchip">📎 {docs} {docs === 1 ? 'documento' : 'documenti'}</span>}
      </span>}
    </button>
  );
}

function SchedaImpegno({ s, c }: { s: Impegno; c: Comuni }) {
  const { aree, vai } = c;
  const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.nota!;
  const m = prossimaMossa(s);
  return (
    <button className="fev fut" onClick={() => vai('agenda', s.id)} style={{ ['--t' as string]: t.colore }}>
      <span className="fnodo" aria-hidden="true">{t.icona}</span>
      <span className="q"><span className="tp" style={{ color: t.colore }}>{t.eti}</span>{corto(s.data)}{s.ora && ` · ore ${s.ora}`} · {fraQuanto(s.data)}</span>
      <b>{s.tit}</b>
      {(s.dove || s.porta) && <span className="s">{[s.dove, s.porta && `porta: ${s.porta}`].filter(Boolean).join(' · ')}</span>}
      <span className="fchips">
        {s.aree.slice(0, 1).map((a) => <span key={a} className="fchip a" style={{ ['--c' as string]: aree.colore(a) }}>{aree.icona(a)} {aree.nome(a)}</span>)}
        {m && m.p.chiave !== 'fatto' && <span className="fchip">⏳ manca: {m.p.chiave === 'altro' ? m.p.etichetta : m.p.chiave}</span>}
      </span>
    </button>
  );
}

/* ---------------------------------------------------------------- corsie */
const MAX_RIGHE = 3;
type Pillola = { id: string; fut: boolean; x: number; w: number; tit: string; col: string; riga: number; dove: 'storia' | 'agenda'; data: string };

export function Corsie({ c, area, anno }: { c: Comuni; area: string; anno: boolean }) {
  const { d, aree, vai } = c;
  // si parte guardando «oggi»: il passato a sinistra, cio' che viene a destra (hook prima di ogni uscita)
  const tela = useRef<HTMLDivElement>(null);
  const xoRif = useRef(0);
  const [elenco, setElenco] = useState<string | null>(null);
  useEffect(() => { const f = requestAnimationFrame(() => { const t = tela.current; if (t) t.scrollLeft = Math.max(0, xoRif.current - t.clientWidth * 0.4); }); return () => cancelAnimationFrame(f); }, [area, anno]);
  const ok = (x: { aree: string[] }) => area === 'tutte' || x.aree.includes(area);
  const evs = d.eventi.filter((e) => ok(e) && !Number.isNaN(gg(e.data)) && (!anno || gg(e.data) >= -365));
  const fut = d.agenda.filter((s) => !s.fatto && s.data && gg(s.data) >= 0 && ok(s));
  const date = [...evs.map((e) => e.data), ...fut.map((s) => s.data!), oggiIso()].sort();
  if (date.length < 2) return <p className="empty">Niente da mostrare.</p>;
  const g0 = gg(date[0]!) - 10, g1 = Math.max(gg(date.at(-1)!), 60) + 20;
  const W = Math.max(860, Math.round(((g1 - g0) / 30) * 72));
  /* 13/12/2026: il nome dell'area sta in una riga sopra la corsia (fermo a sinistra), così sul telefono
     le pillole hanno tutta la larghezza e niente esce dai bordi */
  const X0 = 14;
  const SU = 38;
  const px = (data: string) => X0 + ((gg(data) - g0) / (g1 - g0)) * (W - X0 - 20);

  // corsie: la prima area di ogni voce (così nessuna compare due volte); senza area in fondo
  /* con un'area scelta, una corsia sola: tutto ciò che la riguarda (anche se la sua prima area è un'altra) */
  const chiave = (x: { aree: string[] }) => (area !== 'tutte' ? area : x.aree[0] ?? '');
  const ids = [...new Set([...evs, ...fut].map(chiave))];
  const conta = (k: string) => evs.filter((e) => chiave(e) === k).length + fut.filter((s) => chiave(s) === k).length;
  ids.sort((a, b) => (a === '' ? 1 : b === '' ? -1 : conta(b) - conta(a)));

  const corsie = ids.map((k) => {
    const pill: Pillola[] = [
      ...evs.filter((e) => chiave(e) === k).map((e) => ({ id: e.id, fut: false, data: e.data, tit: e.tit || TIPI_EVENTO[e.tipo]?.eti || 'Evento', col: TIPI_EVENTO[e.tipo]?.colore ?? 'var(--nota)', dove: 'storia' as const })),
      ...fut.filter((s) => chiave(s) === k).map((s) => ({ id: s.id, fut: true, data: s.data!, tit: s.tit, col: TIPI_EVENTO[s.tipo]?.colore ?? 'var(--terapia)', dove: 'agenda' as const })),
    ].sort((a, b) => (a.data < b.data ? -1 : 1)).map((p) => {
      const t = p.tit.length > 20 ? `${p.tit.slice(0, 19)}…` : p.tit;
      const w = Math.round(t.length * 6.6 + 30);
      return { ...p, tit: t, x: Math.min(px(p.data), W - w - 12), w, riga: 0 };
    });
    // al massimo MAX_RIGHE righe di pillole: cio' che non ci sta si raccoglie in un «+N» per mese,
    // nel punto giusto del tempo; toccandolo si apre l'elenco di quel mese per quest'area
    const fine: number[] = [];
    const fuori: Pillola[] = [];
    for (const p of pill) {
      let r = fine.findIndex((f) => p.x > f + 6);
      if (r < 0 && fine.length < MAX_RIGHE) { r = fine.length; fine.push(0); }
      if (r < 0) { fuori.push(p); continue; }
      fine[r] = p.x + p.w; p.riga = r;
    }
    const gruppi = new Map<string, Pillola[]>();
    for (const p of fuori) gruppi.set(p.data.slice(0, 7), [...(gruppi.get(p.data.slice(0, 7)) ?? []), p]);
    // un «+N» per mese, mai sovrapposti: se due mesi vicini si toccano, il secondo scivola a destra
    let fineChip = 0;
    const piu = [...gruppi].sort(([a], [b]) => (a < b ? -1 : 1)).map(([m, extra]) => {
      const x = Math.min(Math.max(px(`${m}-01`), X0, fineChip + 6), W - 90);
      fineChip = x + 78;
      return { m, x, extra, tutti: pill.filter((p) => p.data.startsWith(m)) };
    });
    const terapie = d.farmaci.filter((f) => f.dal && (f.aree[0] ?? '') === k).map((f) => {
      const fino = f.sospeso?.data || f.fine || null;
      const a = Math.max(px(f.dal), X0), b = fino ? Math.min(px(fino), W - 20) : W - 20;
      return { id: f.id, a, b, nome: f.nome };
    }).filter((t) => t.b > t.a);
    return { k, pill: pill.filter((p) => !fuori.includes(p)), righe: Math.max(1, fine.length) + (piu.length ? 1 : 0), piu, terapie };
  });

  // mesi sull'asse
  const mesi: { x: number; eti: string }[] = [];
  const inizio = giorno(date[0]!)!;
  for (let m = new Date(inizio.getFullYear(), inizio.getMonth() + 1, 1); gg(m.toISOString().slice(0, 10)) <= g1; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
    const iso = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-01`;
    mesi.push({ x: px(iso), eti: m.toLocaleDateString('it-IT', { month: 'short' }) + (m.getMonth() === 0 ? ` ${m.getFullYear()}` : '') });
  }
  const xo = px(oggiIso());
  xoRif.current = xo;
  return (
    <div className="corsie-tela" ref={tela}>
      <div className="corsie" style={{ width: W }}>
        <div className="corsie-asse">
          {mesi.map((m) => <span key={m.x} style={{ left: m.x }}>{m.eti}</span>)}
          <span className="oggi" style={{ left: xo }}>oggi</span>
        </div>
        <div className="corsie-oggi" style={{ left: xo }} />
        {mesi.map((m) => <div key={'g' + m.x} className="corsie-griglia" style={{ left: m.x }} />)}
        {corsie.map((cs) => {
          const h = SU + 8 + cs.righe * 30 + (cs.terapie.length ? cs.terapie.length * 16 + 6 : 0);
          const col = cs.k ? aree.colore(cs.k) : 'var(--nota)';
          return (
            <div key={cs.k || 'senza'} className="corsia" style={{ height: h, ['--c' as string]: col }}>
              <div className="corsia-testa"><div className="corsia-nome"><span>{cs.k ? aree.icona(cs.k) : '•'}</span><b>{cs.k ? aree.nome(cs.k).split(',')[0] : 'Senza area'}</b><small>{conta(cs.k)}</small></div></div>
              {cs.pill.map((p) => (
                <button key={p.id} className={`pill${p.fut ? ' fut' : ''}`} title={`${corto(p.data)} · ${p.tit}`}
                  style={{ left: p.x, top: SU + p.riga * 30, ['--p' as string]: p.col }} onClick={() => vai(p.dove, p.id)}>
                  <i />{p.tit}
                </button>
              ))}
              {cs.piu.map((g) => (
                <button key={g.m} className="pill piu" style={{ left: g.x, top: SU + MAX_RIGHE * 30 }} aria-expanded={elenco === cs.k + g.m}
                  onClick={() => setElenco(elenco === cs.k + g.m ? null : cs.k + g.m)}>+{g.extra.length} · {giorno(`${g.m}-01`)!.toLocaleDateString('it-IT', { month: 'short' })}</button>
              ))}
              {cs.piu.filter((g) => elenco === cs.k + g.m).map((g) => (
                <div key={'e' + g.m} className="corsia-elenco" style={{ left: Math.min(g.x, W - 270), top: SU + MAX_RIGHE * 30 + 28 }} role="dialog" aria-label="Elenco del mese">
                  <div className="ce-testa"><b>{giorno(`${g.m}-01`)!.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })}</b><button className="icon" onClick={() => setElenco(null)}>✕</button></div>
                  {g.tutti.map((p) => (
                    <button key={p.id} className="ce-voce" onClick={() => { setElenco(null); vai(p.dove, p.id); }}>
                      <i style={{ background: p.fut ? 'transparent' : p.col, borderColor: p.col }} /><span>{corto(p.data)}</span><b>{p.tit}</b>
                    </button>
                  ))}
                </div>
              ))}
              {cs.terapie.map((t, i) => (
                <button key={t.id} className="corsia-terapia" style={{ left: t.a, width: t.b - t.a, top: SU + 4 + cs.righe * 30 + i * 16 }} onClick={() => vai('cure', t.id)} title={t.nome}><span className="ct-nome">💊 {t.nome}</span></button>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
