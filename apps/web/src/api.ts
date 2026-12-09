/*
 * Chiamate all'API. Ogni risposta viene validata con lo stesso contratto Zod
 * usato dal server: se le due parti divergono, l'errore emerge subito qui.
 */
import { CodiceInviato, ErroreApi, Io } from '@quadro/shared';
import type { z } from 'zod';

export class ErroreRichiesta extends Error {
  constructor(readonly stato: number, messaggio: string) {
    super(messaggio);
  }
}

async function chiama<T extends z.ZodType>(schema: T, percorso: string, init: RequestInit = {}): Promise<z.infer<T>> {
  const r = await fetch(percorso, {
    ...init,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  const corpo: unknown = await r.json().catch(() => null);
  if (!r.ok) {
    const e = ErroreApi.safeParse(corpo);
    throw new ErroreRichiesta(r.status, e.success ? e.data.errore : `Errore ${r.status}`);
  }
  return schema.parse(corpo);
}

export const api = {
  io: () => chiama(Io, '/api/auth/io'),
  chiediCodice: (email: string) => chiama(CodiceInviato, '/api/auth/codice', { method: 'POST', body: JSON.stringify({ email }) }),
  verifica: (email: string, codice: string) => chiama(Io, '/api/auth/verifica', { method: 'POST', body: JSON.stringify({ email, codice }) }),
  esci: () => fetch('/api/auth/esci', { method: 'POST', credentials: 'same-origin' }),
};
