/*
 * Doc 33 · I due modelli del confronto, nel telefono. Si scaricano da Hugging Face solo quando l'amministratore
 * preme il pulsante (Hugging Face vede l'indirizzo IP, mai il referto), a revisioni fisse; poi restano nella cache
 * del browser. Il referto non esce mai dal dispositivo: i vettori si calcolano qui.
 *   - biomedico: EmbeddingGemma for Biomedicine (licenza HAI-DEF), copia ggml-org Q8_0, letta con llama.cpp in WebAssembly;
 *   - Gemma 2: EmbeddingGemma 2 (Apache 2.0), export onnx-community int8, con ONNX Runtime Web.
 * Istruzioni della model card: «task: search result | query: » per il referto (l'indice e' gia' calcolato con «title: none | text: »).
 */
import type { Incorpora } from '@quadro/shared/normalizzazione';

const BASE = '/prova-lettura';
const CERCA = 'task: search result | query: ';
const HF = 'https://huggingface.co';
const BIOMED = `${HF}/ggml-org/embeddinggemma-biomed-GGUF/resolve/40155151d59681797c8a9500ee9ec8bc0bb91c2e/embeddinggemma-biomed-Q8_0.gguf`;
const GEMMA = `${HF}/onnx-community/embeddinggemma-2-ONNX/resolve/daa72c51243991dfcaf9f9137d2c573d8f7790c0`;

export type Avanzamento = (parte: string, fatti: number, totale: number) => void;
const unitaria = (v: Float32Array) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };

/** Un file grande dalla cache del browser, o scaricato una volta con l'avanzamento. */
async function scarica(url: string, parte: string, av: Avanzamento): Promise<Uint8Array> {
  const cache = await caches.open('quadro-modelli');
  const gia = await cache.match(url);
  if (gia) return new Uint8Array(await gia.arrayBuffer());
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`${parte}: download non riuscito (${r.status})`);
  const totale = Number(r.headers.get('content-length')) || 0, pezzi: Uint8Array[] = [];
  let fatti = 0;
  for (const lettore = r.body.getReader(); ;) {
    const { done, value } = await lettore.read();
    if (done) break;
    pezzi.push(value); fatti += value.byteLength; av(parte, fatti, totale);
  }
  const tutto = new Uint8Array(fatti);
  let i = 0; for (const p of pezzi) { tutto.set(p, i); i += p.byteLength; }
  await cache.put(url, new Response(tutto)).catch(() => undefined);
  return tutto;
}

export async function biomedico(av: Avanzamento): Promise<Incorpora> {
  const { Wllama } = await import('@wllama/wllama');
  const w = new Wllama({ default: `${BASE}/wllama/wllama.wasm`, 'single-thread/wllama.wasm': `${BASE}/wllama/wllama.wasm` });
  await w.loadModelFromUrl(BIOMED, { embeddings: true, n_ctx: 512, progressCallback: ({ loaded, total }: { loaded: number; total: number }) => av('Modello biomedico', loaded, total) } as never);
  return async (testi) => {
    const r = await w.createEmbedding({ input: testi.map((t) => CERCA + t) });
    return r.data.map((d) => unitaria(Float32Array.from(d.embedding as number[])));
  };
}

export async function gemma2(av: Avanzamento): Promise<Incorpora> {
  const ort = await import('onnxruntime-web/wasm');
  ort.env.wasm.wasmPaths = `${BASE}/ort/`;
  ort.env.wasm.numThreads = 1;
  const { Tokenizer } = await import('@huggingface/tokenizers');
  const [modello, dati, tok, conf] = [await scarica(`${GEMMA}/onnx/model_quantized.onnx`, 'Gemma 2', av), await scarica(`${GEMMA}/onnx/model_quantized.onnx_data`, 'Gemma 2', av),
    await scarica(`${GEMMA}/tokenizer.json`, 'Gemma 2, parole', av), await scarica(`${GEMMA}/tokenizer_config.json`, 'Gemma 2, parole', av)];
  const t = new Tokenizer(JSON.parse(new TextDecoder().decode(tok)), JSON.parse(new TextDecoder().decode(conf)));
  const s = await ort.InferenceSession.create(modello, { externalData: [{ path: 'model_quantized.onnx_data', data: dati }] });
  return async (testi) => {
    const enc = testi.map((x) => t.encode(CERCA + x, { add_special_tokens: true }).ids);
    const L = Math.max(...enc.map((x) => x.length)), n = enc.length;
    const ids = new BigInt64Array(n * L), mask = new BigInt64Array(n * L);
    enc.forEach((x, i) => x.forEach((id, j) => { ids[i * L + j] = BigInt(id); mask[i * L + j] = 1n; }));
    const vuoto = () => new ort.Tensor('float32', new Float32Array(0), [0, 512]);
    const out = await s.run({ input_ids: new ort.Tensor('int64', ids, [n, L]), attention_mask: new ort.Tensor('int64', mask, [n, L]), image_features: vuoto(), video_features: vuoto(), audio_features: vuoto() });
    const S = out.sentence_embedding!, D = S.dims[1]!, dati_ = S.data as Float32Array;
    return enc.map((_, i) => unitaria(dati_.slice(i * D, i * D + D)));
  };
}
