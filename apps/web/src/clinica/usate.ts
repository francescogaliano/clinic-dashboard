/* Le cose usate per un sintomo: logica pura, prove in test/cure-usate.test.ts. La schermata è CureUsate.tsx. */
import type { Farmaco } from '@quadro/shared';
import { unitaDalNome } from './scorte';

/** Una cosa usata che non c'è ancora fra le cure: il nome, e che cos'è (una delle UNITA; vuoto = non si sa). */
export type Nuova = { nome: string; unita: string };
/** `nomi`: di quelle appena entrate nelle cure, se il resto del salvataggio va ripetuto. */
export type Usate = { gia: string[]; nuove: Nuova[]; nomi?: Record<string, string>;
  /** 0056: la dose presa per il sintomo, per nome (in minuscolo): può essere diversa da quella della cura */ dosi?: Record<string, string>;
  /** quella che si sta scrivendo: vale anche senza aver toccato «Aggiungi» */ bozza?: { nome: string; che: string | null } };
export const usateVuote = (): Usate => ({ gia: [], nuove: [] });
/** Che cos'è, proposto dal nome. */
export const proposta = (nome: string) => { const p = unitaDalNome(nome); return p === undefined ? null : ['capsule', 'bustine'].includes(p) ? 'compresse' : p === 'flaconcini' ? 'ml' : p === 'misurini' ? 'ml' : p; };
/** Le scelte con dentro anche quella lasciata a metà: se è già fra le cure si spunta quella, altrimenti è nuova. */
export function chiudi(u: Usate, farmaci: Farmaco[]): Usate {
  const { bozza, ...v } = u, n = bozza?.nome.trim(); if (!n) return v;
  const gia = farmaci.find((f) => f.nome.trim().toLowerCase() === n.toLowerCase());
  if (gia) return v.gia.includes(gia.id) ? v : { ...v, gia: [...v.gia, gia.id] };
  return v.nuove.some((x) => x.nome.toLowerCase() === n.toLowerCase()) ? v : { ...v, nuove: [...v.nuove, { nome: n, unita: bozza!.che ?? proposta(n) ?? '' }] };
}
export const nomiUsate = (u0: Usate, farmaci: Farmaco[]) => { const u = chiudi(u0, farmaci); return [...u.gia.map((id) => farmaci.find((f) => f.id === id)?.nome ?? u.nomi?.[id] ?? ''), ...u.nuove.map((n) => n.nome)].filter(Boolean); };

