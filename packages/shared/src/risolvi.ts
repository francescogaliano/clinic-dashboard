/*
 * Dal nome stampato su un referto al parametro della persona.
 *
 * Deterministico, nell'ordine:
 *   1. codice LOINC;
 *   2. nome o sinonimo dei parametri della persona (a meno di maiuscole e spazi);
 *   3. catalogo di riferimento (nome + grandezza).
 * Ad ogni passo l'unita' scarta i candidati di un'altra grandezza: «Neutrofili»
 * in % non finisce nel parametro dei neutrofili contati in 10^3/µL. Se restano
 * piu' candidati non si sceglie: decide l'utente.
 */
import { VOCI, vociPerNome, voceDaLoinc, type VoceCatalogo } from './catalogo';
import { grandezzaDi, type Grandezza } from './unita';

export type AnalitaDaRisolvere = { id: string; nome: string; alias: string[]; loinc: string | null; catalogo: string | null; um: string };

export type EsitoRisoluzione =
  | { tipo: 'trovato'; analita_id: string; tramite: 'loinc' | 'nome' | 'sinonimo' | 'catalogo' }
  /** nessun parametro della persona, ma il catalogo lo riconosce: si crea da li' */
  | { tipo: 'catalogo'; voce: VoceCatalogo }
  | { tipo: 'ambiguo'; candidati: string[] }
  | { tipo: 'nuovo' };

/** La grandezza di un parametro: quella della sua voce di catalogo, altrimenti quella della sua unita'. */
export function grandezzaAnalita(a: Pick<AnalitaDaRisolvere, 'catalogo' | 'um'>): Grandezza | null {
  return (a.catalogo ? VOCI.get(a.catalogo)?.grandezza : undefined) ?? grandezzaDi(a.um);
}

/** Nomi dei parametri della persona: uguali a meno di maiuscole, spazi e punteggiatura ai bordi. */
export function normalizzaNome(n: string): string {
  /* i bordi si tolgono contando dalle due parti: un'espressione regolare qui costerebbe il quadrato della lunghezza */
  const s = n.slice(0, 500).normalize('NFC').toLowerCase().replace(/\s+/g, ' ');
  const via = (c: string | undefined) => c !== undefined && ' .,;:()-'.includes(c);
  let a = 0, b = s.length;
  while (a < b && via(s[a])) a++;
  while (b > a && via(s[b - 1])) b--;
  return s.slice(a, b);
}

export function risolviValore(analiti: AnalitaDaRisolvere[], q: { nome: string; um?: string; loinc?: string | null }): EsitoRisoluzione {
  const g = grandezzaDi(q.um ?? '');
  const compatibile = (a: AnalitaDaRisolvere) => { const ga = grandezzaAnalita(a); return !g || !ga || ga === g; };
  const unico = (ids: string[]) => [...new Set(ids)];

  /* 1. LOINC: del parametro, o della voce di catalogo a cui e' collegato */
  let voceLoinc: VoceCatalogo | null = null;
  if (q.loinc) {
    voceLoinc = voceDaLoinc(q.loinc);
    const r = unico(analiti.filter((a) => compatibile(a) && (a.loinc === q.loinc || (voceLoinc && a.catalogo === voceLoinc.id))).map((a) => a.id));
    if (r.length === 1) return { tipo: 'trovato', analita_id: r[0]!, tramite: 'loinc' };
    if (r.length > 1) return { tipo: 'ambiguo', candidati: r };
  }

  /* 2. nome, poi sinonimo */
  const n = normalizzaNome(q.nome);
  if (n) {
    for (const tramite of ['nome', 'sinonimo'] as const) {
      const r = unico(analiti.filter((a) => compatibile(a) && (tramite === 'nome' ? [a.nome] : a.alias).some((x) => normalizzaNome(x) === n)).map((a) => a.id));
      if (r.length === 1) return { tipo: 'trovato', analita_id: r[0]!, tramite };
      if (r.length > 1) return { tipo: 'ambiguo', candidati: r };
    }
  }

  /* 3. catalogo */
  const voci = voceLoinc && (!g || voceLoinc.grandezza === g) ? [voceLoinc] : q.nome.trim() ? vociPerNome(q.nome, q.um ?? '') : [];
  if (voci.length > 1) return { tipo: 'ambiguo', candidati: voci.map((x) => 'catalogo:' + x.id) };
  if (voci.length === 1) {
    const voce = voci[0]!;
    const gia = analiti.find((a) => a.catalogo === voce.id);
    if (gia) return { tipo: 'trovato', analita_id: gia.id, tramite: 'catalogo' };
    /* un parametro non ancora collegato che il catalogo riconosce come questa voce («Glicemia» per «Glucosio») */
    const simili = analiti.filter((a) => !a.catalogo && compatibile(a)
      && [a.nome, ...a.alias].some((n) => vociPerNome(n).some((x) => x.id === voce.id)));
    if (simili.length === 1) return { tipo: 'trovato', analita_id: simili[0]!.id, tramite: 'catalogo' };
    if (simili.length > 1) return { tipo: 'ambiguo', candidati: simili.map((a) => a.id) };
    return { tipo: 'catalogo', voce };
  }
  return { tipo: 'nuovo' };
}
