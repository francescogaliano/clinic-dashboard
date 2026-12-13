/*
 * Copia nella cartella pubblica i file che servono alla pagina «Prova lettura»:
 * il worker di pdf.js, il motore OCR (WebAssembly), la lingua italiana e due
 * esempi INVENTATI (regola 1). Tutto viene servito dall'app stessa: nessun
 * file chiesto a servizi esterni. Si scaricano solo aprendo quella pagina.
 * I file copiati non vanno nel repository (vedi .gitignore).
 */
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const req = createRequire(import.meta.url);
const qui = dirname(fileURLToPath(import.meta.url));
const dest = join(qui, 'public', 'prova-lettura');
const pacchetto = (nome) => dirname(req.resolve(`${nome}/package.json`));
rmSync(dest, { recursive: true, force: true });
for (const d of ['pdfjs', 'ocr', 'ocr/core', 'ocr/lingua', 'esempi']) mkdirSync(join(dest, d), { recursive: true });

cpSync(join(pacchetto('pdfjs-dist'), 'build', 'pdf.worker.min.mjs'), join(dest, 'pdfjs', 'pdf.worker.min.mjs'));
cpSync(join(pacchetto('tesseract.js'), 'dist', 'worker.min.js'), join(dest, 'ocr', 'worker.min.js'));
const core = pacchetto('tesseract.js-core');
for (const f of readdirSync(core).filter((f) => f.endsWith('-lstm.wasm.js'))) cpSync(join(core, f), join(dest, 'ocr', 'core', f));
cpSync(join(pacchetto('@tesseract.js-data/ita'), '4.0.0_best_int', 'ita.traineddata.gz'), join(dest, 'ocr', 'lingua', 'ita.traineddata.gz'));
const corpus = join(qui, '..', '..', 'bench-lettura', 'corpus');
cpSync(join(corpus, 'validazione', 'lab_poliambulatorio_scansione.pdf'), join(dest, 'esempi', 'esami-scansione.pdf'));
cpSync(join(corpus, 'sviluppo', 'visita_cardiologica.pdf'), join(dest, 'esempi', 'visita.pdf'));
cpSync(join(corpus, 'sviluppo', 'ricetta_ecografia.pdf'), join(dest, 'esempi', 'ricetta.pdf'));
console.log('prova-lettura: file copiati in public/prova-lettura');
