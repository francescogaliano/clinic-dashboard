/*
 * Il diario: le cose «singole» che non sono passi di un percorso — episodi e sintomi (una crisi, una
 * caduta), cambi di terapia (inizio, sospensione). Non dipendono da un passo: stanno su un binario
 * sottile, parallelo alla linea, alla loro data. Entrano in un percorso se hanno la stessa area;
 * altrimenti finiscono nel riquadro «Diario». Si contano e si mettono in ordine: nessun giudizio
 * (regola 5).
 */
import type { Comuni } from './Quadro';
import type { Dati } from './dati';
import { percorsi, percorsoDi, type Percorso } from './Percorsi';
import { corto, gg, oggiIso } from './comuni';

export type Voce = { k: string; data: string; ico: string; tit: string; tipo: 'episodio' | 'terapia'; vai: () => void };

/** Le voci del diario di tutta la persona, ciascuna con la sua area principale. */
function tutte(d: Dati, c: Comuni): (Voce & { area: string | null })[] {
  const nei = percorsoDi(percorsi(d));
  const ep = d.eventi.filter((e) => { const q = nei.get(e.id); return e.tipo === 'nota' && !(q && q.membri.length > 1); })
    .map((e) => ({ k: 'e' + e.id, data: e.data, ico: '⚡', tit: e.tit, tipo: 'episodio' as const, area: e.aree[0] ?? null, vai: () => c.vai('storia', e.id) }));
  const ter = d.farmaci.flatMap((f) => [
    ...(f.dal ? [{ k: 'fi' + f.id, data: f.dal, ico: '💊', tit: `Inizia ${f.nome}`, tipo: 'terapia' as const, area: f.aree[0] ?? null, vai: () => c.vai('farmaco', f.id) }] : []),
    ...(f.sospeso?.data ? [{ k: 'fs' + f.id, data: f.sospeso.data, ico: '💊', tit: `Sospeso ${f.nome}`, tipo: 'terapia' as const, area: f.aree[0] ?? null, vai: () => c.vai('farmaco', f.id) }] : []),
  ]);
  return [...ep, ...ter].filter((v) => /^\d{4}-\d{2}-\d{2}/.test(v.data) && v.data <= oggiIso()).sort((a, b) => (a.data < b.data ? -1 : 1));
}

/** Il diario di un percorso: le voci con la stessa area, dall'inizio del percorso a oggi. */
export function diarioDi(p: Percorso, c: Comuni): Voce[] {
  const area = p.radice.aree[0];
  if (!area) return [];
  return tutte(c.d, c).filter((v) => v.area === area && v.data >= p.dal);
}

/** Le voci che non vanno con nessun percorso aperto: il riquadro «Diario». */
export function diarioSciolto(aperti: Percorso[], c: Comuni): Voce[] {
  const aree = new Set(aperti.map((p) => p.radice.aree[0]).filter(Boolean));
  const da = new Date(Date.now() - 92 * 86400000).toISOString().slice(0, 10);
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
        <button key={v.k} type="button" className={`dia-s ${v.tipo}`} style={{ left: `${pos(v.data)}%` }} title={`${corto(v.data)} · ${v.tit}`}
          aria-label={`${corto(v.data)}: ${v.tit}`} onClick={(e) => { e.stopPropagation(); v.vai(); }}>{v.ico}</button>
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
          <span className="tf-t"><b>{v.tit}</b><small>{v.tipo === 'episodio' ? 'episodio' : 'terapia'} · {corto(v.data)}</small></span><span className="tf-vai" aria-hidden="true">›</span>
        </button>
      ))}
    </section>
  );
}

/** Il pannello «Diario»: cio' che non sta in nessun percorso aperto, ultimi 3 mesi. */
export function DiarioPagina({ c }: { c: Comuni }) {
  const aperti = percorsi(c.d).filter((p) => p.membri.length > 1);
  const da = new Date(Date.now() - 92 * 86400000).toISOString().slice(0, 10);
  const v = diarioSciolto(aperti, c);
  return v.length ? <div className="tf"><DiarioElenco voci={v} dal={da} titolo="Fuori dai percorsi" /></div> : <p className="empty">Niente da segnalare negli ultimi 3 mesi.</p>;
}