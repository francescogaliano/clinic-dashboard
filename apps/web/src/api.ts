/*
 * Chiamate all'API. Ogni risposta viene validata con lo stesso contratto Zod
 * usato dal server: se le due parti divergono, l'errore emerge subito qui.
 */
import {
  AnteprimaInvito, CodiceInviato, Consenso, ErroreApi, Famiglia, OpzioniPasskey, PasskeyMia, Invito, InvitoCreato, Io, Membro, Persona, Spazio,
  type NuovaPersona, type NuovoInvito, type TipoConsenso,
} from '@quadro/shared';
import { z } from 'zod';
import { invia, protetta } from './invio';

export class ErroreRichiesta extends Error {
  constructor(readonly stato: number, messaggio: string) {
    super(messaggio);
  }
}

export async function chiama<T extends z.ZodType>(schema: T, percorso: string, init: RequestInit = {}): Promise<z.infer<T>> {
  const tutto: RequestInit = { ...init, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...((init.headers ?? {}) as Record<string, string>) } };
  const r = protetta(percorso, init.method) ? await invia(percorso, tutto, String(init.body ?? '')) : await fetch(percorso, tutto);
  const corpo: unknown = await r.json().catch(() => null);
  if (!r.ok) {
    const e = ErroreApi.safeParse(corpo);
    throw new ErroreRichiesta(r.status, e.success ? e.data.errore : `Errore ${r.status}`);
  }
  /* era già entrata prima che cadesse la rete: torna solo l'id */
  if ((corpo as { ripetuta?: boolean } | null)?.ripetuta === true) return corpo as z.infer<T>;
  return schema.parse(corpo);
}
export const post = (corpo: unknown = {}): RequestInit => ({ method: 'POST', body: JSON.stringify(corpo) });
const Qualsiasi = z.unknown();

export const api = {
  io: () => chiama(Io, '/api/auth/io'),
  maggiorenne: () => chiama(Qualsiasi, '/api/auth/maggiorenne', post({})),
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

  passkey: () => chiama(PasskeyMia.array(), '/api/auth/passkey'),
  opzioniAttiva: () => chiama(OpzioniPasskey, '/api/auth/passkey/registra/opzioni', post()),
  attivaPasskey: (sfida: string, risposta: unknown) => chiama(PasskeyMia, '/api/auth/passkey/registra', post({ sfida, risposta })),
  rinominaPasskey: (id: string, nome: string) => chiama(PasskeyMia, `/api/auth/passkey/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ nome }) }),
  togliPasskey: (id: string) => chiama(Qualsiasi, `/api/auth/passkey/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  opzioniEntra: () => chiama(OpzioniPasskey, '/api/auth/passkey/accesso/opzioni', post()),
  entraPasskey: (sfida: string, risposta: unknown) => chiama(Io, '/api/auth/passkey/accesso', post({ sfida, risposta })),

  famiglie: () => chiama(Famiglia.array(), '/api/famiglie'),
  rinominaGruppo: (spazio: string, nome: string) => chiama(Qualsiasi, `/api/spazi/${spazio}`, { method: 'PATCH', body: JSON.stringify({ nome }) }),
  chiudiGruppo: (spazio: string) => chiama(Qualsiasi, `/api/spazi/${spazio}`, { method: 'DELETE' }),
  cambiaRuolo: (spazio: string, utente: string, ruolo: string) => chiama(Qualsiasi, `/api/spazi/${spazio}/membri/${utente}`, { method: 'PATCH', body: JSON.stringify({ ruolo }) }),
  parentela: (persona: string, relazione: string) => chiama(Qualsiasi, `/api/persone/${persona}/parentela`, { method: 'PUT', body: JSON.stringify({ relazione }) }),
  sposta: (persona: string, spazio_id: string) => chiama(Qualsiasi, `/api/persone/${persona}/sposta`, post({ spazio_id })),
  ignoraRichiesta: (id: string) => chiama(Qualsiasi, `/api/richieste/${id}/ignora`, post()),
};

export const messaggio = (e: unknown) => (e instanceof ErroreRichiesta ? e.message : 'Connessione non riuscita: riprova');
