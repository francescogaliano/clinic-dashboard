/*
 * I legami di una condizione (0024): le sue cure, i suoi referti, e cosa proporre all'utente.
 * Logica pura, senza React: si prova da sola (apps/api/test/legami-condizione.test.ts).
 *
 * Regola 5: Quadro non sa a cosa serve un farmaco o un esame. Propone solo da fatti registrati
 * dall'utente (la cura prescritta nella stessa visita della diagnosi, iniziata nel suo percorso, o
 * il cui «a cosa serve», scritto dall'utente, nomina la diagnosi; il referto che contiene il valore
 * seguito) e chiede: Sì, No, Non lo so.
 */
type Cond = { id: string; nome: string; origine_id: string | null; analita_id: string | null; stato: string; referti: string[]; scartati: string[] };
type Cura = { id: string; perche: string; origine_id: string | null; condizione_id: string | null; condizione_da_chiedere: boolean; sospeso: unknown };
type Ev = { id: string; tipo: string; data: string };
type Mis = { evento_id: string | null; analita_id: string };

export const TIPI_REFERTO = new Set(['esame', 'imaging', 'visita']);

/** Le cure in corso collegate alla condizione. */
export const cureDi = <F extends Cura>(p: Cond, farmaci: F[]): F[] => farmaci.filter((f) => !f.sospeso && f.condizione_id === p.id);

/** I referti collegati, dal più recente (fino a oggi). */
export function refertiDi<E extends Ev>(p: Cond, eventi: E[], oggi: string): E[] {
  const s = new Set(p.referti);
  return eventi.filter((e) => s.has(e.id) && e.data <= oggi).sort((a, b) => b.data.localeCompare(a.data));
}

export type PropostaCura<F> = { f: F; perche: string };
export type PropostaReferto<E> = { e: E; perche: string };

/* parole che da sole non dicono di quale diagnosi si parla */
const VUOTE = new Set(['alta', 'alto', 'bassa', 'basso', 'cronica', 'cronico', 'acuta', 'acuto', 'lieve', 'grave', 'della', 'delle', 'dello', 'degli', 'sinistra', 'destra']);
const parole = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length >= 5 && !VUOTE.has(w));

/** La parola della diagnosi che compare in «a cosa serve» (scritto dall'utente), se c'è. */
export function nominata(nome: string, perche: string): string | null {
  const nel = new Set(parole(perche));
  return parole(nome).find((w) => nel.has(w)) ?? null;
}

/**
 * Cure da proporre: in corso, senza condizione e senza domanda aperta, non scartate, e prescritte
 * nella visita dove è nata la diagnosi, iniziate nel suo percorso, o con la diagnosi nominata in
 * «a cosa serve». Sono proposte: decide l'utente.
 */
export function proposteCure<F extends Cura>(p: Cond, farmaci: F[], delPercorso: Set<string>): PropostaCura<F>[] {
  if (p.stato === 'risolto') return [];
  return farmaci.filter((f) => !f.sospeso && !f.condizione_id && !f.condizione_da_chiedere && !p.scartati.includes(f.id))
    .flatMap((f) => (p.origine_id && f.origine_id === p.origine_id ? [{ f, perche: 'Prescritta nella stessa visita in cui è stata indicata la diagnosi.' }]
      : f.perche && nominata(p.nome, f.perche) ? [{ f, perche: `Nella cura è scritto «${f.perche}».` }]
        : delPercorso.has(f.id) ? [{ f, perche: 'È iniziata nel percorso di questa diagnosi.' }] : []));
}

/**
 * Referti da proporre: la visita in cui è stata indicata la diagnosi, e quelli che contengono il
 * valore seguito; non già collegati né scartati. I più recenti prima.
 */
export function proposteReferti<E extends Ev>(p: Cond, eventi: E[], misure: Mis[], oggi: string, quanti = 3): PropostaReferto<E>[] {
  if (p.stato === 'risolto') return [];
  const libero = (e: E) => e.data <= oggi && !p.referti.includes(e.id) && !p.scartati.includes(e.id);
  const origine = eventi.find((e) => e.id === p.origine_id && libero(e));
  const conValore = new Set(p.analita_id ? misure.filter((m) => m.analita_id === p.analita_id && m.evento_id).map((m) => m.evento_id!) : []);
  const valori = eventi.filter((e) => e !== origine && conValore.has(e.id) && TIPI_REFERTO.has(e.tipo) && libero(e))
    .sort((a, b) => b.data.localeCompare(a.data)).slice(0, quanti)
    .map((e) => ({ e, perche: 'Contiene il valore che segui.' }));
  return [...(origine ? [{ e: origine, perche: 'È la visita in cui è stata indicata la diagnosi.' }] : []), ...valori];
}

/** Le domande aperte per il medico: le cure a cui si è risposto «Non lo so». */
export const daChiedere = <F extends Cura>(farmaci: F[]): F[] => farmaci.filter((f) => !f.sospeso && f.condizione_da_chiedere);
