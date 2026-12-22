import type { Context } from 'hono';
import type { Contesto } from './env';

/**
 * Lavoro che non deve allungare la risposta (e quindi non deve raccontare, con il tempo, se si è trovato qualcosa).
 * Nel Worker continua dopo la risposta; nelle prove, dove non c'è, si aspetta qui.
 */
export async function dopo(c: Context<Contesto>, lavoro: () => Promise<unknown>): Promise<void> {
  const p = lavoro().catch((e: unknown) => { console.error('lavoro dopo la risposta', e instanceof Error ? e.name : ''); });
  let ctx: { waitUntil(p: Promise<unknown>): void } | null = null;
  try { ctx = c.executionCtx; } catch { /* fuori dal Worker */ }
  if (ctx) ctx.waitUntil(p); else await p;
}
