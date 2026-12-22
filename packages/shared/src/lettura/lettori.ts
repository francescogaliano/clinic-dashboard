/*
 * Lettori: dai byte del file alle parole con posizione. Uguali in Node e nel browser
 * (cambia solo come si passano pdf.js e il worker di tesseract.js).
 * Nessun file viene chiesto a servizi esterni: lingua e motore OCR arrivano dall'app.
 */
import { costruisciRighe, type DocumentoLetto, type Parola } from './righe';

export const MAX_PAGINE = 60;
export const MAX_PAROLE = 40_000;

type PdfJs = { getDocument: (o: object) => { promise: Promise<any> } };

/** Testo dei PDF digitali. Se una pagina non ha testo (scansione), lo segnala: va letta con l'OCR. */
export async function leggiPdf(pdfjs: PdfJs, dati: Uint8Array): Promise<{ doc: DocumentoLetto; pagineSenzaTesto: number[] }> {
  const pdf = await pdfjs.getDocument({ data: dati, isEvalSupported: false, disableFontFace: true, useSystemFonts: false }).promise;
  const parole: Parola[] = [];
  const vuote: number[] = [];
  const avvisi: string[] = [];
  /* un referto ha poche pagine: oltre si legge l'inizio e lo si dice, invece di bloccare il telefono */
  const pagine = Math.min(pdf.numPages, MAX_PAGINE);
  if (pagine < pdf.numPages) avvisi.push(`Il documento ha ${pdf.numPages} pagine: ho letto le prime ${MAX_PAGINE}`);
  for (let n = 1; n <= pagine; n++) {
    if (parole.length >= MAX_PAROLE) { avvisi.push(`Il documento è molto lungo: mi sono fermato a pagina ${n - 1}`); break; }
    const pagina = await pdf.getPage(n);
    const vp = pagina.getViewport({ scale: 1 });
    const { items } = await pagina.getTextContent();
    let caratteri = 0;
    for (const it of items as { str: string; transform: number[]; width: number; height: number }[]) {
      if (!it.str?.trim() || parole.length >= MAX_PAROLE) continue;
      caratteri += it.str.length;
      const [, , , d, e, f] = it.transform;
      const h = Math.abs(it.height || d || 10);
      /* pdf.js mette insieme pezzi con spazi interni: si separano in parole stimando la larghezza per carattere */
      const pezzi = it.str.split(/(\s+)/);
      const perCar = it.width / Math.max(it.str.length, 1);
      let x = e!;
      for (const p of pezzi) {
        if (p.trim()) parole.push({ t: p, x: x / vp.width, y: (vp.height - f! - h) / vp.height, w: (p.length * perCar) / vp.width, h: h / vp.height, pagina: n });
        x += p.length * perCar;
      }
    }
    if (caratteri < 20) vuote.push(n);
  }
  return { doc: costruisciRighe(parole.slice(0, MAX_PAROLE), 'pdf_testo', pdf.numPages, avvisi), pagineSenzaTesto: vuote };
}

type Worker = { recognize: (img: unknown, o?: object, out?: object) => Promise<{ data: any }> };

/** OCR di un'immagine (pagina scansionata o foto). */
export async function leggiImmagine(worker: Worker, immagine: unknown, pagina: number, dimensioni?: { w: number; h: number }): Promise<Parola[]> {
  const { data } = await worker.recognize(immagine, {}, { blocks: true });
  const parole: Parola[] = [];
  const tutte = (data.blocks ?? []).flatMap((b: any) => b.paragraphs.flatMap((p: any) => p.lines.flatMap((l: any) => l.words)));
  /* coordinate rispetto alla pagina intera, cosi' si puo' ritagliare la riga dall'immagine */
  const larghezza = dimensioni?.w ?? Math.max(...tutte.map((w: any) => w.bbox.x1), 1);
  const altezza = dimensioni?.h ?? Math.max(...tutte.map((w: any) => w.bbox.y1), 1) * 1.05;
  for (const w of tutte) {
    parole.push({ t: w.text, x: w.bbox.x0 / larghezza, y: w.bbox.y0 / altezza, w: (w.bbox.x1 - w.bbox.x0) / larghezza, h: (w.bbox.y1 - w.bbox.y0) / altezza, pagina, conf: w.confidence });
  }
  return parole;
}

export async function leggiImmagini(worker: Worker, immagini: unknown[], dimensioni?: { w: number; h: number }[], avanzamento?: (pagina: number) => void): Promise<DocumentoLetto> {
  const parole: Parola[] = [];
  for (let i = 0; i < immagini.length; i++) { avanzamento?.(i + 1); parole.push(...(await leggiImmagine(worker, immagini[i], i + 1, dimensioni?.[i]))); }
  const conf = parole.filter((p) => p.conf !== undefined).map((p) => p.conf!);
  const media = conf.length ? conf.reduce((a, b) => a + b, 0) / conf.length : 0;
  return costruisciRighe(parole, 'ocr', immagini.length, media < 70 ? [`Lettura incerta (fiducia media ${Math.round(media)}%): controlla i valori riga per riga`] : []);
}
