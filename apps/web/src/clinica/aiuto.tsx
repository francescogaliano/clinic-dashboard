/*
 * Il «?» di ogni schermata (23/12/2026): apre la guida di quello che si sta facendo, già sul caso giusto, sopra e senza
 * perdere niente. Nei percorsi guidati lo mette la Testata, con la guida detta dal modulo aperto; nelle schede la testata del pannello.
 */
import { createContext, useContext, useState } from 'react';
import { GuideInFoglio } from './Guide';

/** La guida di qui («guida» o «guida/caso»); vuoto = nessun «?». */
export const GuidaQui = createContext('');

export function TastoAiuto({ guida }: { guida?: string | undefined }) {
  const qui = useContext(GuidaQui), id = guida ?? qui;
  const [aperta, setAperta] = useState(false);
  if (!id) return null;
  return <>
    <button type="button" className="pv-aiuto solo" onClick={() => setAperta(true)} aria-label="Come si fa: apri la guida" title="Come si fa"><span aria-hidden="true">?</span></button>
    {aperta && <GuidaQui.Provider value=""><GuideInFoglio chiudi={() => setAperta(false)} primo={id} /></GuidaQui.Provider>}
  </>;
}
