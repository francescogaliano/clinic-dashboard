/*
 * «Nasce da»: la scelta guidata dei passi da cui nasce un passo. Al posto di una tendina con tutti
 * gli eventi in fila, un foglio con la ricerca, i passi scelti in cima, gli altri raggruppati per
 * percorso, e in fondo quelli che non possono esserne l'origine, ciascuno con il suo perché
 * (viene dopo, oppure nasce già da questo passo: si chiuderebbe un giro). Le stesse regole le
 * controlla l'API; qui servono a non far scoprire l'errore solo al salvataggio.
 */
import { useMemo, useState } from 'react';
import type { Evento } from '@quadro/shared';
import { TIPI_EVENTO, corto } from './comuni';
import type { Dati } from './dati';
import { nomeDi, percorsi, percorsoDi, type Percorso } from './Percorsi';
import { FoglioBasso } from './Telefono';

/** Gli eventi che discendono da `id` (per origine principale o «nasce anche da»). */
export function discendenti(d: Dati, id: string): Set<string> {
  const figli = new Map<string, string[]>();
  for (const e of d.eventi) for (const o of [e.origine_id, ...e.anche_da]) if (o) figli.set(o, [...(figli.get(o) ?? []), e.id]);
  const visti = new Set<string>(), coda = [id];
  while (coda.length) for (const f of figli.get(coda.pop()!) ?? []) if (!visti.has(f)) { visti.add(f); coda.push(f); }
  return visti;
}

type Props = { d: Dati; scelti: string[]; metti: (ids: string[]) => void; escludi: string | null; data: string | null };

export function SceltaOrigini({ d, scelti, metti, escludi, data }: Props) {
  const [aperto, setAperto] = useState(false);
  const di = useMemo(() => percorsoDi(percorsi(d)), [d]);
  const evento = (id: string) => d.eventi.find((x) => x.id === id);
  const gruppi = new Set(scelti.map((id) => di.get(id)).filter((p): p is Percorso => Boolean(p && p.membri.length > 1)));
  return (
    <div className="origini">
      {scelti.map((id, i) => {
        const e = evento(id); const t = e ? TIPI_EVENTO[e.tipo] : undefined; const p = di.get(id);
        return (
          <span key={id} className="origine" style={{ ['--t' as string]: t?.colore ?? 'var(--ink-3)' }}>
            <span>{t?.icona} {e?.tit ?? 'passo non trovato'} {e && <small>· {corto(e.data)}{p && p.membri.length > 1 ? ` · ${nomeDi(p, d)}` : ''}{scelti.length > 1 && i === 0 ? ' · principale' : ''}</small>}</span>
            <button type="button" aria-label={`Togli ${e?.tit ?? ''}`} onClick={() => metti(scelti.filter((x) => x !== id))}>✕</button>
          </span>
        );
      })}
      {gruppi.size > 1 && <p className="origini-nota">⇄ Qui si uniscono {gruppi.size === 2 ? 'due' : gruppi.size} percorsi ({[...gruppi].map((p) => `«${nomeDi(p, d)}»`).join(' e ')}): il passo compare in tutti.</p>}
      <button type="button" className="origini-apri" onClick={() => setAperto(true)}>{scelti.length ? '＋ aggiungi un altro passo' : '＋ scegli il passo da cui nasce'}</button>
      {aperto && <Foglio d={d} scelti={scelti} metti={metti} escludi={escludi} data={data} di={di} chiudi={() => setAperto(false)} />}
    </div>
  );
}

