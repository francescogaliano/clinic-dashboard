/*
 * Chiamate all'API. Ogni risposta viene validata con lo stesso contratto Zod
 * usato dal server: se le due parti divergono, l'errore emerge subito qui.
 */
import {
  AnteprimaInvito, CodiceInviato, Consenso, ErroreApi, Invito, InvitoCreato, Io, Membro, Persona, Spazio,
  type NuovaPersona, type NuovoInvito, type TipoConsenso,
} from '@quadro/shared';
import { z } from 'zod';

export class ErroreRichiesta extends Error {
  constructor(readonly stato: number, messaggio: string) {
    super(messaggio);
  }
}

export async function chiama<T extends z.ZodType>(schema: T, percorso: string, init: RequestInit = {}): Promise<z.infer<T>> {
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
export const post = (corpo: unknown = {}): RequestInit => ({ method: 'POST', body: JSON.stringify(corpo) });
const Qualsiasi = z.unknown();

export const api = {
  io: () => chiama(Io, '/api/auth/io'),
  chiediCodice: (email: string) => chiama(CodiceInviato, '/api/auth/codice', post({ email })),
  verifica: (email: string, codice: string) => chiama(Io, '/api/auth/verifica', post({ email, codice })),
  esci: () => chiama(Qualsiasi, '/api/auth/esci', post()),
  mioNome: (nome: string) => chiama(Io, '/api/auth/io', { method: 'PATCH', body: JSON.stringify({ nome }) }),
  anteprimaInvito: (token: string) => chiama(AnteprimaInvito, '/api/auth/invito', post({ token })),

  consensi: () => chiama(Consenso.array(), '/api/consensi'),
  accetta: (tipo: TipoConsenso, versione_documento: string) => chiama(Qualsiasi, '/api/consensi', post({ tipo, versione_documento })),
  revoca: (id: string) => chiama(Qualsiasi, `/api/consensi/${id}/revoca`, post()),

  spazi: () => chiama(Spazio.array(), '/api/spazi'),
  creaSpazio: (nome: string) => chiama(Spazio, '/api/spazi', post({ nome })),
  persone: (spazio: string) => chiama(Persona.array(), `/api/spazi/${spazio}/persone`),
  creaPersona: (spazio: string, p: NuovaPersona) => chiama(Persona, `/api/spazi/${spazio}/persone`, post(p)),
  membri: (spazio: string) => chiama(Membro.array(), `/api/spazi/${spazio}/membri`),
  togliMembro: (spazio: string, utente: string) => chiama(Qualsiasi, `/api/spazi/${spazio}/membri/${utente}`, { method: 'DELETE' }),
  inviti: (spazio: string) => chiama(Invito.array(), `/api/spazi/${spazio}/inviti`),
  invita: (spazio: string, i: NuovoInvito) => chiama(InvitoCreato, `/api/spazi/${spazio}/inviti`, post(i)),
  revocaInvito: (spazio: string, id: string) => chiama(Qualsiasi, `/api/spazi/${spazio}/inviti/${id}/revoca`, post()),
  accettaInvito: (token: string) => chiama(z.object({ spazio_id: z.string() }), '/api/inviti/accetta', post({ token })),
};

export const messaggio = (e: unknown) => (e instanceof ErroreRichiesta ? e.message : 'Connessione non riuscita: riprova');
