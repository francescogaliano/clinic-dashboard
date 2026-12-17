/*
 * Il diario: le cose «singole» che non sono passi di un percorso — episodi e sintomi (una crisi, una
 * caduta), cambi di terapia (inizio, sospensione). Non dipendono da un passo: stanno su un binario
 * sottile, parallelo alla linea, alla loro data. Entrano in un percorso se hanno la stessa area;
 * altrimenti finiscono nel riquadro «Diario». Si contano e si mettono in ordine: nessun giudizio
 * (regola 5).
 */
import { icoCura } from './scorte';
import type { Comuni } from './Quadro';
import type { Dati } from './dati';
import { percorsi, percorsoDi, type Percorso } from './Percorsi';
import { TIPI_EVENTO, corto, gg, oggiIso, isoLocale, cortoEv } from './comuni';
import { useState, type CSSProperties } from 'react';
import type { Evento } from '@quadro/shared';
import { coseASe } from './Cammino';
import { FoglioFaParte, applicaParte } from './FaParte';

export type Voce = { k: string; data: string; ico: string; tit: string; tipo: 'episodio' | 'terapia'; vai: () => void };

/** Le voci del diario di tutta la persona, ciascuna con la sua area principale. */
function tutte(d: Dati, c: Comuni): (Voce & { area: string | null; fid?: string })[] {
  const nei = percorsoDi(percorsi(d));
  const ep = d.eventi.filter((e) => { const q = nei.get(e.id); return e.tipo === 'nota' && !(q && q.membri.length > 1); })
    .map((e) => ({ k: 'e' + e.id, data: e.data, ico: '⚡', tit: e.tit, tipo: 'episodio' as const, area: e.aree[0] ?? null, vai: () => c.vai('storia', e.id) }));
  const ter = d.farmaci.flatMap((f) => [
    ...(f.dal ? [{ k: 'fi' + f.id, data: f.dal, ico: icoCura(f), tit: `Inizia ${f.nome}`, tipo: 'terapia' as const, area: f.aree[0] ?? null, fid: f.id, vai: () => c.vai('farmaco', f.id) }] : []),
    ...(f.sospeso?.data ? [{ k: 'fs' + f.id, data: f.sospeso.data, ico: icoCura(f), tit: `Sospeso ${f.nome}`, tipo: 'terapia' as const, area: f.aree[0] ?? null, fid: f.id, vai: () => c.vai('farmaco', f.id) }] : []),
  ]);
  return [...ep, ...ter].filter((v) => /^\d{4}-\d{2}-\d{2}/.test(v.data) && v.data <= oggiIso()).sort((a, b) => (a.data < b.data ? -1 : 1));
}

/** Il diario di un percorso: le voci con la stessa area, dall'inizio del percorso a oggi. */
export function diarioDi(p: Percorso, c: Comuni): Voce[] {
  const area = p.radice.aree[0];
  if (!area) return [];
  /* le terapie solo se sono di questo percorso: prescritte in un suo passo, o per una diagnosi nata qui (prova caregiver A29) */
  const passi = new Set(p.membri.map((m) => m.ev.id));
  const sue = new Set(c.d.farmaci.filter((f) => (f.origine_id && passi.has(f.origine_id)) || f.fasi.some((x) => x.origine_id && passi.has(x.origine_id))
    || (f.condizione_id && c.d.condizioni.some((x) => x.id === f.condizione_id && x.origine_id && passi.has(x.origine_id)))).map((f) => f.id));
  return tutte(c.d, c).filter((v) => (v.tipo === 'terapia' ? Boolean(v.fid && sue.has(v.fid)) : v.area === area) && v.data >= p.dal);
}

/** Le voci che non vanno con nessun percorso aperto: il riquadro «Diario». */
export function diarioSciolto(aperti: Percorso[], c: Comuni): Voce[] {
  const aree = new Set(aperti.map((p) => p.radice.aree[0]).filter(Boolean));
  const da = isoLocale(new Date(Date.now() - 92 * 86400000));
  return tutte(c.d, c).filter((v) => !(v.area && aree.has(v.area)) && v.data >= da);
}

/** Riassunto in una riga: quanti episodi e cambi di terapia, e l'ultimo. */
export function riassunto(v: Voce[]): { ep: number; ter: number; ultimo: Voce | undefined } {
  return { ep: v.filter((x) => x.tipo === 'episodio').length, ter: v.filter((x) => x.tipo === 'terapia').length, ultimo: v.at(-1) };
}

/** Il binario sottile, nel tempo vero da `dal` a oggi: un segno per voce. Tocco = apre la voce. */
export function Binario({ voci, dal, fino }: { voci: Voce[]; dal: string; fino?: string }) {
  const t0 = Date.parse(dal), t1 = Date.parse(fino ?? oggiIso());
  const pos = (x: string) => (t1 <= t0 ? 100 : Math.min(100, Math.max(0, ((Date.parse(x) - t0) / (t1 - t0)) * 100)));
  return (
    <span className="dia-bin" aria-label={`Diario: ${voci.length} voci`}>
      {voci.map((v) => (
        <button key={v.k} type="button" className={`dia-s ${v.tipo}`} style={{ left: `${pos(v.data)}%` }} title={`${cortoEv(v)} · ${v.tit}`}
          aria-label={`${cortoEv(v)}: ${v.tit}`} onClick={(e) => { e.stopPropagation(); v.vai(); }}>{v.ico}</button>
      ))}
    </span>
  );
}