function Foglio({ d, scelti, metti, escludi, data, di, chiudi }: Props & { di: Map<string, Percorso>; chiudi: () => void }) {
  const [testo, setTesto] = useState('');
  const giu = useMemo(() => (escludi ? discendenti(d, escludi) : new Set<string>()), [d, escludi]);
  const q = testo.trim().toLowerCase();
  const trova = (e: Evento) => !q || [e.tit, e.dove, e.chi, TIPI_EVENTO[e.tipo]?.eti, corto(e.data)].some((x) => x?.toLowerCase().includes(q));
  const perche = (e: Evento): string | null => {
    if (giu.has(e.id)) return "nasce già da questo passo: si chiuderebbe un giro";
    if (data && e.data > data) return `viene dopo questo passo (${corto(data)})`;
    return null;
  };
  const candidati = d.eventi.filter((e) => e.id !== escludi && !scelti.includes(e.id) && trova(e)).sort((a, b) => (a.data < b.data ? 1 : -1));
  const no = candidati.filter((e) => perche(e));
  const si = candidati.filter((e) => !perche(e));
  /* raggruppati per percorso (i passi senza percorso in fondo), il percorso più recente prima */
  const gruppi = new Map<string, { p: Percorso | null; ev: Evento[] }>();
  for (const e of si) {
    const p = di.get(e.id); const k = p && p.membri.length > 1 ? p.radice.id : '';
    if (!gruppi.has(k)) gruppi.set(k, { p: k ? p! : null, ev: [] });
    gruppi.get(k)!.ev.push(e);
  }
  const ordinati = [...gruppi.values()].sort((a, b) => (!a.p ? 1 : !b.p ? -1 : a.p.al < b.p.al ? 1 : -1));
  const aggiungi = (id: string) => { metti([...scelti, id]); chiudi(); };
  const Riga = ({ e, motivo }: { e: Evento; motivo?: string }) => {
    const t = TIPI_EVENTO[e.tipo] ?? TIPI_EVENTO.nota!;
    return (
      <button type="button" className={`tf-riga${motivo ? ' tf-spento' : ''}`} disabled={Boolean(motivo)} style={{ ['--c' as string]: t.colore }} onClick={() => aggiungi(e.id)}>
        <span className="tf-ico" aria-hidden="true">{t.icona}</span>
        <span className="tf-t"><b>{e.tit || t.eti}</b><small>{[corto(e.data), t.eti, e.dove].filter(Boolean).join(' · ')}</small>{motivo && <em>{motivo}</em>}</span>
        {!motivo && <span className="tf-vai" aria-hidden="true">＋</span>}
      </button>
    );
  };
  return (
    <FoglioBasso titolo="Da quale passo nasce?" chiudi={chiudi}>
      <p className="tf-foglio-sotto">La visita che l'ha prescritto, il referto mandato al medico… Se nasce da più passi, aggiungili uno alla volta.</p>
      <div className="origini-cerca"><input value={testo} onChange={(e) => setTesto(e.target.value)} placeholder="🔍 Cerca un passo: titolo, data, luogo…" aria-label="Cerca un passo" autoFocus /></div>
      <div className="tf origini-lista">
        {!si.length && !no.length && <p className="empty">Nessun passo trovato.</p>}
        {ordinati.map(({ p, ev }) => (
          <section key={p?.radice.id ?? 'soli'}>
            <div className="tf-sez"><span className="tf-lab">{p ? `🧭 ${nomeDi(p, d)}` : 'Passi non ancora in un percorso'}</span></div>
            {ev.map((e) => <Riga key={e.id} e={e} />)}
          </section>
        ))}
        {no.length > 0 && <section>
          <div className="tf-sez"><span className="tf-lab">Non possono essere l'origine · {no.length}</span></div>
          {no.map((e) => <Riga key={e.id} e={e} motivo={perche(e)!} />)}
        </section>}
      </div>
    </FoglioBasso>
  );
}

/**
 * «Da dove nasce»: un foglio solo, a scelta multipla, per cambiare le origini di un passo già
 * registrato (dal binario: Sposta; dalla scheda: Modifica → Da dove nasce). Un esame del sangue
 * che mette insieme le richieste di due visite nasce da tutte e due: il primo scelto è dove si
 * attacca sul binario («principale»), gli altri lo fanno comparire anche nei loro percorsi.
 * I passi sono raggruppati per percorso, quello di adesso per primo; quelli che non possono
 * essere l'origine (vengono dopo, o nascono già da questo passo) stanno in fondo, con il perché.
 */
