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
  for (const p of parole) if (p.t.trim()) perPagina.set(p.pagina, [...(perPagina.get(p.pagina) ?? []), p]);
  for (const [pagina, ps] of [...perPagina].sort((a, b) => a[0] - b[0])) {
    /* foto e scansioni sono spesso un po' storte: senza raddrizzare, il nome a sinistra e il valore a destra
       della stessa riga finiscono su due righe diverse */
    const pend = fonte === 'ocr' ? pendenza(ps) : 0;
    const cy = (p: Parola) => p.y + p.h / 2 - pend * (p.x + p.w / 2);
    const ordinate = [...ps].sort((a, b) => cy(a) - cy(b));
    const gruppi: Parola[][] = [];
    for (const p of ordinate) {
      const centro = cy(p);
      const g = gruppi.find((g) => {
        const c = g.reduce((s, q) => s + cy(q), 0) / g.length;
        const h = g.reduce((s, q) => s + q.h, 0) / g.length;
        return Math.abs(c - centro) < Math.max(h, p.h) * 0.55;
      });
      if (g) g.push(p); else gruppi.push([p]);
    }
    for (const g of gruppi) {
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

/**
 * Pendenza della pagina (dy/dx nelle coordinate normalizzate): mediana fra parole vicine sulla stessa riga.
 * Con meno di 5 coppie si considera dritta.
 */
export function pendenza(ps: Parola[]): number {
  const centro = (p: Parola) => [p.x + p.w / 2, p.y + p.h / 2] as const;
  const pend: number[] = [];
  for (const p of ps) {
    let migliore: Parola | null = null;
    for (const q of ps) {
      if (q === p || q.x <= p.x + p.w * 0.5) continue;
      const vuoto = q.x - (p.x + p.w);
      if (vuoto > p.h * 3 || Math.abs(centro(q)[1] - centro(p)[1]) > Math.min(p.h, q.h) * 0.5) continue;
      if (!migliore || q.x < migliore.x) migliore = q;
    }
    if (migliore) { const [x1, y1] = centro(p); const [x2, y2] = centro(migliore); if (x2 - x1 > 0) pend.push((y2 - y1) / (x2 - x1)); }
  }
  if (pend.length < 5) return 0;
  pend.sort((a, b) => a - b);
  return pend[Math.floor(pend.length / 2)]!;
}

/** Testo del documento, una riga per riga: serve all'impronta del contenuto e al campo «testo» del referto. */
export const testoDi = (d: DocumentoLetto) => d.righe.map((r) => r.testo).join('\n');
