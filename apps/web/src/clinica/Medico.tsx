/*
 * I medici hanno un aspetto loro (13/12/2026): un CERCHIO con le iniziali, mentre visite, esami e cure
 * sono riquadri. Il cerchio dice «persona»; il colore è quello dell'area della sua specialità, così il
 * cardiologo ha il rosso del cuore come le sue visite.
 */
import type { CSSProperties } from 'react';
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
