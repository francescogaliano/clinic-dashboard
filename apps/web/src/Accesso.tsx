import { useState, type FormEvent } from 'react';
import type { Io } from '@quadro/shared';
import { api, messaggio } from './api';

/** Ingresso con codice via email. Due passi: email, poi codice. */
export function Accesso({ onEntrato }: { onEntrato: (io: Io) => void }) {
  const [email, setEmail] = useState<string | null>(null);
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
      onEntrato(await api.verifica(email, codice));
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
      <button type="button" className="testuale" onClick={() => setEmail(null)}>Usa un'altra email o chiedi un nuovo codice</button>
    </form>
  );
}
