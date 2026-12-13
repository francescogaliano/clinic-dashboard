/*
 * Benchmark del motore di normalizzazione.
 *
 *   npx tsx packages/shared/bench/benchmark.ts            (A e B; C quando c'e' il motore semantico)
 *
 * Configurazioni:
 *   A  dizionario e regole deterministiche
 *   B  A + somiglianza approssimata (fuzzy), soglie tarate SOLO sul dataset di sviluppo
 *   C  A + embedding locali (tappa 2, modulo separato)
 *
 * Le soglie si scelgono sullo sviluppo; i numeri del rapporto sono quelli della validazione.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizza, NOMI, DIZIONARIO, VERSIONE_DIZIONARIO, type Opzioni, type Esito } from '../src/normalizzazione';
import type { Caso } from './genera-dataset';

const qui = dirname(fileURLToPath(import.meta.url));
const carica = (f: string) => JSON.parse(readFileSync(join(qui, f), 'utf8')) as Caso[];

export type Metriche = {
  casi: number; conVoce: number; senzaVoce: number;
  esatti: number; esattiGiusti: number; suggeriti: number; suggeritiGiusti: number;
  /** precisione di tutto cio' che il sistema abbina o propone */
  precisione: number; precisioneAutomatica: number; recall: number;
  falsiAccorpamentiAutomatici: number; suggerimentiSbagliati: number;
  mancati: number; astensioneCorretta: number; top3: number;
  perTipo: Record<string, { casi: number; giusti: number }>;
  errori: { nome: string; um?: string; sezione?: string; atteso: string | null; stato: string; voce: string | null; candidati: string[] }[];
  msPerNome: number;
};

const r3 = (x: number) => Math.round(x * 1000) / 1000;

export function misura(casi: Caso[], o: Opzioni): Metriche {
  let esatti = 0, esattiGiusti = 0, suggeriti = 0, suggeritiGiusti = 0, falsiAuto = 0, suggSbagliati = 0, mancati = 0, astenuti = 0, top3 = 0;
  const perTipo: Metriche['perTipo'] = {};
  const errori: Metriche['errori'] = [];
  const conVoce = casi.filter((c) => c.atteso).length;
  const t0 = performance.now();
  const esiti: Esito[] = casi.map((c) => normalizza({ nome: c.nome, um: c.um, sezione: c.sezione }, o));
  const ms = (performance.now() - t0) / casi.length;

  casi.forEach((c, i) => {
    const e = esiti[i]!;
    const ids = e.candidati.map((x) => x.voce);
    let giusto: boolean;
    if (e.stato === 'EXACT_MATCH') { esatti++; if (e.voce === c.atteso) esattiGiusti++; else falsiAuto++; }
    if (e.stato === 'SUGGESTED_MATCH') { suggeriti++; if (e.voce === c.atteso) suggeritiGiusti++; else suggSbagliati++; }
    if (c.atteso) {
      giusto = (e.stato === 'EXACT_MATCH' || e.stato === 'SUGGESTED_MATCH') && e.voce === c.atteso;
      if (!giusto && (e.stato === 'UNKNOWN' || e.stato === 'AMBIGUOUS')) mancati++;
      if (ids.slice(0, 3).includes(c.atteso)) top3++;
    } else {
      giusto = e.stato === 'UNKNOWN' || e.stato === 'AMBIGUOUS';
      if (giusto && c.accettabili) giusto = c.accettabili.every((a) => ids.includes(a)) || e.stato === 'UNKNOWN';
      if (e.stato === 'UNKNOWN' || e.stato === 'AMBIGUOUS') astenuti++;
    }
    const t = (perTipo[c.tipo] ??= { casi: 0, giusti: 0 });
    t.casi++; if (giusto) t.giusti++;
    if (!giusto) errori.push({ nome: c.nome, um: c.um, sezione: c.sezione, atteso: c.atteso, stato: e.stato, voce: e.voce, candidati: ids.slice(0, 3) });
  });

  const emessi = esatti + suggeriti;
  return {
    casi: casi.length, conVoce, senzaVoce: casi.length - conVoce,
    esatti, esattiGiusti, suggeriti, suggeritiGiusti,
    precisione: r3(emessi ? (esattiGiusti + suggeritiGiusti) / emessi : 1),
    precisioneAutomatica: r3(esatti ? esattiGiusti / esatti : 1),
    recall: r3((esattiGiusti + suggeritiGiusti) / conVoce),
    falsiAccorpamentiAutomatici: falsiAuto, suggerimentiSbagliati: suggSbagliati,
    mancati, astensioneCorretta: r3(astenuti / (casi.length - conVoce)), top3: r3(top3 / conVoce),
    perTipo, errori, msPerNome: r3(ms),
  };
}

