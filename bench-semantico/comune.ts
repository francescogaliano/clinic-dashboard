/* Caricamento dei modelli dal disco (Node). Nel browser gli stessi byte arrivano dalla stessa origine dell'app. */
import * as ort from 'onnxruntime-node';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { creaEmbedder } from './embedder.mjs';

const SIM = 'task: sentence similarity | query: ';
export const MODELLI = {
  e5: { nome: 'Xenova/multilingual-e5-small (int8)', cartella: 'e5', prefisso: 'query: ', licenza: 'MIT' },
  minilm: { nome: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2 (int8)', cartella: 'minilm', prefisso: '', licenza: 'Apache-2.0' },
  /* doc 33: EmbeddingGemma 2, solo testo, export onnx-community (revisione daa72c5), prefisso della model card per la somiglianza */
  gemma2: { nome: 'onnx-community/embeddinggemma-2-ONNX (int8, 768)', cartella: 'gemma2', prefisso: SIM, licenza: 'Apache-2.0', file: 'model_quantized.onnx', dimensione: 768 },
  gemma2_256: { nome: 'onnx-community/embeddinggemma-2-ONNX (int8, 256)', cartella: 'gemma2', prefisso: SIM, licenza: 'Apache-2.0', file: 'model_quantized.onnx', dimensione: 256 },
  gemma2_q4: { nome: 'onnx-community/embeddinggemma-2-ONNX (q4, 768)', cartella: 'gemma2', prefisso: SIM, licenza: 'Apache-2.0', file: 'model_q4.onnx', dimensione: 768 },
} as const;
/** Solo i modelli scelti (es. SOLO=gemma2,gemma2_256): gli altri risultati restano quelli di prima. */
export const SCELTI = (process.env.SOLO?.split(',') ?? Object.keys(MODELLI)) as Modello[];
export type Modello = keyof typeof MODELLI;
type Voce = { nome: string; cartella: string; prefisso: string; licenza: string; file?: string; dimensione?: number };

export const file = (m: Modello, x: string) => readFileSync(new URL(`./modelli/${MODELLI[m].cartella}/${x}`, import.meta.url));

export async function embedder(m: Modello) {
  const v: Voce = MODELLI[m];
  const nomeFile = v.file ?? 'model_quantized.onnx';
  const modello = file(m, nomeFile);
  /* con i pesi in un file a parte (`.onnx_data`) la sessione si apre dal percorso; l'impronta resta quella dei pesi */
  const dati = existsSync(new URL(`./modelli/${v.cartella}/${nomeFile}_data`, import.meta.url)) ? file(m, nomeFile + '_data') : null;
  const inc = await creaEmbedder(ort, {
    dimensione: v.dimensione ?? 0,
    modello: dati ? new URL(`./modelli/${v.cartella}/${nomeFile}`, import.meta.url).pathname : modello, tokenizer: JSON.parse(file(m, 'tokenizer.json').toString()), tokenizerConfig: JSON.parse(file(m, 'tokenizer_config.json').toString()), prefisso: MODELLI[m].prefisso,
  }, { intraOpNumThreads: 1 });
  return { incorpora: inc as (t: string[]) => Promise<Float32Array[]>, sha256: createHash('sha256').update(dati ?? modello).digest('hex'), byte: modello.byteLength + (dati?.byteLength ?? 0) };
}
