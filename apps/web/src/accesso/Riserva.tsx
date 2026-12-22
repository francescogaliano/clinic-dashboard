/*
 * Il codice di riserva (0063): chi ha un telefono solo e lo perde rientra subito con email e codice.
 * Si vede una volta, quando nasce: sul server resta solo l'impronta, quindi non si può rileggere né farselo rimandare.
 * Se si perde, se ne crea un altro da «Account», confermando con Face ID.
 */
import { useState } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { api } from '../api';

/** Dopo aver attivato la prima passkey il codice nasce da solo; se c'è già, o non si può, null. */
export async function primoCodice(): Promise<string | null> {
  try { const s = await api.riserva(); return s.creato || !s.ha_passkey ? null : (await api.creaRiserva()).codice; } catch { return null; }
}
/** Un codice nuovo, confermando con la passkey: quello di prima smette di valere. */
export async function altroCodice(): Promise<string> {
  const o = await api.opzioniConferma();
  const risposta = await startAuthentication({ optionsJSON: o.opzioni as never });
  return (await api.creaRiserva({ sfida: o.sfida, risposta })).codice;
}

export function MostraCodice({ codice, fatto, dopo = false }: { codice: string; fatto: () => void; dopo?: boolean }) {
  const [copiato, setCopiato] = useState(false);
  return <section className="ris">
    <h2 className="tit">{dopo ? 'Sei rientrato. Questo è il codice nuovo' : 'Il tuo codice di riserva'}</h2>
    <p className="acc-sub">{dopo ? 'Quello che hai usato non vale più. Salva questo per la prossima volta.' : 'Se perdi il telefono, con la tua email e questo codice rientri subito.'}</p>
    <p className="ris-k" aria-label="Codice di riserva">{codice}</p>
    <div className="ris-az">
      <button type="button" className="acc-cta2" onClick={() => void navigator.clipboard?.writeText(codice).then(() => setCopiato(true)).catch(() => undefined)}>{copiato ? '✓ Copiato' : 'Copia'}</button>
      <button type="button" className="acc-cta2" onClick={() => window.print()}>Stampa</button>
    </div>
    <p className="acc-nota">Mettilo dove tieni i documenti o nel gestore di password, non nella posta. Si vede solo adesso. Se lo perdi, ne crei un altro da «Account».</p>
    <button type="button" className="acc-cta" onClick={fatto}>L’ho salvato</button>
  </section>;
}
/** A tutto schermo, sopra l'app. */
export function FoglioCodice(p: { codice: string; fatto: () => void }) {
  return <div className="cs-ov acc-modulo ris-ov" role="dialog" aria-modal="true" aria-label="Il tuo codice di riserva"><div className="cs-f ing-f"><MostraCodice {...p} /></div></div>;
}
