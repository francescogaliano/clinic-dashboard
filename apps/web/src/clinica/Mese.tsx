/*
 * Il calendario a mese (13/12/2026, mockup Cal1–Cal5). Si va avanti e indietro nei mesi senza limiti;
 * ogni giorno è toccabile, anche vuoto, e apre il foglio del giorno: le cose di quel giorno (tocca =
 * apri, tieni premuto = menu), ‹ › per il giorno prima e dopo, e «Aggiungi» con la data già scritta,
 * che apre l'elenco completo delle cose che si possono aggiungere. Lo stesso calendario e lo stesso
 * foglio in Calendario e in Oggi. Niente giudizi sui valori (regola 5): solo cosa, quando, se è fatto.
 */
import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { TIPI_EVENTO, oggiIso, daFissare } from './comuni';
import type { Comuni } from './Quadro';
import { Premibile } from './MenuCosa';
import { FoglioBasso } from './Telefono';
import { previsteIl } from './scorte';

export type VoceGiorno = {
  k: string; tipo: 'evento' | 'impegno'; id: string; giorno: string; ora: string;
  tit: string; ico: string; col: string; sotto: string; area: string; gen: string;
  stato: 'fatto' | 'ritardo' | 'fissato' | 'entro' | 'nonsifa';
};

const g = (iso: string) => new Date(`${iso}T12:00:00`);
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const piuGiorni = (giorno: string, n: number) => { const d = g(giorno); d.setDate(d.getDate() + n); return iso(d); };
const piuMesi = (mese: string, n: number) => { const d = new Date(`${mese}-01T12:00:00`); d.setMonth(d.getMonth() + n); return iso(d).slice(0, 7); };
export const titoloGiorno = (giorno: string) => { const t = g(giorno).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: giorno.slice(0, 4) === oggiIso().slice(0, 4) ? undefined : 'numeric' }); return t.charAt(0).toUpperCase() + t.slice(1); };
export function distanza(giorno: string, oggi = oggiIso()) {
  const n = Math.round((+g(giorno) - +g(oggi)) / 86400000);
  return n === 0 ? 'oggi' : n === 1 ? 'domani' : n === -1 ? 'ieri' : n > 0 ? `fra ${n} giorni` : `${-n} giorni fa`;
}

/** Tutte le cose con un giorno: eventi fatti, impegni fissati o con una scadenza (sul giorno della scadenza). */
export function vociCalendario(c: Pick<Comuni, 'd'>, area = 'tutte'): Map<string, VoceGiorno[]> {
  const { d } = c;
  const oggi = oggiIso();
  const medico = (id: string | null | undefined) => (id ? d.medici.find((m) => m.id === id)?.nome ?? '' : '');
  const out = new Map<string, VoceGiorno[]>();
  const metti = (v: VoceGiorno, aree: string[]) => { if (area !== 'tutte' && !aree.includes(area)) return; out.set(v.giorno, [...(out.get(v.giorno) ?? []), v]); };
  for (const e of d.eventi) {
    const t = TIPI_EVENTO[e.tipo];
    metti({ k: `e${e.id}`, tipo: 'evento', gen: e.tipo, id: e.id, giorno: e.data, ora: e.ora, tit: e.tit || t?.eti || 'Passo', ico: t?.icona ?? '•', col: t?.colore ?? 'var(--nota)',
      sotto: [medico(e.medico_id) || e.chi, e.dove].filter(Boolean).join(' · '), area: e.aree[0] ?? '', stato: 'fatto' }, e.aree);
  }
  for (const s of [...d.agenda, ...(d.nonSiFa ?? [])]) {
    if (s.fatto) continue;
    const quando = s.data ?? s.entro;
    if (!quando) continue;
    const t = TIPI_EVENTO[s.tipo];
    const nonsifa = Boolean(s.non_si_fa);
    const stato: VoceGiorno['stato'] = nonsifa ? 'nonsifa' : quando < oggi ? 'ritardo' : s.data ? 'fissato' : 'entro';
    metti({ k: `s${s.id}`, tipo: 'impegno', gen: s.tipo, id: s.id, giorno: quando, ora: s.data ? s.ora : '', tit: s.tit, ico: t?.icona ?? '📌', col: t?.colore ?? 'var(--nota)',
      sotto: s.data ? [medico(s.medico_id) || s.chi, s.dove].filter(Boolean).join(' · ') : `${daFissare(s)}: ${quando < oggi ? 'scadeva' : 'scade'} questo giorno`, area: s.aree[0] ?? '', stato }, s.aree);
  }
  for (const l of out.values()) l.sort((a, b) => (a.ora || '99').localeCompare(b.ora || '99') || a.tit.localeCompare(b.tit));
  return out;
}

