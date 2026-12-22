/*
 * Modello intermedio di un documento letto, uguale per PDF digitali e scansioni.
 *
 * Chi legge (pdf.js per il testo dei PDF, tesseract.js per le immagini) produce
 * solo PAROLE con la loro posizione sulla pagina; qui diventano righe e celle.
 * Le coordinate sono normalizzate (0..1 in larghezza e altezza, y dall'alto):
 * gli estrattori non sanno da dove arriva il testo, e ogni dato estratto puo'
 * dire da quale pagina e riga viene (provenienza).
 */

export type Parola = { t: string; x: number; y: number; w: number; h: number; pagina: number; conf?: number };
export type Cella = { testo: string; x: number; x2: number };
export type Riga = { id: string; pagina: number; y: number; h: number; testo: string; celle: Cella[]; conf: number | null };
export type Fonte = 'pdf_testo' | 'ocr';
export type DocumentoLetto = { fonte: Fonte; pagine: number; righe: Riga[]; avvisi: string[] };

/**
 * Raggruppa le parole in righe (stessa altezza, entro meta' corpo) e le righe in
 * celle (spazio orizzontale ampio fra due parole = colonna diversa).
 */
export function costruisciRighe(parole: Parola[], fonte: Fonte, pagine: number, avvisi: string[] = []): DocumentoLetto {
  const righe: Riga[] = [];
  const perPagina = new Map<number, Parola[]>();
  for (const p of parole) if (p.t.trim()) { const l = perPagina.get(p.pagina); if (l) l.push(p); else perPagina.set(p.pagina, [p]); }
  for (const [pagina, ps] of [...perPagina].sort((a, b) => a[0] - b[0])) {
    const ordinate = [...ps].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
    /* somme tenute da parte: le medie non si rifanno da capo per ogni parola */
    const gruppi: { l: Parola[]; c: number; h: number }[] = [];
    for (const p of ordinate) {
      const centro = p.y + p.h / 2;
      const g = gruppi.find((g) => Math.abs(g.c / g.l.length - centro) < Math.max(g.h / g.l.length, p.h) * 0.55);
      if (g) { g.l.push(p); g.c += centro; g.h += p.h; } else gruppi.push({ l: [p], c: centro, h: p.h });
    }
    for (const { l: g } of gruppi) {
      g.sort((a, b) => a.x - b.x);
      const h = g.reduce((s, q) => s + q.h, 0) / g.length;
      const celle: Cella[] = [];
      for (const p of g) {
        const ultima = celle[celle.length - 1];
        /* una colonna nuova se il vuoto supera circa tre caratteri */
        if (ultima && p.x - ultima.x2 < h * 1.6) { ultima.testo += (p.x - ultima.x2 > h * 0.12 ? ' ' : '') + p.t; ultima.x2 = p.x + p.w; }
        else celle.push({ testo: p.t, x: p.x, x2: p.x + p.w });
      }
      const conf = g.some((p) => p.conf !== undefined) ? Math.min(...g.map((p) => p.conf ?? 100)) : null;
      righe.push({ id: '', pagina, y: Math.min(...g.map((p) => p.y)), h, testo: celle.map((c) => c.testo.trim()).join('  '), celle: celle.map((c) => ({ ...c, testo: c.testo.trim() })), conf });
    }
  }
  righe.sort((a, b) => a.pagina - b.pagina || a.y - b.y);
  righe.forEach((r, i) => { r.id = `p${r.pagina}r${i + 1}`; });
  return { fonte, pagine, righe, avvisi };
}

/** Testo del documento, una riga per riga: serve all'impronta del contenuto e al campo «testo» del referto. */
export const testoDi = (d: DocumentoLetto) => d.righe.map((r) => r.testo).join('\n');
