/*
 * «Forma» di un documento letto, senza contenuto: serve a capire perche' un documento non viene riconosciuto
 * senza mai vedere dati sanitari (regola 2). Ogni cella diventa lettere «a/A» e cifre «9»; restano solo le
 * parole di struttura di un modulo (titoli di colonna, etichette) e le unita' di misura, che non dicono niente
 * di una persona. Nomi, esami, valori, date e codici spariscono.
 */
import { leggiUnita } from '../unita';
import type { DocumentoLetto } from './righe';

const STRUTTURA = new Set(('esame esami analisi test parametro parametri prestazione prestazioni descrizione determinazione ' +
  'risultato risultati esito esiti valore valori dato rilevato unita unità misura um u.m. riferimento riferimenti intervallo ' +
  'intervalli range limiti normali metodo metodica note nota referto refertazione prelievo accettazione data ora pagina pag ' +
  'di del della dei degli e a da per su il la lo le gli in con paziente nato nata sesso età eta codice fiscale c.f. medico ' +
  'firma firmato dott dott. dr dr. dott.ssa laboratorio ricetta nre priorita priorità quesito diagnostico esenzione ' +
  'prescrizione qta quantita quantità diagnosi terapia conclusioni anamnesi esame obiettivo').split(' '));

const maschera = (parola: string) => parola.replace(/\p{Lu}/gu, 'A').replace(/\p{Ll}/gu, 'a').replace(/\d/g, '9');

export function formaAnonima(doc: DocumentoLetto): string {
  const righe = doc.righe.map((r) => {
    const celle = r.celle.map((c) => {
      const t = c.testo.split(/\s+/).map((w) => {
        const pulita = w.toLowerCase().replace(/[:;,()]/g, '');
        if (STRUTTURA.has(pulita)) return w;
        if (/[a-zµ%]/i.test(w) && leggiUnita(w)) return w;
        return maschera(w);
      }).join(' ');
      return `${Math.round(c.x * 100).toString().padStart(2, '0')}:${t}`;
    });
    return `${r.id}${r.conf !== null ? ` (${Math.round(r.conf)}%)` : ''}  ${celle.join('  |  ')}`;
  });
  return [`fonte ${doc.fonte} · ${doc.pagine} pagine · ${doc.righe.length} righe`, ...righe].join('\n');
}