function settimane(mese: string): (string | null)[][] {
  const primo = new Date(`${mese}-01T12:00:00`);
  const giorni = new Date(primo.getFullYear(), primo.getMonth() + 1, 0).getDate();
  const celle: (string | null)[] = Array((primo.getDay() + 6) % 7).fill(null);
  for (let n = 1; n <= giorni; n++) celle.push(`${mese}-${String(n).padStart(2, '0')}`);
  while (celle.length % 7) celle.push(null);
  const out: (string | null)[][] = [];
  for (let i = 0; i < celle.length; i += 7) out.push(celle.slice(i, i + 7));
  return out;
}

const STATO_ETI: Record<VoceGiorno['stato'], [string, string]> = {
  fatto: ['fatto', 'var(--esame)'], ritardo: ['in ritardo', 'var(--male)'], fissato: ['prenotato', 'var(--visita)'], entro: ['entro quel giorno', 'var(--terapia)'], nonsifa: ['non si farà', 'var(--ink-3)'],
};

/** Il calendario del mese; `compatto` per Oggi (dentro un riquadro). */
export function CalendarioMese({ c, area = 'tutte', compatto }: { c: Comuni; area?: string; compatto?: boolean }) {
  const oggi = oggiIso();
  const [mese, setMese] = useState(oggi.slice(0, 7));
  const [giorno, setGiorno] = useState<string | null>(null);
  const voci = useMemo(() => vociCalendario(c, area), [c, area]);
  const tocco = useRef<{ x: number; y: number } | null>(null);
  const nome = new Date(`${mese}-01T12:00:00`).toLocaleDateString('it-IT', { month: 'long' });
  return (
    <div className={`mese${compatto ? ' compatto' : ''}`}
      onTouchStart={(e) => { const t = e.touches[0]; tocco.current = t ? { x: t.clientX, y: t.clientY } : null; }}
      onTouchEnd={(e) => {
        const p = tocco.current, t = e.changedTouches[0]; tocco.current = null;
        if (!p || !t) return;
        const dx = t.clientX - p.x, dy = t.clientY - p.y;
        if (Math.abs(dx) > 60 && Math.abs(dx) > 1.6 * Math.abs(dy)) setMese(piuMesi(mese, dx < 0 ? 1 : -1));
      }}>
      <div className="mese-testa">
        <button type="button" className="mese-fr" onClick={() => setMese(piuMesi(mese, -1))} aria-label="mese prima">‹</button>
        <h3><span>{nome}</span> <small>{mese.slice(0, 4)}</small></h3>
        {mese !== oggi.slice(0, 7) && <button type="button" className="mese-oggi" onClick={() => setMese(oggi.slice(0, 7))}>Oggi</button>}
        <button type="button" className="mese-fr" onClick={() => setMese(piuMesi(mese, 1))} aria-label="mese dopo">›</button>
      </div>
      <div className="mese-g" aria-hidden="true">{['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'].map((x) => <span key={x}>{x}</span>)}</div>
      <div className="mese-griglia">
        {settimane(mese).flat().map((x, i) => {
          if (!x) return <span key={i} className="mese-c vuota" />;
          const qui = voci.get(x) ?? [];
          const rit = qui.some((v) => v.stato === 'ritardo');
          return (
            <button key={x} type="button" className={`mese-c${qui.length ? ' piena' : ''}${rit ? ' rit' : ''}${x === oggi ? ' oggi' : ''}${x < oggi ? ' passato' : ''}${x === giorno ? ' sc' : ''}`}
              aria-label={`${titoloGiorno(x)}${qui.length ? `: ${qui.map((v) => v.tit).join(', ')}` : ': niente in programma'}`} onClick={() => setGiorno(x)}>
              <span className="mese-n">{Number(x.slice(8))}</span>
              <span className="mese-p">{qui.slice(0, 3).map((v) => <i key={v.k} className={v.stato === 'fatto' || v.stato === 'nonsifa' ? 'vuoto' : undefined} style={{ ['--c' as string]: v.col } as CSSProperties} />)}
                {qui.length > 3 && <em>+{qui.length - 3}</em>}</span>
            </button>
          );
        })}
      </div>
      {!compatto && <div className="mese-leg">
        <span><i style={{ background: 'var(--visita)' }} />visite</span><span><i style={{ background: 'var(--esame)' }} />esami</span>
        <span><i style={{ background: 'var(--imaging)' }} />immagini</span><span><i style={{ background: 'var(--terapia)' }} />cure</span>
        <span><i style={{ background: 'var(--nota)' }} />note</span><span><i className="vuoto" style={{ ['--c' as string]: 'var(--ink-2)' } as CSSProperties} />fatto</span>
        <span><b className="rit" />in ritardo</span>
      </div>}
      {giorno && <FoglioGiorno c={c} giorno={giorno} voci={voci} cambia={(x) => { setGiorno(x); setMese(x.slice(0, 7)); }} chiudi={() => setGiorno(null)} />}
    </div>
  );
}

