/*
 * Errori dell'app verso il server (0052, QD-T02 lacuna S4): solo tipo, messaggio ripulito e schermata, mai dati.
 * Al massimo 5 per pagina aperta, mandati insieme dopo 2 secondi. Se non si è entrati il server risponde 401: pazienza.
 */
import { ripulisciDove, ripulisciErrore } from '@quadro/shared';

type Voce = { tipo: string; messaggio: string; dove: string };
const coda: Voce[] = [];
let mandati = 0, timer: ReturnType<typeof setTimeout> | undefined;

export function segnalaErrore(e: unknown) {
  if (mandati >= 5) return;
  const err = e instanceof Error ? e : new Error(typeof e === 'string' ? e : 'errore senza messaggio');
  const dove = ripulisciDove(location.hash.split('/').slice(0, 2).join('/') || location.pathname);
  coda.push({ tipo: ripulisciErrore(err.name || 'Error', 40), messaggio: ripulisciErrore(err.message), dove });
  mandati++;
  timer ??= setTimeout(() => {
    timer = undefined;
    const errori = coda.splice(0);
    void fetch('/api/errori', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ errori }) }).catch(() => undefined);
  }, 2000);
}

export function ascoltaErrori() {
  addEventListener('error', (ev) => segnalaErrore(ev.error ?? ev.message));
  addEventListener('unhandledrejection', (ev) => segnalaErrore(ev.reason));
}
