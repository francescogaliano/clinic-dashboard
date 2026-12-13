import * as ort from 'onnxruntime-node';
import { readFileSync } from 'node:fs';
import { creaEmbedder } from './embedder.mjs';
for (const [m, prefisso] of [['e5', 'query: '], ['minilm', '']]) {
  const f = (x) => readFileSync(`modelli/${m}/${x}`);
  const t0 = performance.now();
  const inc = await creaEmbedder(ort, { modello: f('model_quantized.onnx'), tokenizer: JSON.parse(f('tokenizer.json')), tokenizerConfig: JSON.parse(f('tokenizer_config.json')), prefisso });
  const t1 = performance.now();
  const [a, b, c, d] = await inc(['Glicemia', 'Blood glucose', 'Colesterolo HDL', 'Colesterolo LDL']);
  const cos = (x, y) => x.reduce((s, v, i) => s + v * y[i], 0);
  console.log(m, 'carico ms', Math.round(t1 - t0), 'glicemia~blood glucose', cos(a, b).toFixed(3), 'HDL~LDL', cos(c, d).toFixed(3), 'glicemia~HDL', cos(a, c).toFixed(3));
}
