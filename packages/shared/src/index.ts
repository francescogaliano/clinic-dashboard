/*
 * Contratti condivisi fra app e API.
 *
 * Ogni forma di dato che attraversa la rete e' definita UNA volta qui, con
 * Zod: l'API valida cio' che riceve, l'app valida cio' che legge, e i tipi
 * TypeScript derivano dagli stessi schemi. Una regola scritta qui vale ovunque.
 */
import { z } from 'zod';

export const AMBIENTI = ['dev', 'staging', 'prod'] as const;
export const Ambiente = z.enum(AMBIENTI);
export type Ambiente = z.infer<typeof Ambiente>;

/** Risposta di GET /api/salute: stato del servizio, senza alcun dato personale. */
export const Salute = z.object({
  ok: z.boolean(),
  ambiente: Ambiente,
  versione: z.string(),
  db: z.object({ ok: z.boolean(), migrazioni: z.number().int().nonnegative().nullable() }),
  file: z.object({ ok: z.boolean() }),
});
export type Salute = z.infer<typeof Salute>;

/** Ruoli di un membro dentro uno spazio (una famiglia). */
export const RUOLI = ['titolare', 'caregiver', 'lettore'] as const;
export const Ruolo = z.enum(RUOLI);
export type Ruolo = z.infer<typeof Ruolo>;

/** Tipi di consenso registrati. Ogni consenso e' legato alla versione del documento accettato. */
export const TIPI_CONSENSO = ['termini', 'privacy', 'dati_salute', 'ai_estrazione', 'rappresentanza'] as const;
export const TipoConsenso = z.enum(TIPI_CONSENSO);
export type TipoConsenso = z.infer<typeof TipoConsenso>;

/**
 * Base giuridica con cui una persona seguita entra nel sistema.
 * - se_stesso: l'utente traccia i propri dati
 * - consenso_interessato: la persona seguita ha dato il proprio consenso
 * - rappresentante_legale: tutore, amministratore di sostegno, genitore di un minore
 */
export const BASI_GIURIDICHE = ['se_stesso', 'consenso_interessato', 'rappresentante_legale'] as const;
export const BaseGiuridica = z.enum(BASI_GIURIDICHE);
export type BaseGiuridica = z.infer<typeof BaseGiuridica>;

/* ---------------------------------------------------------------- accesso */

/** Email normalizzata: spazi tolti e tutto minuscolo, cosi' non nascono doppioni. */
export const Email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ message: 'Indirizzo email non valido' }).max(254));

export const RichiestaCodice = z.object({ email: Email });
export type RichiestaCodice = z.infer<typeof RichiestaCodice>;

export const VerificaCodice = z.object({
  email: Email,
  codice: z.string().trim().regex(/^\d{6}$/, 'Il codice e\' di 6 cifre'),
});
export type VerificaCodice = z.infer<typeof VerificaCodice>;

/** L'utente collegato, come lo vede l'app. */
export const Io = z.object({
  id: z.string(),
  email: z.string(),
  nome: z.string(),
});
export type Io = z.infer<typeof Io>;

/** Forma unica degli errori dell'API. */
export const ErroreApi = z.object({ errore: z.string() });
export type ErroreApi = z.infer<typeof ErroreApi>;

/** Risposta di POST /api/auth/codice: sempre la stessa, che l'email sia nota o no. */
export const CodiceInviato = z.object({ inviato: z.literal(true) });
export type CodiceInviato = z.infer<typeof CodiceInviato>;

/* ---------------------------------------------------------------- consensi */

/**
 * Versione corrente di ogni documento da accettare. Quando un testo cambia, si
 * cambia la versione qui: chi aveva accettato la vecchia dovra' riaccettare.
 * ATTENZIONE: sono bozze. Prima di qualsiasi utente esterno servono i testi
 * definitivi scritti con un legale.
 */
