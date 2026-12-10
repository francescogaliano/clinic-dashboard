import { useState, type FormEvent } from 'react';
import type { Io } from '@quadro/shared';
import { api, messaggio } from './api';

/* Il passo «inserisci il codice» sopravvive a un ricaricamento della pagina (sul telefono succede
   passando all'app della posta e tornando): senza, si richiedeva un codice nuovo e quello appena
   arrivato smetteva di valere. Si ricorda solo l'email, per la durata del codice. */
const CHIAVE = 'quadro-accesso-in-corso';
const DURATA = 10 * 60 * 1000;
function inCorso(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE) ?? 'null') as { email: string; fino: number } | null;
    return v && v.fino > Date.now() ? v.email : null;
  } catch { return null; }
}
function ricorda(email: string | null) {
  try {
    if (email) localStorage.setItem(CHIAVE, JSON.stringify({ email, fino: Date.now() + DURATA }));
    else localStorage.removeItem(CHIAVE);
  } catch { /* senza memoria del browser si resta nella pagina */ }
}

/** Ingresso con codice via email. Due passi: email, poi codice. */
export function Accesso({ onEntrato }: { onEntrato: (io: Io) => void }) {
  const [email, setEmailStato] = useState<string | null>(inCorso);
  const setEmail = (e: string | null) => { ricorda(e); setEmailStato(e); };
  const [rimandato, setRimandato] = useState(false);
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);

  async function chiedi(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const e = String(new FormData(ev.currentTarget).get('email') ?? '');
    setInvio(true);
    setErrore(undefined);
    try {
      await api.chiediCodice(e);
      setEmail(e.trim().toLowerCase());
    } catch (x) {
      setErrore(messaggio(x));
    } finally {
      setInvio(false);
    }
  }

  async function verifica(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (!email) return;
    const codice = String(new FormData(ev.currentTarget).get('codice') ?? '');
    setInvio(true);
    setErrore(undefined);
    try {
      const io = await api.verifica(email, codice);
      ricorda(null);
      onEntrato(io);
    } catch (x) {
      setErrore(messaggio(x));
    } finally {
      setInvio(false);
    }
  }

  if (!email) {
    return (
      <form onSubmit={chiedi} className="apparizione">
        <h2>Entra</h2>
        <p className="nota">Scrivi la tua email: ti mandiamo un codice di accesso. Se è la prima volta, l'account si crea da solo.</p>
        <label className="campo">
          Email
          <input name="email" type="email" required autoComplete="email" inputMode="email" />
        </label>
        <button className="primario" disabled={invio}>{invio ? 'Invio…' : 'Mandami il codice'}</button>
        {errore && <p role="alert" className="errore">{errore}</p>}
      </form>
    );
  }
  return (
    <form onSubmit={verifica} className="apparizione">
      <h2>Inserisci il codice</h2>
      <p className="nota">
        Se <strong>{email}</strong> è corretto, ti è arrivato un codice di 6 cifre. Vale 10 minuti. Controlla anche lo spam.
      </p>
      <label className="campo">
        Codice
        <input name="codice" required autoComplete="one-time-code" inputMode="numeric" pattern="\d{6}" maxLength={6}
          style={{ letterSpacing: 6, fontSize: 22, fontFamily: 'var(--mono)' }} />
      </label>
      <button className="primario" disabled={invio}>{invio ? 'Verifico…' : 'Entra'}</button>
      {errore && <p role="alert" className="errore">{errore}</p>}
      <p className="nota" style={{ marginTop: 12 }}>
        Vale solo l'ultimo codice ricevuto.{' '}
        <button type="button" className="testuale" disabled={invio} onClick={async () => {
          setInvio(true); setErrore(undefined); setRimandato(false);
          try { await api.chiediCodice(email); setRimandato(true); ricorda(email); } catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
        }}>Mandamene un altro</button>
        {rimandato && ' — inviato: usa quello nuovo.'}
      </p>
      <button type="button" className="testuale" onClick={() => setEmail(null)}>Usa un'altra email</button>
    </form>
  );
}
