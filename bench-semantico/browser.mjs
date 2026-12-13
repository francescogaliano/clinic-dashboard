/*
 * Misure nel browser (Chrome headless): caricamento, tempo per referto, memoria,
 * con CPU rallentata (4x ~ telefono medio, 6x ~ telefono economico) e controllo
 * che durante l'elaborazione nessuna richiesta esca dall'origine dell'app.
 *   cd bench-semantico && node browser.mjs
 */
import { createServer } from 'node:http';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const qui = new URL('./', import.meta.url).pathname;
await build({ entryPoints: [qui + 'pagina.ts'], bundle: true, format: 'esm', outfile: qui + 'dist/app.js', minify: true, logLevel: 'error', external: ['node:*'] });
const appByte = readFileSync(qui + 'dist/app.js').byteLength;

const TIPI = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.onnx': 'application/octet-stream', '.html': 'text/html' };
let negaModello = false;
const server = createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  let p = null;
  if (u === '/') { res.setHeader('content-type', 'text/html'); return res.end('<!doctype html><script type="module" src="/app.js"></script>'); }
  if (u === '/app.js') p = qui + 'dist/app.js';
  else if (u.startsWith('/ort/')) p = qui + 'node_modules/onnxruntime-web/dist/' + u.slice(5);
  else if (u.startsWith('/modelli/')) p = negaModello && u.endsWith('.onnx') ? null : qui + u.slice(1);
  else if (u.startsWith('/indici/')) p = qui + '../packages/shared/bench/indici/' + u.slice(8);
  if (!p || !existsSync(p)) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', TIPI[p.slice(p.lastIndexOf('.'))] ?? 'application/octet-stream');
  res.end(readFileSync(p));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origine = `http://127.0.0.1:${server.address().port}`;

const casi = JSON.parse(readFileSync(qui + '../packages/shared/bench/dataset-validazione.json', 'utf8')).slice(0, 40)
  .map(({ nome, um, sezione }) => ({ nome, um, sezione }));
const rssChrome = () => Number(execSync("ps -C chrome,chrome_crashpad,google-chrome -o rss= 2>/dev/null | awk '{s+=$1} END {print s}'").toString().trim() || 0) / 1024;

const risultati = [];
for (const [m, lentezza, nega] of [['e5', 1, false], ['e5', 4, false], ['e5', 6, false], ['minilm', 1, false], ['minilm', 4, false], ['minilm', 6, false], ['e5', 4, true]]) {
  negaModello = nega;
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const pagina = await browser.newPage();
  const esterne = [];
  pagina.on('request', (r) => { if (!r.url().startsWith(origine)) esterne.push(r.url()); });
  const cdp = await pagina.context().newCDPSession(pagina);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: lentezza });
  await pagina.goto(origine + '/');
  await pagina.waitForFunction(() => typeof window.prova === 'function');
  const rss0 = rssChrome();
  const r = await pagina.evaluate(([m, c]) => window.prova(m, c), [m, casi]);
  const { metrics } = await cdp.send('Performance.getMetrics').catch(() => ({ metrics: [] }));
  await cdp.send('Performance.enable');
  const heap = (await cdp.send('Performance.getMetrics')).metrics.find((x) => x.name === 'JSHeapUsedSize')?.value ?? 0;
  const riga = { modello: m, cpu: `${lentezza}x`, senzaModello: nega, ...r, mbRamChrome: Math.round(rssChrome() - rss0), mbHeapJs: Math.round(heap / 1e6), richiesteEsterne: esterne };
  risultati.push(riga);
  console.log(JSON.stringify(riga));
  await browser.close();
}
server.close();
writeFileSync(qui + '../packages/shared/bench/risultati-browser.json', JSON.stringify({ appByteMinimizzato: appByte, risultati }, null, 1) + '\n');
console.log('app.js minimizzato', Math.round(appByte / 1024), 'KB');
