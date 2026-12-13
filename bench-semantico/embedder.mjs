/*
 * Embedder minimo, uguale in Node e nel browser: tokenizzatore (tokenizers.js) +
 * ONNX Runtime + media dei token (mean pooling) + normalizzazione L2.
 * I file del modello arrivano come byte: chi chiama decide da dove (disco, stessa
 * origine dell'app). Nessun download automatico da servizi esterni.
 */
import { Tokenizer } from '@huggingface/tokenizers';

export async function creaEmbedder(ort, { modello, tokenizer, tokenizerConfig, prefisso = '' }, opzioniSessione = {}) {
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
    const out = await sessione.run(feeds);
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
