/*
 * Chiamate all'API. Ogni risposta viene validata con lo stesso contratto Zod
 * usato dal server: se le due parti divergono, l'errore emerge subito qui.
 */
import {
  AnteprimaInvito, CodiceInviato, Consenso, Emergenza, ErroreApi, Famiglia, InvitoCreato, InvitoSchede, Io, CodiceRiserva, EntratoConRiserva, EsitoVerifica, IngressoInAttesa, StatoRiserva, UltimaLettura, OpzioniPasskey, StatoIngresso, PasskeyMia, type Livello, type TipoConsenso,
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
  verifica: (email: string, codice: string) => chiama(EsitoVerifica, '/api/auth/verifica', post({ email, codice })),
  demo: () => chiama(Io, '/api/auth/demo', post()),
  esci: () => chiama(Qualsiasi, '/api/auth/esci', post()),
  mioNome: (nome: string) => chiama(Io, '/api/auth/io', { method: 'PATCH', body: JSON.stringify({ nome }) }),
  anteprimaInvito: (token: string) => chiama(AnteprimaInvito, '/api/auth/invito', post({ token })),

  consensi: () => chiama(Consenso.array(), '/api/consensi'),
  accetta: (tipo: TipoConsenso, versione_documento: string) => chiama(Qualsiasi, '/api/consensi', post({ tipo, versione_documento })),
  revoca: (id: string) => chiama(Qualsiasi, `/api/consensi/${id}/revoca`, post()),

  /* chi vede quale scheda (0049) */
  creaFamiglia: (nome: string) => chiama(z.object({ id: z.string(), nome: z.string() }), '/api/famiglie', post({ nome })),
  daiAccesso: (persona: string, utente: string, livello: Livello, prova?: unknown) => chiama(Qualsiasi, `/api/persone/${persona}/accessi/${utente}`, { method: 'PUT', body: JSON.stringify({ livello, prova }) }),
  togliAccesso: (persona: string, utente: string, prova?: unknown) => chiama(Qualsiasi, `/api/persone/${persona}/accessi/${utente}`, { method: 'DELETE', body: JSON.stringify({ prova }) }),
  delega: (persona: string, libera: boolean) => chiama(Qualsiasi, `/api/persone/${persona}/delega`, { method: 'PUT', body: JSON.stringify({ libera }) }),
  emergenza: (persona: string) => chiama(Emergenza, `/api/persone/${persona}/emergenza`),
  /** 0059: chi non è il rappresentante legale riceve { proposta: true }: l'invito parte con il suo sì */
  invita: (i: z.input<typeof InvitoSchede>) => chiama(z.union([InvitoCreato, z.object({ proposta: z.literal(true) })]), '/api/inviti', post(i)),
  rappresentante: (persona: string, r: { nome: string; email: string; tipo: 'genitore' | 'tutore' | 'amministratore_sostegno'; estremi: string }) =>
    chiama(z.object({ id: z.string(), entrato: z.boolean() }), `/api/persone/${persona}/rappresentanti`, post(r)),
  togliRappresentante: (persona: string, id: string) => chiama(Qualsiasi, `/api/persone/${persona}/rappresentanti/${id}`, { method: 'DELETE' }),
  revocaInvito: (id: string) => chiama(Qualsiasi, `/api/inviti/${id}/revoca`, post()),
  accettaInvito: (token: string) => chiama(z.object({ persone: z.array(z.string()), avviso: z.string().optional() }), '/api/inviti/accetta', post({ token })),
  accettaRichiesta: (id: string, livello?: Livello, famiglia_id?: string) => chiama(Qualsiasi, `/api/richieste/${id}/accetta`, post({ livello, famiglia_id })),
  codiceSchedaMia: (codice_fiscale: string, email: string) => chiama(Qualsiasi, '/api/scheda-mia/codice', post({ codice_fiscale, email })),
  confermaSchedaMia: (codice_fiscale: string, email: string, codice: string) => chiama(z.object({ persona_id: z.string() }), '/api/scheda-mia/conferma', post({ codice_fiscale, email, codice })),
  chiediSchedaMia: (codice_fiscale: string) => chiama(Qualsiasi, '/api/scheda-mia/chiedi', post({ codice_fiscale })),

  passkey: () => chiama(PasskeyMia.array(), '/api/auth/passkey'),
  opzioniAttiva: () => chiama(OpzioniPasskey, '/api/auth/passkey/registra/opzioni', post()),
  attivaPasskey: (sfida: string, risposta: unknown) => chiama(PasskeyMia, '/api/auth/passkey/registra', post({ sfida, risposta })),
  rinominaPasskey: (id: string, nome: string) => chiama(PasskeyMia, `/api/auth/passkey/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ nome }) }),
  togliPasskey: (id: string, prova?: unknown) => chiama(Qualsiasi, `/api/auth/passkey/${encodeURIComponent(id)}`, { method: 'DELETE', body: JSON.stringify(prova ? { prova } : {}) }),
  opzioniEntra: () => chiama(OpzioniPasskey, '/api/auth/passkey/accesso/opzioni', post()),
  entraPasskey: (sfida: string, risposta: unknown) => chiama(Io, '/api/auth/passkey/accesso', post({ sfida, risposta })),

  /* ingresso da un dispositivo nuovo (0062) */
  statoIngresso: (gettone: string) => chiama(StatoIngresso, '/api/ingressi/stato', post({ gettone })),
  aspettaIngresso: (gettone: string) => chiama(StatoIngresso, '/api/ingressi/aspetta', post({ gettone })),
  ingressi: () => chiama(IngressoInAttesa.array(), '/api/ingressi'),
  /* codice di riserva (0063) */
  riserva: () => chiama(StatoRiserva, '/api/ingressi/riserva'),
  creaRiserva: (prova?: unknown) => chiama(CodiceRiserva, '/api/ingressi/riserva', post(prova ? { prova } : {})),
  usaRiserva: (gettone: string, codice: string) => chiama(EntratoConRiserva, '/api/ingressi/riserva/usa', post({ gettone, codice })),
  ultimeLetture: () => chiama(UltimaLettura.array(), '/api/ultime-letture'),
  opzioniConferma: () => chiama(OpzioniPasskey, '/api/auth/conferma/opzioni', post({ perche: 'ingresso' })),
  confermaIngresso: (id: string, prova: unknown) => chiama(Qualsiasi, `/api/ingressi/${encodeURIComponent(id)}/si`, post({ prova })),
  bloccaIngresso: (id: string) => chiama(Qualsiasi, `/api/ingressi/${encodeURIComponent(id)}/no`, post()),

  famiglie: () => chiama(Famiglia.array(), '/api/famiglie'),
  rinominaFamiglia: (id: string, nome: string) => chiama(Qualsiasi, `/api/famiglie/${id}`, { method: 'PATCH', body: JSON.stringify({ nome }) }),
  togliDallaFamiglia: (id: string, utente: string) => chiama(Qualsiasi, `/api/famiglie/${id}/membri/${utente}`, { method: 'DELETE' }),
  parentela: (persona: string, relazione: string) => chiama(Qualsiasi, `/api/persone/${persona}/parentela`, { method: 'PUT', body: JSON.stringify({ relazione }) }),
  famiglieDi: (persona: string, famiglie: string[]) => chiama(Qualsiasi, `/api/persone/${persona}/famiglie`, { method: 'PUT', body: JSON.stringify({ famiglie }) }),
  ignoraRichiesta: (id: string) => chiama(Qualsiasi, `/api/richieste/${id}/ignora`, post()),
};

export const messaggio = (e: unknown) => (e instanceof ErroreRichiesta ? e.message : 'Connessione non riuscita: riprova');
