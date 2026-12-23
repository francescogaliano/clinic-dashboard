/*
 * «Prova con una famiglia inventata» (17/12/2026): chi entra può guardare l'app già piena prima di scriverci la sua famiglia.
 * Si chiede, non c'è mai da sola; finché è aperta una riga lo dice sempre, e da lì si comincia con la propria o si toglie.
 */
import { useState } from 'react';
import { z } from 'zod';
import { chiama, messaggio, post } from '../api';
import { chiedi } from './Conferma';

const Creata = z.object({ spazio_id: z.string(), persone: z.array(z.object({ id: z.string(), nome: z.string() })) });

/** La porta: una riga, con scritto chi c'è dentro. */
export function ProvaInventata({ apri }: { apri: (personaId: string) => Promise<void> | void }) {
  const [invio, setInvio] = useState(false), [errore, setErrore] = useState('');
  return <>
    <button type="button" className="fp-porta" disabled={invio} onClick={async () => {
      setInvio(true); setErrore('');
      try { const r = await chiama(Creata, '/api/famiglia-di-prova', post({})); await apri(r.persone[0]!.id); } catch (x) { setErrore(messaggio(x)); setInvio(false); }
    }}>
      <span className="fp-ico" aria-hidden="true">👵🧒</span>
      <span><b>{invio ? 'La preparo…' : 'Prova con una famiglia inventata'}</b><small>Ada, 78 anni, e Leo, 6: l’app già piena, per curiosare. La togli quando vuoi.</small></span>
      <span aria-hidden="true">›</span>
    </button>
    {errore && <p role="alert" className="acc-err">{errore}</p>}
  </>;
}

export async function togliFamigliaProva(): Promise<boolean> {
  if (!await chiedi('Togliere la famiglia inventata?', 'Ada, Leo e tutto quello che hai provato a scrivere spariscono subito. Le tue persone vere non si toccano.', { si: 'Togli', rosso: true })) return false;
  await chiama(z.unknown(), '/api/famiglia-di-prova', { method: 'DELETE' });
  return true;
}

/** Sempre in cima finché si guarda una persona inventata. */
export function FasciaProva({ haVere, comincia, tolta, errore }: { haVere: boolean; comincia: () => void; tolta: () => Promise<void>; errore: (t: string) => void }) {
  return <div className="fp-fascia" role="note">
    <span><b>Famiglia inventata</b><span className="fp-lungo">: prova quello che vuoi, ma non scriverci cose vere.</span></span>
    <span className="fp-az">
      {!haVere && <button type="button" onClick={comincia}>Comincia con la tua</button>}
      <button type="button" onClick={() => void togliFamigliaProva().then((si) => (si ? tolta() : undefined)).catch((x) => errore(messaggio(x)))}><span>Togli</span><span className="fp-lungo"> la prova</span></button>
    </span>
  </div>;
}

/** 0064: nella demo senza account, sempre in basso. Sta sotto le finestre aperte: non copre mai un «Salva». */
export function RiquadroDemo({ registrati }: { registrati: () => void }) {
  return <aside className="demo-box" aria-label="Demo">
    <span><b>Stai guardando la demo</b><small>Persone inventate. Quello che scrivi resta su questo dispositivo.</small></span>
    <button type="button" onClick={registrati}>Registrati</button>
  </aside>;
}