/** Il diario per esteso (nella pagina del percorso o nel pannello «Diario»): il binario nel tempo e l'elenco. */
export function DiarioElenco({ voci, dal, titolo = 'Diario' }: { voci: Voce[]; dal: string; titolo?: string }) {
  if (!voci.length) return null;
  const r = riassunto(voci);
  return (
    <section className="dia-sez">
      <div className="tf-sez"><span className="tf-lab">{titolo} · {[r.ep ? `${r.ep} ${r.ep === 1 ? 'episodio' : 'episodi'}` : null, r.ter ? `${r.ter} ${r.ter === 1 ? 'terapia' : 'terapie'}` : null].filter(Boolean).join(' · ')}</span></div>
      <div className="dia-asse"><Binario voci={voci} dal={dal} /><span className="dia-eti"><span>{corto(dal)}</span><span>oggi</span></span></div>
      {[...voci].reverse().map((v) => (
        <button type="button" key={v.k} className="tf-riga dia-v" onClick={v.vai}>
          <span className={`tf-ico dia-i ${v.tipo}`} aria-hidden="true">{v.ico}</span>
          <span className="tf-t"><b>{v.tit}</b><small>{v.tipo === 'episodio' ? 'episodio' : 'terapia'} · {cortoEv(v)}</small></span><span className="tf-vai" aria-hidden="true">›</span>
        </button>
      ))}
    </section>
  );
}

/** Il pannello «Diario»: cio' che non sta in nessun percorso aperto, ultimi 3 mesi. */
export function DiarioPagina({ c }: { c: Comuni }) {
  /* 13/12/2026: tutte le cose a sé, non solo gli ultimi 3 mesi; per mese, filtrabili per parte del corpo, ognuna con «collega» */
  const [area, setArea] = useState('');
  const [collega, setCollega] = useState<Evento | null>(null);
  const tutte = coseASe(c.d);
  const voci = area ? tutte.filter((e) => e.aree.includes(area)) : tutte;
  const aree = [...new Set(tutte.flatMap((e) => e.aree))];
  const mesi = [...new Set(voci.map((e) => e.data.slice(0, 7)))];
  const nomeMese = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
  if (!tutte.length) return <p className="empty">Nessuna cosa a sé: tutto sta in un percorso o in una diagnosi.</p>;
  return <div className="tf dia-ase">
    <p className="tf-nota" style={{ marginTop: 0 }}>Le cose che non stanno in un percorso o in una diagnosi. Niente si perde: ognuna si può collegare quando vuoi.</p>
    {aree.length > 1 && <div className="dia-filtro" role="group" aria-label="Parte del corpo">
      <button type="button" className={area ? undefined : 'on'} onClick={() => setArea('')}>tutte</button>
      {aree.map((a) => <button key={a} type="button" className={area === a ? 'on' : undefined} onClick={() => setArea(area === a ? '' : a)}>{c.aree.icona(a)} {c.aree.nome(a).split(',')[0]}</button>)}</div>}
    {mesi.map((m) => <section key={m}>
      <div className="tf-sez"><span className="tf-lab">{nomeMese(m)} · {voci.filter((e) => e.data.startsWith(m)).length}</span></div>
      {voci.filter((e) => e.data.startsWith(m)).map((e) => (
        <div key={e.id} className="tf-riga dia-voce" style={{ ['--c' as string]: TIPI_EVENTO[e.tipo]?.colore } as CSSProperties}>
          <button type="button" className="dia-apri" onClick={() => c.vai('storia', e.id)}>
            <span className="tf-ico" aria-hidden="true">{TIPI_EVENTO[e.tipo]?.icona}</span>
            <span className="tf-t"><b>{e.tit || TIPI_EVENTO[e.tipo]?.eti}</b><small>{[TIPI_EVENTO[e.tipo]?.eti.toLowerCase(), cortoEv(e), e.aree[0] ? `${c.aree.icona(e.aree[0])} ${c.aree.nome(e.aree[0]).split(',')[0]!.toLowerCase()}` : null].filter(Boolean).join(' · ')}</small></span></button>
          {c.puoScrivere && <button type="button" className="tf-link dia-collega" onClick={() => setCollega(e)}>collega</button>}
        </div>))}
    </section>)}
    {collega && <FoglioFaParte d={c.d} aree={c.aree} ctx={{ data: collega.data, aree: collega.aree, medico_id: collega.medico_id, escludi: collega.id }} senzaNuova={collega.tipo !== 'visita'} val="" titolo={`«${collega.tit}» fa parte di…`}
      chiudi={() => setCollega(null)} scegli={(k) => { const e = collega; setCollega(null); if (k && k !== 'se') void c.esegui(applicaParte(k, e, c.personaId, c.d)); }} />}
  </div>;
}
