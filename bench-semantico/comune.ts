/* Caricamento dei modelli dal disco (Node). Nel browser gli stessi byte arrivano dalla stessa origine dell'app. */
import * as ort from 'onnxruntime-node';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { creaEmbedder } from './embedder.mjs';

const SIM = 'task: sentence similarity | query: ';
/* ricerca: chi cerca e cio' che e' cercato hanno istruzioni diverse (model card) */
export const CERCA = 'task: search result | query: ', DOC = 'title: none | text: ';
export const MODELLI = {
  e5: { nome: 'Xenova/multilingual-e5-small (int8)', cartella: 'e5', prefisso: 'query: ', licenza: 'MIT' },
  minilm: { nome: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2 (int8)', cartella: 'minilm', prefisso: '', licenza: 'Apache-2.0' },
  /* doc 33: EmbeddingGemma 2, solo testo, export onnx-community (revisione daa72c5), prefisso della model card per la somiglianza */
  gemma2: { nome: 'onnx-community/embeddinggemma-2-ONNX (int8, 768)', cartella: 'gemma2', prefisso: SIM, licenza: 'Apache-2.0', file: 'model_quantized.onnx', dimensione: 768 },
  gemma2_256: { nome: 'onnx-community/embeddinggemma-2-ONNX (int8, 256)', cartella: 'gemma2', prefisso: SIM, licenza: 'Apache-2.0', file: 'model_quantized.onnx', dimensione: 256 },
  gemma2_q4: { nome: 'onnx-community/embeddinggemma-2-ONNX (q4, 768)', cartella: 'gemma2', prefisso: SIM, licenza: 'Apache-2.0', file: 'model_q4.onnx', dimensione: 768 },
  /* doc 33: EmbeddingGemma for Biomedicine (HAI-DEF), copia ggml-org Q8_0 letta con llama.cpp; vettori calcolati una volta (vedi testi-biomed.ts) */
  /* secondo giro: con l'unita' (U) e con le istruzioni di ricerca (R) */
  gemma2_u: { nome: 'EmbeddingGemma 2 int8 768, con unita', cartella: 'gemma2', prefisso: SIM, licenza: 'Apache-2.0', file: 'model_quantized.onnx', dimensione: 768, unita: true },
  gemma2_ur: { nome: 'EmbeddingGemma 2 int8 768, con unita, ricerca', cartella: 'gemma2', prefisso: CERCA, prefissoIndice: DOC, licenza: 'Apache-2.0', file: 'model_quantized.onnx', dimensione: 768, unita: true },
  biomed_u: { nome: 'biomed Q8_0 768, con unita', cartella: 'biomed', prefisso: SIM, licenza: 'HAI-DEF', file: 'embeddinggemma-biomed-Q8_0.gguf', dimensione: 768, gia: true, unita: true },
  biomed_ur: { nome: 'biomed Q8_0 768, con unita, ricerca', cartella: 'biomed', prefisso: CERCA, prefissoIndice: DOC, licenza: 'HAI-DEF', file: 'embeddinggemma-biomed-Q8_0.gguf', dimensione: 768, gia: true, unita: true },
  biomed: { nome: 'ggml-org/embeddinggemma-biomed-GGUF (Q8_0, 768)', cartella: 'biomed', prefisso: SIM, licenza: 'HAI-DEF', file: 'embeddinggemma-biomed-Q8_0.gguf', dimensione: 768, gia: true },
  biomed_256: { nome: 'ggml-org/embeddinggemma-biomed-GGUF (Q8_0, 256)', cartella: 'biomed', prefisso: SIM, licenza: 'HAI-DEF', file: 'embeddinggemma-biomed-Q8_0.gguf', dimensione: 256, gia: true },
} as const;
/** Solo i modelli scelti (es. SOLO=gemma2,gemma2_256): gli altri risultati restano quelli di prima. */
export const SCELTI = (process.env.SOLO?.split(',') ?? Object.keys(MODELLI)) as Modello[];
export type Modello = keyof typeof MODELLI;
type Voce = { nome: string; cartella: string; prefisso: string; prefissoIndice?: string; licenza: string; file?: string; dimensione?: number; gia?: boolean; unita?: boolean };
export const conUnita = (m: Modello) => Boolean((MODELLI[m] as Voce).unita);

export const file = (m: Modello, x: string) => readFileSync(new URL(`./modelli/${MODELLI[m].cartella}/${x}`, import.meta.url));

export async function embedder(m: Modello) {
  const v: Voce = MODELLI[m];
  const nomeFile = v.file ?? 'model_quantized.onnx';
  const modello = file(m, nomeFile);
  if (v.gia) {
    /* vettori gia' calcolati con llama.cpp (prefisso compreso): qui si leggono e, se serve, si troncano */
    const tutti = JSON.parse(file(m, 'vettori.json').toString()) as Record<string, number[]>;
    const D = v.dimensione ?? 768;
    const da = (p: string) => async (testi: string[]) => testi.map((t) => {
      const x = tutti[p + t]; if (!x) throw new Error('vettore mancante: ' + t);
      const w = Float32Array.from(x.slice(0, D)); const n = Math.hypot(...w) || 1; return w.map((y) => y / n);
    });
    const incorpora = da(v.prefisso), indicizza = da(v.prefissoIndice ?? v.prefisso);
    return { incorpora, indicizza, sha256: createHash('sha256').update(modello).digest('hex'), byte: modello.byteLength };
  }
  /* con i pesi in un file a parte (`.onnx_data`) la sessione si apre dal percorso; l'impronta resta quella dei pesi */
  const dati = existsSync(new URL(`./modelli/${v.cartella}/${nomeFile}_data`, import.meta.url)) ? file(m, nomeFile + '_data') : null;
  const inc = await creaEmbedder(ort, {
    dimensione: v.dimensione ?? 0,
    modello: dati ? new URL(`./modelli/${v.cartella}/${nomeFile}`, import.meta.url).pathname : modello, tokenizer: JSON.parse(file(m, 'tokenizer.json').toString()), tokenizerConfig: JSON.parse(file(m, 'tokenizer_config.json').toString()), prefisso: '',
  }, { intraOpNumThreads: 1 }) as (t: string[]) => Promise<Float32Array[]>;
  const con = (p: string) => (testi: string[]) => inc(testi.map((x) => p + x));
  return { incorpora: con(v.prefisso), indicizza: con(v.prefissoIndice ?? v.prefisso), sha256: createHash('sha256').update(dati ?? modello).digest('hex'), byte: modello.byteLength + (dati?.byteLength ?? 0) };
}
