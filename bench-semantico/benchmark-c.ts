/*
 * Configurazione C (dizionario + regole + embedding locali) e, in piu', D (C + fuzzy).
 * Soglie tarate SOLO sullo sviluppo, numeri del rapporto dalla validazione.
 *   cd bench-semantico && npx tsx benchmark-c.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { preparaSemantico, type IndiceSemantico, type Opzioni } from '../packages/shared/src/normalizzazione';
import { misura, type Metriche } from '../packages/shared/bench/benchmark';
import type { Caso } from '../packages/shared/bench/genera-dataset';
import { existsSync } from 'node:fs';
import { MODELLI, SCELTI, conUnita, embedder } from './comune';

const leggi = <T>(p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8')) as T;
const sviluppo = leggi<Caso[]>('../packages/shared/bench/dataset-sviluppo.json');
const validazione = leggi<Caso[]>('../packages/shared/bench/dataset-validazione.json');
const B = leggi<{ taratura: { sogliaFuzzy: number; margine: number } }>('../packages/shared/bench/risultati.json').taratura;
const mb = (x: number) => Math.round(x / 1e5) / 10;

const PRIMA = new URL('../packages/shared/bench/risultati-semantico.json', import.meta.url);
const out: Record<string, unknown> = existsSync(PRIMA) ? JSON.parse(readFileSync(PRIMA, 'utf8')) : {};
for (const m of SCELTI) {
  const rss0 = process.memoryUsage().rss;
  const t0 = performance.now();
  const e = await embedder(m);
  const caricamento = performance.now() - t0;
  const rssModello = process.memoryUsage().rss - rss0;
  const indice = leggi<IndiceSemantico>(`../packages/shared/bench/indici/${m}.json`);
  if (indice.sha256Modello !== e.sha256) throw new Error('indice calcolato con un altro modello');

  /* tempo di un referto tipico: 40 nomi in un solo passaggio */
  const referto = validazione.slice(0, 40).map((c) => ({ nome: c.nome, um: c.um, sezione: c.sezione }));
  const t1 = performance.now();
  await preparaSemantico(indice, e.incorpora, referto, 5, conUnita(m));
  const msReferto = performance.now() - t1;

  const tutti = [...sviluppo, ...validazione].map((c) => ({ nome: c.nome, um: c.um, sezione: c.sezione }));
  const t2 = performance.now();
  const sem = await preparaSemantico(indice, e.incorpora, tutti, 5, conUnita(m));
  const msPerNome = (performance.now() - t2) / tutti.length;
  const rssPicco = process.memoryUsage().rss - rss0;

  const tara = (base: Opzioni) => {
    let meglio = { sogliaSemantica: 0.95, margineSemantico: 0.02 }, punti = -Infinity;
    for (let s = 0.8; s <= 0.991; s += 0.01) for (const mg of [0, 0.01, 0.02, 0.03, 0.05]) {
      const x = misura(sviluppo, { ...base, semantico: sem, sogliaSemantica: s, margineSemantico: mg });
      const p = x.suggeritiGiusti - 3 * x.suggerimentiSbagliati - 10 * x.falsiAccorpamentiAutomatici;
      if (p > punti) { punti = p; meglio = { sogliaSemantica: Math.round(s * 100) / 100, margineSemantico: mg }; }
    }
    return meglio;
  };
  const tC = tara({});
  const tD = tara({ fuzzy: true, ...B });
  const ris: Record<string, { taratura: object; sviluppo: Metriche; validazione: Metriche }> = {};
  for (const [k, o, t] of [['C', {}, tC], ['D', { fuzzy: true, ...B }, tD]] as const) {
    const op = { ...o, semantico: sem, ...t };
    ris[k] = { taratura: t, sviluppo: misura(sviluppo, op), validazione: misura(validazione, op) };
  }
  out[m] = { modello: MODELLI[m].nome, licenza: MODELLI[m].licenza, byteModello: e.byte, sha256: e.sha256, msCaricamento: Math.round(caricamento),
    msReferto40: Math.round(msReferto), msPerNomeBatch: Math.round(msPerNome * 10) / 10, mbRamModello: mb(rssModello), mbRamPicco: mb(rssPicco), risultati: ris };

  const riga = (k: string, x: Metriche) => `| ${m} ${k} | ${x.precisione} | ${x.recall} | ${x.falsiAccorpamentiAutomatici} | ${x.suggerimentiSbagliati} | ${x.mancati} | ${x.astensioneCorretta} | ${x.top3} |`;
  console.log(`\n${m}: ${mb(e.byte)} MB, caricamento ${Math.round(caricamento)} ms, referto 40 nomi ${Math.round(msReferto)} ms, RAM modello ~${mb(rssModello)} MB (picco ${mb(rssPicco)}), tarature C ${JSON.stringify(tC)} D ${JSON.stringify(tD)}`);
  for (const [k, x] of Object.entries(ris)) { console.log(riga(`${k} svil.`, x.sviluppo)); console.log(riga(`${k} valid.`, x.validazione)); }
  for (const [k, x] of Object.entries(ris)) {
    console.log(`${m} ${k} valid. per tipo:`, Object.entries(x.validazione.perTipo).map(([t, v]) => `${t} ${v.giusti}/${v.casi}`).join(' · '));
    const sbagli = x.validazione.errori.filter((r) => r.stato === 'SUGGESTED_MATCH' || r.stato === 'EXACT_MATCH');
    console.log(`  proposte sbagliate (${sbagli.length}):`, sbagli.map((r) => `${r.nome} ${r.um ?? ''} -> ${r.voce} (atteso ${r.atteso})`).join(' | '));
  }
}
writeFileSync(new URL('../packages/shared/bench/risultati-semantico.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
