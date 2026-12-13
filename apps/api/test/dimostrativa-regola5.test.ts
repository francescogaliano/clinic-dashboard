/**
 * Regola 5 anche per i testi che scriviamo noi: le spiegazioni dei parametri nel profilo
 * dimostrativo dicono cosa si misura, non come giudicarlo. Niente soglie, niente «normale»,
 * niente «più alto è meglio», niente rischi (prova con due caregiver, 13/12/2026: la spiegazione
 * dell'LDL parlava di «rischio per il cuore»).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const FILE = ['fixture-dimostrativa.json', 'fixture-dimostrativa-v12.json'];
const GIUDIZI = [
  /normal/i, /meglio/i, /peggio/i, /rischi/i, /\bgrav/i, /pericol/i, /preoccup/i, /allarm/i,
  /\bsopra (il |i )?[\d−-]/i, /\bsotto (il |i |la )?[\d−-]/i, /[≥≤]/, /target/i, /conclamat/i, /si sospetta/i,
  /\bprobabil/i, /si parla di/i, /\bindica(no)?\b/i, /danneggi/i, /sofferent/i, /\bcausa\b/i, /\balt[oa]\b/i, /\bbass[oa]\b/i,
  /elevat/i, /ridott/i, /insufficien/i, /anomal/i, /fuori/i,
];
const ECCEZIONI = [/soffiare fuori/i, /spinge fuori/i, /toni gravi/i, /il volume più basso/i];

describe('regola 5 nei testi dimostrativi', () => {
  for (const f of FILE) {
    it(`${f}: le spiegazioni dei parametri non giudicano i valori`, () => {
      const d = JSON.parse(readFileSync(new URL(`../../../scripts/${f}`, import.meta.url), 'utf8')) as { analiti: { n: string; spiega?: string }[] };
      const sbagliate = d.analiti
        .filter((a) => a.spiega)
        .map((a) => ({ n: a.n, s: ECCEZIONI.reduce((t, e) => t.replace(e, ''), a.spiega!) }))
        .filter((a) => GIUDIZI.some((g) => g.test(a.s)))
        .map((a) => `${a.n}: ${a.s}`);
      expect(sbagliate).toEqual([]);
    });
  }
});