export function FoglioNasceDa({ d, titolo, ora, escludi, data, primo, salva, chiudi }: {
  d: Dati; titolo: string; ora: string[]; escludi: string | null; data: string | null;
  /** il percorso da mostrare per primo (quello del binario da cui si arriva) */
  primo?: string | null;
  salva: (origini: string[]) => void; chiudi: () => void;
}) {
  const [scelti, setScelti] = useState<string[]>(ora);
  const [testo, setTesto] = useState('');
  const di = useMemo(() => percorsoDi(percorsi(d)), [d]);
  const giu = useMemo(() => (escludi ? discendenti(d, escludi) : new Set<string>()), [d, escludi]);
  const q = testo.trim().toLowerCase();
  const trova = (e: Evento) => !q || [e.tit, e.dove, e.chi, TIPI_EVENTO[e.tipo]?.eti, corto(e.data)].some((x) => x?.toLowerCase().includes(q));
  const perche = (e: Evento): string | null => (giu.has(e.id) ? 'nasce già da questo passo' : data && e.data > data ? `viene dopo (${corto(data)})` : null);
  const tog = (id: string) => setScelti((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const candidati = d.eventi.filter((e) => e.id !== escludi && trova(e) && !['nota', 'terapia'].includes(e.tipo)).sort((a, b) => b.data.localeCompare(a.data));
  const no = candidati.filter((e) => perche(e) && !scelti.includes(e.id));
  const si = candidati.filter((e) => !perche(e) || scelti.includes(e.id));
  const gruppi = new Map<string, { p: Percorso | null; ev: Evento[] }>();
  for (const e of si) {
    const p = di.get(e.id); const k = p && p.membri.length > 1 ? p.radice.id : '';
    if (!gruppi.has(k)) gruppi.set(k, { p: k ? p! : null, ev: [] });
    gruppi.get(k)!.ev.push(e);
  }
  const ordinati = [...gruppi.values()].sort((a, b) => (a.p?.radice.id === primo ? -1 : b.p?.radice.id === primo ? 1 : !a.p ? 1 : !b.p ? -1 : a.p.al < b.p.al ? 1 : -1));
  const ev = (id: string) => d.eventi.find((x) => x.id === id);
  const cambiato = JSON.stringify(scelti) !== JSON.stringify(ora);
  return (
    <FoglioBasso titolo={titolo} chiudi={chiudi}>
      <div className="nd">
        <p className="gd-sotto">Chi l’ha chiesto. Se l’hanno chiesto più medici (un prelievo che mette insieme due richieste), sceglili tutti: il passo compare in tutti i loro percorsi.</p>
        <div className="nd-scelti" aria-label="Nasce da">
          {scelti.length ? scelti.map((id, i) => { const e = ev(id); const p = di.get(id); return (
            <div key={id} className={`nd-chip${i === 0 ? ' princ' : ''}`}>
              <span><b>{e?.tit || 'passo'}</b><small>{e ? corto(e.data) : ''}{p && p.membri.length > 1 ? (p.radice.id === primo ? ' · in questo percorso' : ` · altro percorso: «${nomeDi(p, d)}»`) : ''}{i === 0 ? ' · viene dopo questo' : ' · compare anche lì'}</small></span>
              {i > 0 && <button type="button" className="tf-link" onClick={() => setScelti([id, ...scelti.filter((x) => x !== id)])}>metti per primo</button>}
              <button type="button" className="nd-x" aria-label={`Togli ${e?.tit ?? ''}`} onClick={() => tog(id)}>✕</button>
            </div>); })
            : <p className="nd-vuoto">Non nasce da niente: apre un percorso suo.</p>}
        </div>
        {(() => {
          /* in chiaro: in quali percorsi compare, e dove si attacca */
          const perc = [...new Map(scelti.map((id) => di.get(id)).filter((x): x is Percorso => Boolean(x && x.membri.length > 1)).map((x) => [x.radice.id, x])).values()];
          const pr = scelti[0] ? ev(scelti[0]) : null;
          if (!scelti.length) return null;
          return <p className={`nd-sintesi${perc.length > 1 ? ' cross' : ''}`}>{perc.length > 1
            ? <>Nasce da <b>{perc.length} percorsi</b>: compare in {perc.map((x) => `«${nomeDi(x, d)}»`).join(' e ')}. Nel percorso viene dopo «{pr?.tit}»; negli altri compare come passo in comune.</>
            : <>Nasce {scelti.length > 1 ? `da ${scelti.length} passi ` : ''}nello stesso percorso{perc[0] ? ` «${nomeDi(perc[0], d)}»` : ''}: viene dopo «{pr?.tit}».</>}
            {/* 14/12/2026 (prova caregiver A10): cosa si sposta insieme, detto prima di salvare */}
            {escludi && (() => {
              const sp = [...giu].filter((id) => id !== escludi).length, im = d.agenda.filter((a) => a.origine_id && (a.origine_id === escludi || giu.has(a.origine_id)) && !a.fatto).length,
                fa = d.farmaci.filter((f) => f.origine_id && (f.origine_id === escludi || giu.has(f.origine_id))).length;
              return sp || im || fa ? <><br /><b>Si sposta insieme</b> tutto quello che nasce da qui: {[sp && `${sp} ${sp === 1 ? 'passo' : 'passi'}`, im && `${im} ${im === 1 ? 'impegno' : 'impegni'}`, fa && `${fa} ${fa === 1 ? 'medicina' : 'medicine'}`].filter(Boolean).join(', ')}.</> : null;
            })()}</p>;
        })()}
        <div className="origini-cerca"><input value={testo} onChange={(e) => setTesto(e.target.value)} placeholder="🔍 Cerca: titolo, data, luogo…" aria-label="Cerca un passo" /></div>
        {ordinati.map(({ p, ev: lista }) => (
          <section key={p?.radice.id ?? 'soli'} className="nd-gruppo">
            <span className="tf-lab">{p ? `${p.radice.id === primo ? 'Questo percorso' : 'Percorso'} · ${nomeDi(p, d)}` : 'Passi non ancora in un percorso'}</span>
            <div className="gd-lista" role="group">
              {lista.map((e) => { const on = scelti.includes(e.id); const t = TIPI_EVENTO[e.tipo]; return (
                <button key={e.id} type="button" role="checkbox" aria-checked={on} className={on ? 'on' : undefined} onClick={() => tog(e.id)}>
                  <span className="gd-l-t"><b>{e.tit || t?.eti}</b><small>{[t?.eti, corto(e.data), e.dove].filter(Boolean).join(' · ')}{ora[0] === e.id ? ' · è qui adesso' : ''}</small></span>
                  <i className="q" aria-hidden="true">{on ? '✓' : ''}</i>
                </button>); })}
            </div>
          </section>))}
        {no.length > 0 && <details className="nd-no"><summary>Non possono essere l’origine · {no.length}</summary>
          {no.map((e) => <p key={e.id}><b>{e.tit}</b> <small>{corto(e.data)} · {perche(e)}</small></p>)}</details>}
        <div className="gd-f-az nd-az">
          <button type="button" className="og-sec" onClick={chiudi}>Annulla</button>
          <button type="button" className="og-prim" disabled={!cambiato} onClick={() => { chiudi(); salva(scelti); }}>Salva</button>
        </div>
      </div>
    </FoglioBasso>
  );
}