export const VERSIONI_DOCUMENTI = {
  termini: 'bozza-2026-12',
  privacy: 'bozza-2026-12',
  dati_salute: 'bozza-2026-12',
  rappresentanza: 'bozza-2026-12',
  ai_estrazione: 'bozza-2026-12',
} as const satisfies Record<TipoConsenso, string>;

/** Senza questi due consensi validi non si crea nessuno spazio. */
export const CONSENSI_ACCOUNT = ['termini', 'privacy'] as const;

export const Consenso = z.object({
  id: z.string(),
  tipo: TipoConsenso,
  versione_documento: z.string(),
  spazio_id: z.string().nullable(),
  persona_id: z.string().nullable(),
  dato: z.string(),
  revocato: z.string().nullable(),
});
export type Consenso = z.infer<typeof Consenso>;

export const NuovoConsensoAccount = z.object({
  tipo: z.enum(CONSENSI_ACCOUNT),
  versione_documento: z.string().min(1).max(64),
});
export type NuovoConsensoAccount = z.infer<typeof NuovoConsensoAccount>;

/* ------------------------------------------------------------------- spazi */

const Nome = z.string().trim().min(1, 'Serve un nome').max(80);

export const NuovoSpazio = z.object({ nome: Nome });
export type NuovoSpazio = z.infer<typeof NuovoSpazio>;

export const Spazio = z.object({
  id: z.string(),
  nome: z.string(),
  ruolo: Ruolo,
  persone: z.number().int().nonnegative(),
});
export type Spazio = z.infer<typeof Spazio>;

/* ---------------------------------------------------------------- persone */

const DataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data nel formato AAAA-MM-GG');

/**
 * Una persona entra nel sistema SOLO con una base giuridica dichiarata, e la
 * dichiarazione diventa un consenso registrato nella stessa operazione.
 * - se_stesso / consenso_interessato: consenso «dati_salute»
 * - rappresentante_legale: consenso «rappresentanza», con gli estremi della
 *   nomina obbligatori (es. decreto del giudice tutelare)
 */
export const NuovaPersona = z
  .object({
    nome: Nome,
    cognome: z.string().trim().max(80).default(''),
    nato: DataIso.nullable().default(null),
    base_giuridica: BaseGiuridica,
    versione_documento: z.string().min(1).max(64),
    estremi: z.string().trim().max(500).default(''),
  })
  .refine((p) => p.base_giuridica !== 'rappresentante_legale' || p.estremi.length >= 5, {
    message: 'Per un rappresentante legale servono gli estremi della nomina',
    path: ['estremi'],
  });
export type NuovaPersona = z.input<typeof NuovaPersona>;

export const Persona = z.object({
  id: z.string(),
  spazio_id: z.string(),
  nome: z.string(),
  cognome: z.string(),
  nato: z.string().nullable(),
  base_giuridica: BaseGiuridica.nullable(),
});
export type Persona = z.infer<typeof Persona>;

/* ---------------------------------------------------------- membri, inviti */

export const Membro = z.object({
  utente_id: z.string(),
  email: z.string(),
  nome: z.string(),
  ruolo: Ruolo,
  aggiunto: z.string(),
});
export type Membro = z.infer<typeof Membro>;

export const NuovoInvito = z.object({
  email: Email,
  ruolo: z.enum(['caregiver', 'lettore']),
});
export type NuovoInvito = z.input<typeof NuovoInvito>;

/** Risposta alla creazione di un invito: il link si puo' anche condividere a mano. */
export const InvitoCreato = z.object({ id: z.string(), link: z.string(), scade: z.string() });
export type InvitoCreato = z.infer<typeof InvitoCreato>;

export const Invito = z.object({
  id: z.string(),
  email: z.string(),
  ruolo: z.enum(['caregiver', 'lettore']),
  creato: z.string(),
  scade: z.string(),
});
export type Invito = z.infer<typeof Invito>;

export const AccettaInvito = z.object({ token: z.string().min(20).max(200) });
