/* Caricamento dei modelli dal disco (Node). Nel browser gli stessi byte arrivano dalla stessa origine dell'app. */
import * as ort from 'onnxruntime-node';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { creaEmbedder } from './embedder.mjs';

export const MODELLI = {
  e5: { nome: 'Xenova/multilingual-e5-small (int8)', cartella: 'e5', prefisso: 'query: ', licenza: 'MIT' },
  minilm: { nome: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2 (int8)', cartella: 'minilm', prefisso: '', licenza: 'Apache-2.0' },
} as const;
export type Modello = keyof typeof MODELLI;

export const file = (m: Modello, x: string) => readFileSync(new URL(`./modelli/${MODELLI[m].cartella}/${x}`, import.meta.url));

export async function embedder(m: Modello) {
  const modello = file(m, 'model_quantized.onnx');
  const inc = await creaEmbedder(ort, {
    modello, tokenizer: JSON.parse(file(m, 'tokenizer.json').toString()), tokenizerConfig: JSON.parse(file(m, 'tokenizer_config.json').toString()), prefisso: MODELLI[m].prefisso,
  }, { intraOpNumThreads: 1 });
  return { incorpora: inc as (t: string[]) => Promise<Float32Array[]>, sha256: createHash('sha256').update(modello).digest('hex'), byte: modello.byteLength };
}
