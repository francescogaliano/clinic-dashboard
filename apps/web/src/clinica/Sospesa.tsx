/*
 * Scheda sospesa dall'amministratore (Termini §4.5; mockup Sos2): al posto del quadro, il perché, cosa mandare e
 * la rassicurazione che niente è stato cancellato. Si vede solo il nome della persona.
 */
import type { PersonaSeguita } from '@quadro/shared';

export const MOTIVO_SOSPESA = {
  consenso_negato: 'una segnalazione sul permesso di {nome} a usare i suoi dati',
  conflitto: 'una segnalazione di disaccordo in famiglia su questa scheda',
  rappresentante: 'un dubbio sulla nomina del rappresentante legale di {nome}',
} as const;

const data = (iso: string) => new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });

export function SchedaSospesa({ persona }: { persona: PersonaSeguita }) {
  const s = persona.sospesa!;
  return (
    <section className="sos" aria-labelledby="sos-tit">
      <p className="sos-eti">Scheda sospesa · dal {data(s.dal)}</p>
      <h2 id="sos-tit" className="sos-tit">Per ora la scheda di {persona.nome} non si può aprire.</h2>
      <p className="sos-testo">Abbiamo ricevuto {MOTIVO_SOSPESA[s.motivo].replace('{nome}', persona.nome)}. Finché non è chiarita nessuno può vedere o cambiare la scheda. <b>Non è stato cancellato niente.</b></p>
      <ul className="sos-righe">
        <li><span aria-hidden="true">✉️</span><span><b>Cosa puoi fare</b>manda a <a href="mailto:supporto@quadroclinico.it">supporto@quadroclinico.it</a> la prova del permesso: il modulo firmato, o la nomina del rappresentante.</span></li>
        <li><span aria-hidden="true">⏳</span><span><b>Quanto dura</b>di solito pochi giorni: ti scriviamo appena è chiarito.</span></li>
      </ul>
    </section>
  );
}
