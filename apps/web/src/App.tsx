import { useEffect, useState } from 'react';
import { Salute } from '@quadro/shared';

type Stato = { tipo: 'carico' } | { tipo: 'ok'; salute: Salute } | { tipo: 'errore'; messaggio: string };

/** Pagina provvisoria: mostra lo stato del servizio finche' non ci sono login e dati. */
export function App() {
  const [stato, setStato] = useState<Stato>({ tipo: 'carico' });

  useEffect(() => {
    fetch('/api/salute')
      .then(async (r) => Salute.parse(await r.json()))
      .then((salute) => setStato({ tipo: 'ok', salute }))
      .catch((e: unknown) => setStato({ tipo: 'errore', messaggio: e instanceof Error ? e.message : String(e) }));
  }, []);

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 560, margin: '48px auto', padding: '0 16px' }}>
      <h1 style={{ fontSize: 24 }}>Quadro</h1>
      <p style={{ color: '#555' }}>Ambiente in costruzione.</p>
      {stato.tipo === 'carico' && <p>Controllo il servizio…</p>}
      {stato.tipo === 'errore' && <p role="alert">Servizio non raggiungibile: {stato.messaggio}</p>}
      {stato.tipo === 'ok' && (
        <ul>
          <li>Ambiente: {stato.salute.ambiente}</li>
          <li>Versione: {stato.salute.versione}</li>
          <li>Database: {stato.salute.db.ok ? `ok (${stato.salute.db.migrazioni} migrazioni)` : 'non raggiungibile'}</li>
          <li>File: {stato.salute.file.ok ? 'ok' : 'non raggiungibili'}</li>
        </ul>
      )}
    </main>
  );
}
