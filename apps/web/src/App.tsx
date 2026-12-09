import { useEffect, useState, type FormEvent } from 'react';
import type { Io } from '@quadro/shared';
import { api, ErroreRichiesta } from './api';

type Stato =
  | { tipo: 'carico' }
  | { tipo: 'email'; errore?: string }
  | { tipo: 'codice'; email: string; errore?: string }
  | { tipo: 'dentro'; io: Io };

const stile = {
  pagina: { fontFamily: 'system-ui, sans-serif', maxWidth: 420, margin: '64px auto', padding: '0 16px', color: '#1f2937' },
  campo: { display: 'block', width: '100%', boxSizing: 'border-box', padding: '12px', fontSize: 16, border: '1px solid #d1d5db', borderRadius: 8, marginTop: 6 },
  bottone: { width: '100%', padding: '12px', fontSize: 16, border: 0, borderRadius: 8, background: '#1f2937', color: '#fff', marginTop: 16, cursor: 'pointer' },
  link: { background: 'none', border: 0, padding: 0, color: '#2563eb', cursor: 'pointer', fontSize: 14, marginTop: 16 },
  errore: { color: '#b91c1c', marginTop: 12 },
} as const;

export function App() {
  const [stato, setStato] = useState<Stato>({ tipo: 'carico' });
  const [invio, setInvio] = useState(false);

  useEffect(() => {
    api.io()
      .then((io) => setStato({ tipo: 'dentro', io }))
      .catch(() => setStato({ tipo: 'email' }));
  }, []);

  const messaggio = (e: unknown) => (e instanceof ErroreRichiesta ? e.message : 'Connessione non riuscita: riprova');

  async function chiediCodice(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const email = String(new FormData(ev.currentTarget).get('email') ?? '');
    setInvio(true);
    try {
      await api.chiediCodice(email);
      setStato({ tipo: 'codice', email: email.trim().toLowerCase() });
    } catch (e) {
      setStato({ tipo: 'email', errore: messaggio(e) });
    } finally {
      setInvio(false);
    }
  }

  async function verifica(ev: FormEvent<HTMLFormElement>, email: string) {
    ev.preventDefault();
    const codice = String(new FormData(ev.currentTarget).get('codice') ?? '');
    setInvio(true);
    try {
      setStato({ tipo: 'dentro', io: await api.verifica(email, codice) });
    } catch (e) {
      setStato({ tipo: 'codice', email, errore: messaggio(e) });
    } finally {
      setInvio(false);
    }
  }

  async function esci() {
    await api.esci().catch(() => undefined);
    setStato({ tipo: 'email' });
  }

  return (
    <main style={stile.pagina}>
      <h1 style={{ fontSize: 26, marginBottom: 4 }}>Quadro</h1>

      {stato.tipo === 'carico' && <p>Un momento…</p>}

      {stato.tipo === 'email' && (
        <form onSubmit={chiediCodice}>
          <p style={{ color: '#4b5563' }}>Entra con la tua email: ti mandiamo un codice di accesso.</p>
          <label>
            Email
            <input name="email" type="email" required autoComplete="email" inputMode="email" style={stile.campo} />
          </label>
          <button type="submit" disabled={invio} style={stile.bottone}>{invio ? 'Invio…' : 'Mandami il codice'}</button>
          {stato.errore && <p role="alert" style={stile.errore}>{stato.errore}</p>}
        </form>
      )}

      {stato.tipo === 'codice' && (
        <form onSubmit={(ev) => verifica(ev, stato.email)}>
          <p style={{ color: '#4b5563' }}>
            Se <strong>{stato.email}</strong> è corretto, ti è arrivato un codice di 6 cifre. Vale 10 minuti.
          </p>
          <label>
            Codice
            <input name="codice" required autoComplete="one-time-code" inputMode="numeric" pattern="\d{6}" maxLength={6} style={{ ...stile.campo, letterSpacing: 6, fontSize: 22 }} />
          </label>
          <button type="submit" disabled={invio} style={stile.bottone}>{invio ? 'Verifico…' : 'Entra'}</button>
          {stato.errore && <p role="alert" style={stile.errore}>{stato.errore}</p>}
          <button type="button" style={stile.link} onClick={() => setStato({ tipo: 'email' })}>Usa un'altra email o chiedi un nuovo codice</button>
        </form>
      )}

      {stato.tipo === 'dentro' && (
        <section>
          <p>Sei dentro come <strong>{stato.io.email}</strong>.</p>
          <p style={{ color: '#4b5563' }}>Qui arriveranno le persone che segui, la storia clinica e l'agenda.</p>
          <button type="button" style={{ ...stile.bottone, background: '#6b7280' }} onClick={esci}>Esci</button>
        </section>
      )}
    </main>
  );
}
