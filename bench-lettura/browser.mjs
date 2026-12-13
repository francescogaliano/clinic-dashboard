/*
 * Misure nel browser: lettura e proposte per un PDF digitale e per una scansione,
 * CPU normale, 4x e 6x; controllo che nessuna richiesta esca dall'origine.
 *   cd bench-lettura && node browser.mjs
 */
import { createServer } from 'node:http';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const qui = new URL('./', import.meta.url).pathname;
await build({ entryPoints: [qui + 'pagina.ts'], bundle: true, format: 'esm', outfile: qui + 'dist/app.js', minify: true, logLevel: 'error', external: ['node:*', 'canvas', 'path', 'fs', 'url'] });
const TIPI = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.gz': 'application/gzip', '.pdf': 'application/pdf' };
const MAPPA = [['/pdfjs/', 'node_modules/pdfjs-dist/build/'], ['/tess/', 'node_modules/tesseract.js/dist/'], ['/tess-core/', 'node_modules/tesseract.js-core/'],
  ['/tess-lang/', 'node_modules/@tesseract.js-data/ita/4.0.0_best_int/'], ['/corpus/', 'corpus/']];
const server = createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/') { res.setHeader('content-type', 'text/html'); return res.end('<!doctype html><script type="module" src="/app.js"></script>'); }
  let p = u === '/app.js' ? qui + 'dist/app.js' : null;
  for (const [a, b] of MAPPA) if (u.startsWith(a)) p = qui + b + u.slice(a.length);
  if (!p || !existsSync(p)) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', TIPI[p.slice(p.lastIndexOf('.'))] ?? 'application/octet-stream');
  res.end(readFileSync(p));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origine = `http://127.0.0.1:${server.address().port}`;
const rss = () => Number(execSync("ps -C chrome,google-chrome -o rss= 2>/dev/null | awk '{s+=$1} END {print s}'").toString().trim() || 0) / 1024;

const risultati = [];
for (const lentezza of [1, 4, 6]) {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const pagina = await browser.newPage();
  const esterne = [];
  pagina.on('request', (r) => { if (!r.url().startsWith(origine) && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) esterne.push(r.url()); });
  pagina.on('pageerror', (e) => console.log('errore pagina', e.message));
  const cdp = await pagina.context().newCDPSession(pagina);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: lentezza });
  await pagina.goto(origine + '/');
  await pagina.waitForFunction(() => typeof window.leggi === 'function');
  const r0 = rss();
  for (const f of ['validazione/lab_poliambulatorio.pdf', 'validazione/lab_poliambulatorio_scansione.pdf', 'sviluppo/dimissione_medicina_scansione.pdf']) {
    const r = await pagina.evaluate((u) => window.leggi(u), '/corpus/' + f);
    const riga = { cpu: `${lentezza}x`, file: f, ...r, mbRamInPiu: Math.round(rss() - r0), richiesteEsterne: esterne.length };
    risultati.push(riga);
    console.log(JSON.stringify(riga));
  }
  await browser.close();
}
server.close();
const peso = (p) => readFileSync(qui + p).byteLength;
const scaricare = { appJs: peso('dist/app.js'), pdfWorker: peso('node_modules/pdfjs-dist/build/pdf.worker.min.mjs'), tessWorker: peso('node_modules/tesseract.js/dist/worker.min.js'),
  ocrCore: peso('node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js'), linguaIta: peso('node_modules/@tesseract.js-data/ita/4.0.0_best_int/ita.traineddata.gz') };
console.log('da scaricare (KB):', Object.fromEntries(Object.entries(scaricare).map(([k, v]) => [k, Math.round(v / 1024)])));
writeFileSync(qui + 'risultati-browser.json', JSON.stringify({ scaricare, risultati }, null, 1) + '\n');
