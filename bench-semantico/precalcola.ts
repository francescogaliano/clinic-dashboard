/*
 * Precalcola, durante la build, gli embedding di tutti i nomi del dizionario.
 *   cd bench-semantico && npx tsx precalcola.ts
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { costruisciIndice } from '../packages/shared/src/normalizzazione/semantico';
import { MODELLI, embedder, type Modello } from './comune';

mkdirSync(new URL('../packages/shared/bench/indici/', import.meta.url), { recursive: true });
for (const m of Object.keys(MODELLI) as Modello[]) {
  const t0 = performance.now();
  const e = await embedder(m);
  const indice = await costruisciIndice(e.incorpora, MODELLI[m].nome, e.sha256);
  writeFileSync(new URL(`../packages/shared/bench/indici/${m}.json`, import.meta.url), JSON.stringify(indice));
  console.log(m, indice.nomi.length, 'nomi', Math.round(performance.now() - t0), 'ms', Math.round(JSON.stringify(indice).length / 1024), 'KB');
}
