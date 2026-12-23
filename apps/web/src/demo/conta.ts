/*
 * Il conteggio delle demo (0066): un +1 al totale del giorno, con l'etichetta del link. Parte senza cookie, così non si lega
 * a nessuno nemmeno se c'è un account aperto. Se non arriva, pazienza: la demo va avanti.
 */
import type { ContaDemo } from '@quadro/shared';
import type { z } from 'zod';
import { leggiSegno, scriviSegno } from './deposito';

const vera = window.fetch.bind(window);
/** `?da=instagram` nel link da condividere; senza, «link» per /demo e «ingresso» per il pulsante sotto l'email. */
function etichetta(): string {
  const e = (new URLSearchParams(location.search).get('da') ?? '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24);
  return e || (location.pathname === '/demo' ? 'link' : 'ingresso');
}
const manda = (c: z.infer<typeof ContaDemo>) => { void vera('/api/conta-demo', { method: 'POST', credentials: 'omit', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c) }).catch(() => undefined); };

export async function contaAperta(): Promise<void> { const da = etichetta(); await scriviSegno({ da, registrati: false }); manda({ passo: 'aperta', da }); }
/** una volta sola per demo, anche se si va e si torna */
export async function contaRegistrati(): Promise<void> {
  const s = await leggiSegno(); if (!s || s.registrati) return;
  await scriviSegno({ ...s, registrati: true }); manda({ passo: 'registrati', da: s.da });
}
export const contaAccount = (da: string) => manda({ passo: 'account', da });
