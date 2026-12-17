/*
 * «Fa parte di…» (13/12/2026, mockup Epi1/Epi6): una cosa nuova va in un percorso (continua una catena,
 * anche chiusa: «riprende»), in una diagnosi (anche risolta: «è tornata») o è «una cosa a sé» (diario).
 * Le proposte vengono solo da cose registrate (medico, parte del corpo, date): si sceglie sempre a mano.
 *
 * Le chiavi: «p:<id evento>» = continua il percorso dopo quel passo; «c:<id diagnosi>»;
 * «nuovo:<nome>» = una diagnosi nuova; «se» = una cosa a sé; '' = non detto.
 */
import { useState, type CSSProperties } from 'react';
import type { Condizione, Evento } from '@quadro/shared';
import { z } from 'zod';
import { chiama, post } from '../api';
import { corto, delEv, type Aree, ilEv } from './comuni';
import { azioni, type Dati } from './dati';
import { NUOVO, nomeNuovo } from './Guidato';
import { nomeDi, type Percorso } from './Percorsi';
import { eTappa } from './legami';
import { eTornata, passoPrima, posto, riprende } from './passato';
import { percorsiVeri, gruppoDi } from './Cammino';
import { FoglioBasso } from './Telefono';

export type Contesto = { data: string; aree: string[]; medico_id: string | null; escludi?: string | null };
type Proposta = { k: string; t: string; s: string; perche: string; ico: string; col: string };

const passiDiP = (p: Percorso) => p.membri.map(({ ev }) => ({ ...ev, tappa: eTappa(ev) }));
/** Per una cosa vecchia: dopo quale passo va. Vuoto se va in fondo, come le cose di adesso. */
const inMezzo = (p: Percorso, data: string) => { const x = passoPrima(passiDiP(p), data); return data && ultimoDi(p).data > data ? (x ? `va dopo «${x.tit}» ${delEv(x)}` : 'è venuta prima di tutti i suoi passi') : ''; };
/** Dove si attacca una cosa di quel giorno, scelto «p:<passo>». */
export function postoIn(d: Dati, scelto: string, data: string, escludi?: string | null) {
  const p = percorsiVeri(d).find((q) => q.membri.some((m) => m.ev.id === scelto));
  return p ? posto(passiDiP(p), p.radice.id, scelto, data, escludi) : { origine_id: scelto };
}
const ultimoDi = (p: Percorso) => [...p.membri].map((m) => m.ev).sort((a, b) => (a.data < b.data ? 1 : -1))[0]!;
const nomeChi = (d: Dati, id: string | null) => (id ? d.medici.find((m) => m.id === id)?.nome ?? '' : '');

/** Le proposte, con il perché: stesso medico, stessa parte del corpo, già successa. Al massimo tre. */
export function proposte(d: Dati, aree: Aree, x: Contesto): Proposta[] {
  const out: (Proposta & { peso: number })[] = [];
  for (const p of percorsiVeri(d)) {
    if (p.membri.some((m) => m.ev.id === x.escludi)) continue;
    const g = gruppoDi(p, d).g, ult = ultimoDi(p);
    const medico = x.medico_id && p.membri.some((m) => m.ev.medico_id === x.medico_id);
    const area = x.aree.find((a) => p.radice.aree.includes(a));
    const perche = [medico ? `stesso medico: ${nomeChi(d, x.medico_id)}` : '', area ? `stessa parte del corpo (${aree.nome(area).split(',')[0]!.toLowerCase()})` : ''].filter(Boolean);
    if (!perche.length) continue;
    out.push({ k: `p:${ult.id}`, t: nomeDi(p, d), s: ['percorso', g === 'chiuso' && 'chiuso', inMezzo(p, x.data) || `l’ultimo passo ${ilEv(ult)}`].filter(Boolean).join(' · '),
      perche: riprende(d.statoPercorsi.conclusi, p.radice.id, x.data) ? `${perche.join(', ')}: «riprende»` : perche.join(', '), ico: aree.icona(p.radice.aree[0]), col: aree.colore(p.radice.aree[0]), peso: (medico ? 2 : 0) + (area ? 1 : 0) });
  }
  for (const c of d.condizioni) {
    const nata = c.origine_id ? d.eventi.find((e) => e.id === c.origine_id) : undefined;
    const medico = x.medico_id && (nata?.medico_id === x.medico_id || d.eventi.some((e) => c.referti.includes(e.id) && e.medico_id === x.medico_id));
    const area = x.aree.includes(c.area);
    if (!medico && !area) continue;
    const perche = [medico ? 'stesso medico' : '', area ? 'stessa parte del corpo' : ''].filter(Boolean).join(', ');
    out.push({ k: `c:${c.id}`, t: c.nome, s: c.stato === 'risolto' ? `diagnosi · risolta${c.risolta_il ? ` il ${corto(c.risolta_il)}` : ''}` : 'diagnosi · in corso',
      perche: eTornata(c, x.data, d.eventi) ? 'già successa: «è tornata»' : perche, ico: '⚕', col: 'var(--diagnosi, #E58FA8)', peso: (medico ? 2 : 0) + (area ? 1 : 0) - (c.stato === 'risolto' ? 0.5 : 0) });
  }
  return out.sort((a, b) => b.peso - a.peso).slice(0, 3);
}

