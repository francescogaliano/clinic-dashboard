/* Doc 33: i testi che il modello biomedico deve vedere (dizionario e banco), con le istruzioni davanti, per calcolarli una volta con llama.cpp. */
import { readFileSync, writeFileSync } from 'node:fs';
import { NOMI } from '../packages/shared/src/normalizzazione/dizionario';
import { analizza } from '../packages/shared/src/normalizzazione/testo';
import { conUm, testoPerModello } from '../packages/shared/src/normalizzazione/semantico';
import { CERCA, DOC } from './comune';
const SIM = 'task: sentence similarity | query: ';
const casi = ['sviluppo', 'validazione'].flatMap((k) => JSON.parse(readFileSync(new URL(`../packages/shared/bench/dataset-${k}.json`, import.meta.url), 'utf8'))) as { nome: string; um?: string; sezione?: string }[];
const diz = NOMI.map((n) => [testoPerModello(n.a), n.voce.um] as const), ref = casi.map((c) => [testoPerModello(analizza(c.nome, { sezione: c.sezione })), c.um] as const);
const t = new Set<string>();
for (const [x, um] of diz) if (x) for (const u of [false, true]) { t.add(SIM + conUm(x, um, u)); t.add(DOC + conUm(x, um, u)); }
for (const [x, um] of ref) if (x) for (const u of [false, true]) { t.add(SIM + conUm(x, um, u)); t.add(CERCA + conUm(x, um, u)); }
writeFileSync('/tmp/testi-biomed.json', JSON.stringify([...t]));
console.log(t.size, [...t].some((x) => x.includes('\n')));
