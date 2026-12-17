/*
 * Inserire il passato (17/12/2026): una cosa vecchia va al suo posto nel tempo, e ciò che è finito allora è finito allora, non il giorno
 * in cui lo si scrive. Logica pura, prove in test/passato.test.ts.
 */
import type { Condizione, Evento } from '@quadro/shared';

type Passo = { id: string; data: string; /** una visita, una telefonata, un ricovero: sta sulla linea */ tappa: boolean };

/**
 * L'ultima visita che c'era già quel giorno; null = la cosa è venuta prima di tutte. Mai un esame, se c'è una visita: attaccarsi a un esame
 * vuol dire «l'ha guardato», e questo lo può dire solo chi scrive. In un percorso senza visite vale l'ultimo passo.
 */
export const passoPrima = <T extends Passo>(passi: T[], data: string, escludi?: string | null): T | null => {
  const tappe = passi.filter((e) => e.tappa && e.id !== escludi);
  return (tappe.length ? tappe : passi).filter((e) => e.id !== escludi && e.data <= data).sort((a, b) => b.data.localeCompare(a.data))[0] ?? null;
};

/**
 * Dove si attacca una cosa di quel giorno. La visita scelta va bene se c'era già; se no l'ultima che c'era già; se è venuta prima di
 * tutti sta nel percorso senza un'origine (chi la apre resta com'è: nome, chiusura e pause sono legati a quel passo).
 */
export function posto(passi: Passo[], radice: string, scelto: string, data: string, escludi?: string | null): { origine_id: string | null; percorso_id?: string } {
  const s = passi.find((e) => e.id === scelto);
  if (!s || (s.tappa && s.data <= data)) return { origine_id: scelto };
  const prima = passoPrima(passi, data, escludi);
  return prima ? { origine_id: prima.id } : { origine_id: null, percorso_id: radice };
}

/** Un percorso chiuso riprende solo con una cosa venuta dopo la chiusura. */
export const riprende = (conclusi: { radice_id: string; concluso: string }[], radice: string, data: string) =>
  conclusi.some((x) => x.radice_id === radice && x.concluso.slice(0, 10) < data);

/** Una diagnosi passata è «tornata» solo con una cosa venuta dopo. Se non si sa quando è passata, vale l'ultima cosa scritta che la riguarda. */
export function eTornata(c: Pick<Condizione, 'stato' | 'risolta_il' | 'dal' | 'origine_id' | 'referti'>, data: string, eventi: Pick<Evento, 'id' | 'data'>[]): boolean {
  if (c.stato !== 'risolto') return false;
  const fine = c.risolta_il ?? [c.dal, ...eventi.filter((e) => e.id === c.origine_id || c.referti.includes(e.id)).map((e) => e.data)].sort().at(-1)!;
  return data > fine;
}

/** Il giorno dell'ultima cosa già successa; se non ce n'è, oggi. */
export const ultimoGiorno = (date: (string | null | undefined)[], oggi: string) => date.filter((x): x is string => Boolean(x) && x! <= oggi).sort().at(-1) ?? oggi;
