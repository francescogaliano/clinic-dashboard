/*
 * Conti logistici sulle medicine: scorta residua, giorni di autonomia, dosi
 * previste per un giorno. Sono conti di magazzino, non clinici: nessun calcolo
 * di dosaggio (regola 5). Riprendono la vecchia app (residuo, autonomia, previsteIl).
 */
import type { Dose, Farmaco } from '@quadro/shared';
import { gg, giorno, oggiIso } from './comuni';

const SETT = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];

/** Dentro un tratto sospeso temporaneamente (fase con sospesa=true) non ci sono dosi previste. */
function interrottaIl(f: Farmaco, iso: string): boolean {
  const fasi = f.fasi.filter((x) => x.dal && x.dal <= iso).sort((a, b) => (a.dal < b.dal ? -1 : 1));
  return Boolean(fasi.at(-1)?.sospesa);
}

/** Orari previsti in un giorno (AAAA-MM-GG). */
export function previsteIl(f: Farmaco, iso: string): string[] {
  if (f.sospeso || !f.orari.length) return [];
  if (f.dal && iso < f.dal) return [];
  if (f.fine && iso > f.fine) return [];
  const d = giorno(iso)!;
  if (f.sett && SETT[d.getDay()] !== f.sett.toLowerCase()) return [];
  if (interrottaIl(f, iso)) return [];
  return f.orari;
}

export function isoDi(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function giorniIndietro(n: number): string[] {
  const out: string[] = [];
  const o = giorno(oggiIso())!;
  for (let k = n; k >= 0; k--) out.push(isoDi(new Date(o.getFullYear(), o.getMonth(), o.getDate() - k)));
  return out;
}

/** Dosi previste negli ultimi `giorni` giorni, oggi solo fino all'ora attuale. */
export function dosiPreviste(farmaci: Farmaco[], giorni: number): number {
  const adesso = new Date().toTimeString().slice(0, 5);
  const oggi = oggiIso();
  let n = 0;
  for (const iso of giorniIndietro(giorni)) for (const f of farmaci) n += previsteIl(f, iso).filter((o) => iso !== oggi || o <= adesso).length;
  return n;
}

export function residuo(f: Farmaco, dosi: Dose[]): number | null {
  if (f.scorta_quantita === null || !f.scorta_data) return null;
  const usate = dosi.filter((x) => x.farmaco_id === f.id && x.giorno >= f.scorta_data).length;
  return Math.max(0, f.scorta_quantita - usate);
}

/** Giorni di autonomia della scorta (null se la scorta non e' indicata). */
export function autonomia(f: Farmaco, dosi: Dose[]): number | null {
  const r = residuo(f, dosi);
  if (r === null) return null;
  if (!f.orari.length) {
    const usi = dosi.filter((x) => x.farmaco_id === f.id && gg(x.giorno) >= -30).length;
    return usi ? Math.round((r / usi) * 30) : null;
  }
  if (f.sett) return r * 7;
  return Math.round(r / f.orari.length);
}