/** Il testo della scelta, per la riga del modulo. */
export function testoParte(k: string, d: Dati, data: string): string | null {
  if (!k) return null;
  if (k === 'se') return 'Una cosa a sé';
  if (k.startsWith(NUOVO)) return `Diagnosi nuova: ${nomeNuovo(k)}`;
  if (k.startsWith('c:')) { const c = d.condizioni.find((x) => x.id === k.slice(2)); return c ? `${c.nome}${eTornata(c, data, d.eventi) ? ' (è tornata)' : ''}` : null; }
  if (k.startsWith('p:')) {
    const p = percorsiVeri(d).find((q) => q.membri.some((m) => m.ev.id === k.slice(2)));
    const e = d.eventi.find((x) => x.id === k.slice(2));
    if (p) return `Percorso «${nomeDi(p, d)}»${riprende(d.statoPercorsi.conclusi, p.radice.id, data) ? ' (riprende)' : ''}`;
    return e ? `Dopo «${e.tit}»` : null;
  }
  return null;
}

/**
 * Dopo aver salvato (o per «collega»): mette la cosa dove si è scelto. Un percorso chiuso riprende
 * (resta la pausa), una diagnosi risolta torna (resta la volta prima). Restituisce l'origine da usare.
 */
export async function applicaParte(k: string, ev: Pick<Evento, 'id' | 'data' | 'aree'>, personaId: string, d: Dati, giaSalvato = true) {
  if (!k || k === 'se') return;
  if (k.startsWith('p:')) {
    const dopo = k.slice(2);
    const p = percorsiVeri(d).find((q) => q.membri.some((m) => m.ev.id === dopo));
    /* una cosa vecchia va al suo posto nel tempo, e non fa riprendere un percorso chiuso dopo di lei */
    if (giaSalvato) await azioni.modifica('eventi', ev.id, { ...postoIn(d, dopo, ev.data, ev.id), ...('percorso_suo' in ev && ev.percorso_suo ? { percorso_suo: false } : {}) });
    if (p && riprende(d.statoPercorsi.conclusi, p.radice.id, ev.data)) await azioni.concludiPercorso(personaId, p.radice.id, false);
    return;
  }
  if (k.startsWith('c:')) {
    const c = d.condizioni.find((x) => x.id === k.slice(2));
    if (!c) return;
    /* una visita vecchia di una cosa già passata si collega e basta: non la fa tornare */
    if (eTornata(c, ev.data, d.eventi)) await azioni.tornata(c.id, ev.data);
    if (!c.referti.includes(ev.id)) await azioni.collegaReferto(c.id, ev.id);
    return;
  }
  if (k.startsWith(NUOVO)) {
    const area = ev.aree[0] ?? d.aree.find((a) => a.id === 'generale')?.id ?? d.aree[0]?.id ?? 'generale';
    await chiama(z.object({ id: z.string() }).passthrough(), `/api/persone/${personaId}/condizioni`, post({ nome: nomeNuovo(k), area, dal: ev.data, origine_id: ev.id }));
  }
}

