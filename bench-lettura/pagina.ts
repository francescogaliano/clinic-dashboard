/*
 * Pagina di prova nel browser: pdf.js, tesseract.js, lingua italiana e motore OCR arrivano
 * tutti dalla stessa origine. Un PDF digitale si legge dal testo; se non ne ha, si disegna
 * ogni pagina e la si passa all'OCR.
 */
import * as pdfjs from 'pdfjs-dist';
import { createWorker } from 'tesseract.js';
import { leggiImmagini, leggiPdf } from '../packages/shared/src/lettura/lettori';
import { estrai, bozza } from '../packages/shared/src/lettura';

declare global { interface Window { leggi: (url: string) => Promise<object> } }
pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';

let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
window.leggi = async (url) => {
  const t0 = performance.now();
  const dati = new Uint8Array(await (await fetch(url)).arrayBuffer());
  let { doc, pagineSenzaTesto } = await leggiPdf(pdfjs as never, dati.slice());
  let tOcrCarica = 0;
  if (pagineSenzaTesto.length === doc.pagine) {
    const t = performance.now();
    worker ??= await createWorker('ita', 1, { workerPath: '/tess/worker.min.js', corePath: '/tess-core/', langPath: '/tess-lang', gzip: true, workerBlobURL: false });
    tOcrCarica = performance.now() - t;
    const pdf = await pdfjs.getDocument({ data: dati.slice() }).promise;
    const immagini: HTMLCanvasElement[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const p = await pdf.getPage(n);
      const vp = p.getViewport({ scale: 2 });
      const c = document.createElement('canvas');
      c.width = vp.width; c.height = vp.height;
      await p.render({ canvasContext: c.getContext('2d')!, viewport: vp, canvas: c } as never).promise;
      immagini.push(c);
    }
    doc = await leggiImmagini(worker as never, immagini);
  }
  const e = estrai(doc);
  const b = bozza(e, [], []);
  return { fonte: doc.fonte, ms: Math.round(performance.now() - t0), msCaricaOcr: Math.round(tOcrCarica), valori: b.misure.length, diagnosi: b.condizioni.length, controlli: b.impegni.length, avvisi: b.avvisi };
};