/* taratura su sviluppo: piu' proposte giuste possibili, ogni proposta sbagliata pesa come tre giuste */
export function tara(casi: Caso[]): { sogliaFuzzy: number; margine: number } {
  let meglio = { sogliaFuzzy: 0.9, margine: 0.05 }, punti = -Infinity;
  for (let s = 0.7; s <= 0.951; s += 0.01) {
    for (const m of [0, 0.02, 0.04, 0.06, 0.08]) {
      const x = misura(casi, { fuzzy: true, sogliaFuzzy: s, margine: m });
      const p = x.suggeritiGiusti - 3 * x.suggerimentiSbagliati - 10 * x.falsiAccorpamentiAutomatici;
      if (p > punti) { punti = p; meglio = { sogliaFuzzy: r3(s), margine: m }; }
    }
  }
  return meglio;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const sviluppo = carica('dataset-sviluppo.json');
  const validazione = carica('dataset-validazione.json');
  const taratura = tara(sviluppo);

  const configurazioni: Record<string, Opzioni> = { A: {}, B: { fuzzy: true, ...taratura } };
  const risultati: Record<string, { sviluppo: Metriche; validazione: Metriche }> = {};
  for (const [k, o] of Object.entries(configurazioni)) risultati[k] = { sviluppo: misura(sviluppo, o), validazione: misura(validazione, o) };

  const dizionarioByte = Buffer.byteLength(JSON.stringify(DIZIONARIO));
  const rapporto = {
    data: new Date().toISOString(), dizionario: VERSIONE_DIZIONARIO, voci: DIZIONARIO.length, nomi: NOMI.length, dizionarioByte,
    taratura, memoriaHeapMB: r3(process.memoryUsage().heapUsed / 1e6), risultati,
  };
  writeFileSync(join(qui, 'risultati.json'), JSON.stringify(rapporto, null, 1) + '\n');

  const riga = (k: string, m: Metriche) => `| ${k} | ${m.casi} | ${m.precisione} | ${m.precisioneAutomatica} | ${m.recall} | ${m.falsiAccorpamentiAutomatici} | ${m.suggerimentiSbagliati} | ${m.mancati} | ${m.astensioneCorretta} | ${m.top3} | ${m.msPerNome} |`;
  console.log(`dizionario ${VERSIONE_DIZIONARIO}: ${DIZIONARIO.length} voci, ${NOMI.length} nomi, ${(dizionarioByte / 1024).toFixed(1)} KB; taratura B (sviluppo): ${JSON.stringify(taratura)}`);
  console.log('| conf | casi | precisione | prec. automatica | recall | falsi accorp. auto | sugg. sbagliati | mancati | astensione | top-3 | ms/nome |');
  for (const [k, x] of Object.entries(risultati)) { console.log(riga(`${k} sviluppo`, x.sviluppo)); console.log(riga(`${k} validazione`, x.validazione)); }
  for (const [k, x] of Object.entries(risultati)) {
    console.log(`\n${k} validazione, per tipo:`, Object.entries(x.validazione.perTipo).map(([t, v]) => `${t} ${v.giusti}/${v.casi}`).join(' · '));
    console.log(`${k} validazione, errori (${x.validazione.errori.length}):`);
    for (const e of x.validazione.errori) console.log(`  ${JSON.stringify(e.nome)} ${e.um ?? ''} ${e.sezione ?? ''} -> atteso ${e.atteso} | ${e.stato} ${e.voce ?? ''} [${e.candidati.join(', ')}]`);
  }
}