/** Il foglio intero: proposte, percorsi (aperti e chiusi), diagnosi (in corso e passate), nuova, a sé. */
export function FoglioFaParte({ d, aree, ctx, val, titolo, chiudi, scegli, senzaNuova }: {
  d: Dati; aree: Aree; ctx: Contesto; val: string; titolo: string; chiudi: () => void; scegli: (k: string) => void;
  /** per un esame o un'immagine: niente «diagnosi nuova» (il referto è un documento) */
  senzaNuova?: boolean;
}) {
  const [k, setK] = useState(val);
  const [cerca, setCerca] = useState('');
  const [nome, setNome] = useState('');
  const q = cerca.trim().toLowerCase();
  const prop = proposte(d, aree, ctx);
  const ps = percorsiVeri(d).filter((p) => !p.membri.some((m) => m.ev.id === ctx.escludi)).map((p) => ({ p, g: gruppoDi(p, d).g }))
    .filter(({ p }) => !q || [nomeDi(p, d), ...p.membri.map((m) => m.ev.tit)].join(' ').toLowerCase().includes(q))
    .sort((a, b) => Number(a.g === 'chiuso') - Number(b.g === 'chiuso') || (a.p.al < b.p.al ? 1 : -1));
  const cs = d.condizioni.filter((c) => !q || c.nome.toLowerCase().includes(q))
    .sort((a, b) => Number(a.stato === 'risolto') - Number(b.stato === 'risolto') || a.nome.localeCompare(b.nome));
  const riga = (key: string, ico: string, col: string, t: string, s: string, perche?: string) => (
    <button key={key} type="button" className={`sp-voce${k === key ? ' on' : ''}`} aria-pressed={k === key} onClick={() => setK(k === key ? '' : key)}>
      <span className="ev-tile" aria-hidden="true" style={{ ['--c' as string]: col } as CSSProperties}>{ico}</span>
      <span className="sp-t"><b>{t}</b><small>{s}</small>{perche && <em>{perche}</em>}</span><i aria-hidden="true">{k === key ? '✓' : ''}</i></button>);
  const nuovaK = k.startsWith(NUOVO) ? k : '';
  return (
    <FoglioBasso titolo={titolo} chiudi={chiudi}>
      <div className="sp-corpo">
        <input className="sp-cerca" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="🔍 Cerca un percorso o una diagnosi…" aria-label="Cerca" />
        {!q && prop.length > 0 && <><p className="sp-lab">Probabilmente</p>{prop.map((x) => riga(x.k, x.ico, x.col, x.t, x.s, x.perche))}</>}
        {ps.length > 0 && <p className="sp-lab">Percorsi</p>}
        {ps.map(({ p, g }) => { const u = ultimoDi(p); return riga(`p:${u.id}`, aree.icona(p.radice.aree[0]), aree.colore(p.radice.aree[0]), nomeDi(p, d),
          `${g === 'chiuso' ? (riprende(d.statoPercorsi.conclusi, p.radice.id, ctx.data) ? 'chiuso · riprende' : 'chiuso') : g === 'continuo' ? 'sempre aperto' : g === 'fermo' ? 'fermo' : 'in corso'} · ${inMezzo(p, ctx.data) || `l’ultimo passo ${ilEv(u)}`}`); })}
        {cs.length > 0 && <p className="sp-lab">Diagnosi</p>}
        {cs.map((c: Condizione) => riga(`c:${c.id}`, '⚕', 'var(--diagnosi, #E58FA8)', c.nome,
          c.stato === 'risolto' ? `risolta${c.risolta_il ? ` il ${corto(c.risolta_il)}` : ''}${eTornata(c, ctx.data, d.eventi) ? ' · «è tornata»' : ''}` : `in corso${c.dal ? ` dal ${corto(c.dal)}` : ''}`))}
        <p className="sp-lab">Oppure</p>
        {!senzaNuova && <div className={`sp-voce nuova${nuovaK ? ' on' : ''}`}>
          <span className="ev-tile" aria-hidden="true" style={{ ['--c' as string]: 'var(--diagnosi, #E58FA8)' } as CSSProperties}>⚕</span>
          <span className="sp-t"><b>＋ Una diagnosi nuova</b>
            <span className="sp-nuova-riga"><input value={nuovaK ? nomeNuovo(nuovaK) : nome} placeholder="con le parole del medico, per esempio «sinusite»" aria-label="Nome della diagnosi nuova"
              onChange={(e) => { setNome(e.target.value); setK(e.target.value.trim() ? NUOVO + e.target.value.trim() : ''); }} /></span></span></div>}
        {riga('se', '📓', 'var(--ink-3)', 'Una cosa a sé', 'va nel diario: si collega quando vuoi')}
        <p className="sp-nota">Una telefonata o un sintomo da soli non fanno un percorso: stanno in una diagnosi o nel diario.</p>
        <button type="button" className="ds-salva" onClick={() => scegli(k)}>{k ? `Va bene: ${testoParte(k, d, ctx.data) ?? ''}` : 'Va bene'}</button>
      </div>
    </FoglioBasso>
  );
}

/** Le tre proposte più «Altro…» come righe di scelta nel modulo guidato. */
export function opzioniParte(d: Dati, aree: Aree, x: Contesto) {
  return proposte(d, aree, x).map((p) => ({ k: p.k, t: p.t, s: `${p.s} · ${p.perche}` }));
}
