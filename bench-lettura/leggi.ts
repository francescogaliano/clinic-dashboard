/*
 * Legge tutto il corpus (PDF digitali e scansioni) e salva il modello intermedio
 * accanto ai file: gli estrattori si provano poi senza rileggere.
 *   cd bench-lettura && npx tsx leggi.ts
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createWorker } from 'tesseract.js';
import { leggiImmagini, leggiPdf } from '../packages/shared/src/lettura/lettori';

const req = createRequire(import.meta.url);
const dir = (p: string) => p.slice(0, p.lastIndexOf('/'));
const worker = await createWorker('ita', 1, {
  langPath: dir(req.resolve('@tesseract.js-data/ita/package.json')) + '/4.0.0_best_int',
  cachePath: '/tmp/tess-cache', gzip: true,
});
const tempi: Record<string, number> = {};
for (const insieme of ['sviluppo', 'validazione']) {
  const cartella = new URL(`./corpus/${insieme}/`, import.meta.url).pathname;
  for (const f of readdirSync(cartella).filter((f) => f.endsWith('.atteso.json'))) {
    const nome = f.replace('.atteso.json', '');
    let t = performance.now();
    const { doc, pagineSenzaTesto } = await leggiPdf(pdfjs as never, new Uint8Array(readFileSync(cartella + nome + '.pdf')));
    tempi[`${nome} pdf`] = performance.now() - t;
    writeFileSync(cartella + nome + '.pdf_testo.json', JSON.stringify(doc));
    /* la versione scansionata: il PDF non ha testo, si legge l'immagine */
    const scan = await leggiPdf(pdfjs as never, new Uint8Array(readFileSync(cartella + nome + '_scansione.pdf')));
    if (scan.pagineSenzaTesto.length !== scan.doc.pagine) throw new Error('la scansione non dovrebbe avere testo');
    const immagini = readdirSync(cartella).filter((x) => x.startsWith(nome + '_scansione') && x.endsWith('.png')).sort().map((x) => readFileSync(cartella + x));
    t = performance.now();
    const ocr = await leggiImmagini(worker as never, immagini);
    tempi[`${nome} ocr`] = performance.now() - t;
    writeFileSync(cartella + nome + '.ocr.json', JSON.stringify(ocr));
    console.log(insieme, nome, `pdf ${doc.righe.length} righe ${Math.round(tempi[`${nome} pdf`]!)} ms · ocr ${ocr.righe.length} righe ${Math.round(tempi[`${nome} ocr`]!)} ms`, ocr.avvisi.join(' '));
  }
}
await worker.terminate();
