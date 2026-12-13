/*
 * Deduplicazione: due domande diverse, tenute separate.
 *
 *   A. Il DOCUMENTO e' gia' stato importato? (stesso file, stesso contenuto, nuova versione)
 *   B. La MISURA c'e' gia'? (stessa misurazione arrivata da due importazioni)
 *
 * Principi:
 * - importare due volte lo stesso documento non cambia niente (idempotenza);
 * - una misura non si scarta MAI solo perche' ha lo stesso valore o la stessa data: serve
 *   un legame col documento (stesso file, stesso contenuto, stesso numero di accettazione);
 * - un referto rettificato non cancella il precedente: propone di sostituire i valori
 *   cambiati, mostrando il vecchio accanto al nuovo, e decide l'utente.
 */

export type DocumentoNoto = {
  id: string; sha256: string; impronta_testo: string;
  struttura: string; identificativo: string; data: string | null;
};
export type EsitoDocumento =
  | { tipo: 'identico'; documento: string }
  | { tipo: 'stesso_contenuto'; documento: string }
  | { tipo: 'nuova_versione'; documento: string; perche: string }
  | { tipo: 'nuovo' };

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * Il testo ridotto all'essenziale: stesse lettere e cifre nello stesso ordine.
 * Lo stesso referto riscaricato (altri byte, altra data di stampa) da' la stessa impronta,
 * a meno delle righe di stampa che cambiano a ogni download.
 */
export function testoPerImpronta(testo: string): string {
  return testo.split('\n').filter((r) => !/data (di )?stampa|stampato il|pagina \d+ di \d+|scaricato il/i.test(r)).map(norm).join('');
}

export function confrontaDocumento(nuovo: Omit<DocumentoNoto, 'id'> & { rettifica: boolean }, noti: DocumentoNoto[]): EsitoDocumento {
  const stesso = noti.find((d) => d.sha256 === nuovo.sha256);
  if (stesso) return { tipo: 'identico', documento: stesso.id };
  const contenuto = noti.find((d) => d.impronta_testo === nuovo.impronta_testo);
  if (contenuto) return { tipo: 'stesso_contenuto', documento: contenuto.id };
  const stessaStruttura = (d: DocumentoNoto) => norm(d.struttura) === norm(nuovo.struttura) && norm(d.struttura) !== '';
  const conId = nuovo.identificativo ? noti.find((d) => stessaStruttura(d) && d.identificativo === nuovo.identificativo) : undefined;
  if (conId) return { tipo: 'nuova_versione', documento: conId.id, perche: `stesso numero (${nuovo.identificativo}) della stessa struttura` };
  if (nuovo.rettifica) {
    const stessoGiorno = noti.filter((d) => stessaStruttura(d) && d.data === nuovo.data);
    if (stessoGiorno.length === 1) return { tipo: 'nuova_versione', documento: stessoGiorno[0]!.id, perche: 'referto rettificato della stessa struttura e dello stesso giorno' };
  }
  return { tipo: 'nuovo' };
}

/* ------------------------------------------------------------------ misure */

export type MisuraNota = { id: string; documento: string | null; parametro: string; data: string; valore: number | null; testo: string; um: string };
export type MisuraNuova = { chiave: string; parametro: string | null; data: string; valore: number | null; testo: string; um: string };
export type EsitoMisura =
  | { tipo: 'nuova' }
  | { tipo: 'gia_presente'; misura: string }
  | { tipo: 'rettificata'; misura: string; prima: string }
  | { tipo: 'stesso_giorno'; misure: string[]; nota: string };

const scritta = (m: { valore: number | null; testo: string; um: string }) => `${m.valore ?? m.testo} ${m.um}`.trim();
const uguale = (a: { valore: number | null; testo: string }, b: { valore: number | null; testo: string }) =>
  a.valore === b.valore && norm(a.testo) === norm(b.testo);

/**
 * Per ogni misura nuova: si salta solo se il documento e' lo stesso (o una sua versione)
 * e il valore coincide. Stesso parametro e giorno da un ALTRO documento: si tiene, con una nota.
 */
export function confrontaMisure(nuove: MisuraNuova[], note: MisuraNota[], documento: EsitoDocumento): Map<string, EsitoMisura> {
  const out = new Map<string, EsitoMisura>();
  const docLegato = documento.tipo === 'nuovo' ? null : documento.documento;
  for (const m of nuove) {
    if (!m.parametro) { out.set(m.chiave, { tipo: 'nuova' }); continue; }
    const stesse = note.filter((x) => x.parametro === m.parametro && x.data === m.data);
    const dalloStesso = docLegato ? stesse.filter((x) => x.documento === docLegato) : [];
    const identica = dalloStesso.find((x) => uguale(x, m));
    if (identica) { out.set(m.chiave, { tipo: 'gia_presente', misura: identica.id }); continue; }
    if (dalloStesso.length === 1 && documento.tipo === 'nuova_versione') {
      out.set(m.chiave, { tipo: 'rettificata', misura: dalloStesso[0]!.id, prima: scritta(dalloStesso[0]!) });
      continue;
    }
    const altre = stesse.filter((x) => x.documento !== docLegato);
    if (altre.length) {
      const stessoValore = altre.some((x) => uguale(x, m));
      out.set(m.chiave, { tipo: 'stesso_giorno', misure: altre.map((x) => x.id),
        nota: stessoValore ? 'Lo stesso valore c\'e\' gia\', da un altro documento: e\' la stessa misura o una ripetuta? Decidi tu' : `Lo stesso giorno c'e' gia' ${altre.map(scritta).join(', ')}: due misure diverse o una correzione?` });
      continue;
    }
    out.set(m.chiave, { tipo: 'nuova' });
  }
  return out;
}
