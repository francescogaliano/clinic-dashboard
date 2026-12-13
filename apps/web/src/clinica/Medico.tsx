/*
 * I medici hanno un aspetto loro (13/12/2026): un CERCHIO con le iniziali, mentre visite, esami e cure
 * sono riquadri. Il cerchio dice «persona»; il colore è quello dell'area della sua specialità, così il
 * cardiologo ha il rosso del cuore come le sue visite.
 */
import { useState as usaStato, type CSSProperties } from 'react';
import { z as zz } from 'zod';
import { chiama as chiamaApi, post as postApi } from '../api';
import type { Dati } from './dati';
import type { Aree } from './comuni';

/** Parole della specialità → area. Vale solo se il medico non ha ancora visite o impegni con un'area. */
const PAROLE: [RegExp, string][] = [
  [/cardio|aritm|emodinam/i, 'cardio'], [/neurolog|neurochir/i, 'neuro'], [/psichiatr|psicolog|geriatr|memoria|demenz/i, 'mente'],
  [/pneumo|polmon/i, 'polmoni'], [/gastro|epatolog|endoscop/i, 'gastro'], [/nefrolog|urolog|androlog/i, 'ureno'],
  [/endocrin|diabet|metabol|nutriz|dietolog/i, 'metab'], [/ematolog|oncolog|trasfus/i, 'sangue'], [/otorin|audiolog|\borl\b/i, 'udito'],
  [/oculist|oftalm|ortottist/i, 'vista'], [/ortoped|fisiatr|reumat|fisioterap/i, 'ossa'], [/dermat/i, 'cute'],
];

export function areaMedico(id: string, specialita: string, d: Pick<Dati, 'eventi' | 'agenda'>): string {
  const conta = new Map<string, number>();
  for (const x of [...d.eventi, ...d.agenda]) if (x.medico_id === id) for (const a of x.aree.slice(0, 1)) conta.set(a, (conta.get(a) ?? 0) + 1);
  const piu = [...conta.entries()].sort((a, b) => b[1] - a[1])[0];
  if (piu) return piu[0];
  return PAROLE.find(([r]) => r.test(specialita))?.[1] ?? 'generale';
}

/** «Dott.ssa Laura Verdi» → «LV»; i titoli non contano. */
export function iniziali(nome: string) {
  const parti = nome.replace(/\b(dott(\.ssa|ssa|\.)?|dr(\.ssa|ssa|\.)?|prof(\.ssa|ssa|\.)?|sig(\.ra|ra|\.)?)\s*/gi, '').trim().split(/\s+/).filter(Boolean);
  return ((parti[0]?.[0] ?? '') + (parti.length > 1 ? parti[parti.length - 1]![0] : '')).toUpperCase() || '?';
}

export function TondoMedico({ nome, area, aree, grande }: { nome: string; area: string; aree: Aree; grande?: boolean }) {
  return (
    <span className={`dr-tondo${grande ? ' grande' : ''}`} style={{ ['--c' as string]: aree.colore(area) } as CSSProperties} aria-hidden="true" title={aree.nome(area)}>
      {iniziali(nome)}<i>{aree.icona(area)}</i>
    </span>
  );
}

/* ------------------------------------------------------------------ scelta del medico, mai chiusa */

/**
 * La tendina dei medici dei moduli completi, con «＋ Un altro medico…» in fondo (13/12/2026): si scrive
 * il nome e il medico entra subito in rubrica, già scelto. Gli altri dati si completano dalla sua scheda.
 */
export function SceltaMedico({ val, cambia, medici, personaId, vuoto = '— nessuno —', etichetta }: {
  val: string; cambia: (id: string) => void; medici: { id: string; nome: string; specialita: string }[]; personaId: string; vuoto?: string; etichetta?: string;
}) {
  const [nuovi, setNuovi] = usaStato<{ id: string; nome: string; specialita: string }[]>([]);
  const [scrivi, setScrivi] = usaStato(false);
  const [nome, setNome] = usaStato('');
  const [errore, setErrore] = usaStato('');
  const tutti = [...medici, ...nuovi.filter((n) => !medici.some((m) => m.id === n.id))];
  const aggiungi = async () => {
    const n = nome.trim(); if (!n) return;
    const gia = tutti.find((m) => m.nome.trim().toLowerCase() === n.toLowerCase());
    if (gia) { cambia(gia.id); setScrivi(false); setNome(''); return; }
    try {
      const r = await chiamaApi(zz.object({ id: zz.string() }).passthrough(), `/api/persone/${personaId}/medici`, postApi({ nome: n }));
      setNuovi((l) => [...l, { id: r.id, nome: n, specialita: '' }]); cambia(r.id); setScrivi(false); setNome(''); setErrore('');
    } catch (x) { setErrore(x instanceof Error ? x.message : 'Non riesco ad aggiungerlo'); }
  };
  if (scrivi) return <span className="sm-nuovo">
    <input autoFocus value={nome} aria-label="Nome del medico nuovo" placeholder="per esempio Dott.ssa Bianchi" onChange={(e) => setNome(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void aggiungi(); } if (e.key === 'Escape') setScrivi(false); }} />
    <button type="button" disabled={!nome.trim()} onClick={() => void aggiungi()}>Aggiungi</button>
    <button type="button" className="tf-link" onClick={() => setScrivi(false)}>annulla</button>
    {errore && <small role="alert">{errore}</small>}</span>;
  return <select value={val} aria-label={etichetta} onChange={(e) => (e.target.value === '+' ? setScrivi(true) : cambia(e.target.value))}>
    <option value="">{vuoto}</option>
    {tutti.map((m) => <option key={m.id} value={m.id}>{m.nome}{m.specialita ? ` · ${m.specialita}` : ''}</option>)}
    <option value="+">＋ Un altro medico…</option>
  </select>;
}