/** Il foglio del giorno: le cose, ‹ › per spostarsi, «Aggiungi» con la data già scritta. */
/* 13/12/2026: nel foglio del giorno le cose si raggruppano per tipo, come le vede chi organizza */
const GRUPPI = [
  { k: 'visite', t: 'Visite', ico: '🏥', col: 'var(--visita)', tipi: ['visita', 'sentire'] },
  { k: 'esami', t: 'Esami', ico: '🔬', col: 'var(--esame)', tipi: ['esame', 'imaging', 'vaccino'] },
  { k: 'medicine', t: 'Medicine', ico: '💊', col: 'var(--terapia)', tipi: ['terapia'] },
  { k: 'sintomi', t: 'Sintomi e note', ico: '📝', col: 'var(--nota)', tipi: ['nota'] },
  { k: 'altro', t: 'Altro', ico: '📌', col: 'var(--nota)', tipi: ['certificato', 'altro'] },
];
export function FoglioGiorno({ c, giorno, voci, cambia, chiudi }: { c: Comuni; giorno: string; voci: Map<string, VoceGiorno[]>; cambia: (g: string) => void; chiudi: () => void }) {
  const oggi = oggiIso();
  const qui = voci.get(giorno) ?? [];
  /* le medicine di un giorno passato (o di oggi): quante dosi segnate su quante previste, come riga a sé */
  const medicine = useMemo(() => {
    if (giorno > oggi) return null;
    const previste = c.d.farmaci.reduce((n, f) => n + previsteIl(f, giorno, c.d.farmaci).length, 0);
    if (!previste) return null;
    const segnate = c.d.dosi.filter((x) => x.giorno === giorno && c.d.farmaci.some((f) => f.id === x.farmaco_id && !x.slot.startsWith('bisogno'))).length;
    return { previste, segnate: Math.min(segnate, previste) };
  }, [c.d, giorno, oggi]);
  const apri = (v: VoceGiorno) => { chiudi(); c.vai(v.tipo === 'evento' ? 'storia' : 'agenda', v.id); };
  const conta = `${qui.length} ${qui.length === 1 ? 'cosa' : 'cose'}`;
  /* «il 21 febbraio», ma «l'8» e «l'11» */
  const ilGiorno = (x: string) => { const n = Number(x.slice(8)); return `${n === 8 || n === 11 ? 'l’' : 'il '}${g(x).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}`; };
  return (
    <FoglioBasso titolo={titoloGiorno(giorno)} chiudi={chiudi}><div className="fg-corpo">
      <div className="fg-testa">
        <button type="button" className="mese-fr" onClick={() => cambia(piuGiorni(giorno, -1))} aria-label="giorno prima">‹</button>
        <span className="fg-sotto">{qui.length ? `${conta} · ${distanza(giorno)}` : distanza(giorno)}</span>
        <button type="button" className="mese-fr" onClick={() => cambia(piuGiorni(giorno, 1))} aria-label="giorno dopo">›</button>
      </div>
      <div className="fg-lista">
        {GRUPPI.map((gr) => { const vv = qui.filter((v) => gr.tipi.includes(v.gen) || (gr.k === 'altro' && !GRUPPI.some((x) => x.tipi.includes(v.gen))))
            .sort((a, b) => (a.ora || '99').localeCompare(b.ora || '99'));
          const conMed = gr.k === 'medicine' && medicine;
          if (!vv.length && !conMed) return null;
          return <div key={gr.k} className="fg-gruppo" style={{ ['--c' as string]: gr.col } as CSSProperties}>
            <p className="fg-gr-t"><span aria-hidden="true">{gr.ico}</span>{gr.t}<small>{vv.length + (conMed ? 1 : 0)}</small></p>
        {vv.map((v) => {
          const [eti, col] = STATO_ETI[v.stato];
          return (
            <Premibile key={v.k} cosa={{ tipo: v.tipo, id: v.id }} c={c} className={`fg-riga${v.stato === 'nonsifa' ? ' barrata' : ''}${v.ora ? '' : ' senza-ora'}`} style={{ ['--c' as string]: v.col } as CSSProperties} onClick={() => apri(v)}>
              {v.ora && <span className="fg-ora">{v.ora}</span>}
              <span className="ev-tile" aria-hidden="true">{v.ico}{v.area && <i>{c.aree.icona(v.area)}</i>}</span>
              <span className="fg-t"><b>{v.tit}</b>{v.sotto && <small>{v.sotto}</small>}</span>
              <span className="fg-stato" style={{ ['--s' as string]: col } as CSSProperties}>{eti}</span>
            </Premibile>
          );
        })}
        {conMed && (
          <button type="button" className="fg-riga senza-ora" style={{ ['--c' as string]: 'var(--terapia)' } as CSSProperties} onClick={() => { chiudi(); c.vai('cure'); }}>
            <span className="ev-tile" aria-hidden="true">💊</span>
            <span className="fg-t"><b>Medicine del giorno</b><small>{medicine.segnate} di {medicine.previste} dosi segnate</small></span>
            <span className="fg-stato" style={{ ['--s' as string]: medicine.segnate === medicine.previste ? 'var(--esame)' : 'var(--terapia)' } as CSSProperties}>
              {medicine.segnate === medicine.previste ? 'tutte' : `${medicine.previste - medicine.segnate} da segnare`}</span>
          </button>)}
          </div>; })}
        {!qui.length && !medicine && <p className="fg-vuoto">Niente in programma questo giorno.</p>}
      </div>
      {c.puoScrivere && c.aggiungiIl && (
        <button type="button" className="fg-agg" onClick={() => { chiudi(); c.aggiungiIl!(giorno); }}>
          ＋ {giorno < oggi ? `Aggiungi qualcosa fatto ${ilGiorno(giorno)}` : `Aggiungi ${giorno === oggi ? 'oggi' : ilGiorno(giorno)}`}
        </button>)}
    </div></FoglioBasso>
  );
}
