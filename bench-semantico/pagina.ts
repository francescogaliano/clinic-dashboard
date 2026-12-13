/*
 * Pagina di prova nel browser: tutto arriva dalla stessa origine (modello, wasm, indice).
 * Nessun indirizzo esterno: ONNX Runtime Web legge i suoi .wasm da /ort/.
 */
import * as ort from 'onnxruntime-web';
import { creaEmbedder } from './embedder.mjs';
import { normalizza, preparaSemantico, type IndiceSemantico } from '../packages/shared/src/normalizzazione';

declare global { interface Window { prova: (m: string, nomi: { nome: string; um?: string; sezione?: string }[]) => Promise<object> } }

ort.env.wasm.wasmPaths = '/ort/';
ort.env.wasm.numThreads = 1;

window.prova = async (m, nomi) => {
  const t0 = performance.now();
  let semantico = null, errore = null, tCarica = 0, tReferto = 0;
  try {
    const [modello, tokenizer, tokenizerConfig, indice] = await Promise.all([
      fetch(`/modelli/${m}/model_quantized.onnx`).then((r) => { if (!r.ok) throw new Error('modello non disponibile'); return r.arrayBuffer(); }),
      fetch(`/modelli/${m}/tokenizer.json`).then((r) => r.json()),
      fetch(`/modelli/${m}/tokenizer_config.json`).then((r) => r.json()),
      fetch(`/indici/${m}.json`).then((r) => r.json() as Promise<IndiceSemantico>),
    ]);
    const incorpora = await creaEmbedder(ort, { modello: new Uint8Array(modello), tokenizer, tokenizerConfig, prefisso: m === 'e5' ? 'query: ' : '' });
    tCarica = performance.now() - t0;
    const t1 = performance.now();
    semantico = await preparaSemantico(indice, incorpora, nomi);
    tReferto = performance.now() - t1;
  } catch (e) { errore = String(e); }
  /* senza modello il motore deterministico lavora lo stesso */
  const t2 = performance.now();
  const esiti = nomi.map((n) => normalizza(n, semantico ? { semantico, sogliaSemantica: 0.94, margineSemantico: 0 } : { fuzzy: true, sogliaFuzzy: 0.81, margine: 0 }));
  const tMotore = performance.now() - t2;
  return { errore, tCarica: Math.round(tCarica), tReferto: Math.round(tReferto), tMotore: Math.round(tMotore), stati: esiti.map((e) => e.stato) };
};
