/*
 * Embedder minimo, uguale in Node e nel browser: tokenizzatore (tokenizers.js) +
 * ONNX Runtime + media dei token (mean pooling) + normalizzazione L2.
 * I file del modello arrivano come byte: chi chiama decide da dove (disco, stessa
 * origine dell'app). Nessun download automatico da servizi esterni.
 */
import { Tokenizer } from '@huggingface/tokenizers';

/*
 * 18/12/2026, EmbeddingGemma 2 (doc 33): il modello restituisce gia' il vettore della frase (`sentence_embedding`,
 * con le sue proiezioni); gli ingressi per immagini, video e audio si passano vuoti. `dimensione` tronca il vettore
 * (Matryoshka: i primi N valori) e lo rinormalizza.
 */
export async function creaEmbedder(ort, { modello, tokenizer, tokenizerConfig, prefisso = '', dimensione = 0 }, opzioniSessione = {}) {
  const tok = new Tokenizer(tokenizer, tokenizerConfig);
  const sessione = await ort.InferenceSession.create(modello, opzioniSessione);
  const nomiIngresso = sessione.inputNames;
  return async function incorpora(testi) {
    const enc = testi.map((t) => tok.encode(prefisso + t, { add_special_tokens: true }).ids);
    const L = Math.max(...enc.map((x) => x.length));
    const n = enc.length;
    const ids = new BigInt64Array(n * L), mask = new BigInt64Array(n * L), tipo = new BigInt64Array(n * L);
    enc.forEach((x, i) => x.forEach((id, j) => { ids[i * L + j] = BigInt(id); mask[i * L + j] = 1n; }));
    const feeds = {};
    if (nomiIngresso.includes('input_ids')) feeds.input_ids = new ort.Tensor('int64', ids, [n, L]);
    if (nomiIngresso.includes('attention_mask')) feeds.attention_mask = new ort.Tensor('int64', mask, [n, L]);
    if (nomiIngresso.includes('token_type_ids')) feeds.token_type_ids = new ort.Tensor('int64', tipo, [n, L]);
    for (const k of ['image_features', 'video_features', 'audio_features']) if (nomiIngresso.includes(k)) feeds[k] = new ort.Tensor('float32', new Float32Array(0), [0, 512]);
    const out = await sessione.run(feeds);
    if (out.sentence_embedding) {
      const S = out.sentence_embedding, Dp = S.dims[1], D = dimensione || Dp;
      return enc.map((_, i) => {
        const v = Float32Array.from(S.data.subarray(i * Dp, i * Dp + D));
        const norma = Math.hypot(...v) || 1;
        for (let d = 0; d < D; d++) v[d] /= norma;
        return v;
      });
    }
    const h = out.last_hidden_state ?? out[sessione.outputNames[0]];
    const D = h.dims[2];
    const dati = h.data;
    return enc.map((x, i) => {
      const v = new Float32Array(D);
      for (let j = 0; j < x.length; j++) for (let d = 0; d < D; d++) v[d] += dati[(i * L + j) * D + d];
      let norma = 0;
      for (let d = 0; d < D; d++) { v[d] /= x.length; norma += v[d] * v[d]; }
      norma = Math.sqrt(norma) || 1;
      for (let d = 0; d < D; d++) v[d] /= norma;
      return v;
    });
  };
}
