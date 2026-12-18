/* Doc 33: i testi che il modello deve vedere (dizionario e banco), per calcolarli una volta con llama.cpp. */
import { readFileSync, writeFileSync } from 'node:fs';
import { NOMI } from '../packages/shared/src/normalizzazione/dizionario';
import { analizza } from '../packages/shared/src/normalizzazione/testo';
import { testoPerModello } from '../packages/shared/src/normalizzazione/semantico';
const casi = ['sviluppo', 'validazione'].flatMap((k) => JSON.parse(readFileSync(new URL(`../packages/shared/bench/dataset-${k}.json`, import.meta.url), 'utf8')));
const t = new Set([...NOMI.map((n) => testoPerModello(n.a)), ...casi.map((c: { nome: string; sezione?: string }) => testoPerModello(analizza(c.nome, { sezione: c.sezione })))].filter(Boolean));
writeFileSync('/tmp/testi-biomed.json', JSON.stringify([...t]));
console.log(t.size, [...t].some((x) => x.includes('\n')));
