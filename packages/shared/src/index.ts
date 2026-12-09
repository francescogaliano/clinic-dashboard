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
