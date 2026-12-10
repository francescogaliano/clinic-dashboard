import type { Ambiente, Io } from '@quadro/shared';

/** Risorse che Cloudflare mette a disposizione del Worker (vedi wrangler.jsonc). */
export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  ASSETS: Fetcher;
  AMBIENTE: Ambiente;
  /** Commit da cui e' stato pubblicato il Worker; lo imposta la pipeline. */
  VERSIONE?: string;
  /** Mittente delle email, es. "Quadro <accesso@dominio>". */
  MITTENTE_EMAIL?: string;
  /** Casella a cui arrivano le risposte alle email automatiche, es. "supporto@dominio". */
  RISPONDI_A_EMAIL?: string;
  /** Segreto: chiave delle impronte HMAC (codici, IP). Mai nel repo. */
  AUTH_SEGRETO?: string;
  /** Segreto: chiave API di Resend per l'invio delle email. Mai nel repo. */
  RESEND_API_KEY?: string;
}

/** Valori che i middleware mettono a disposizione delle rotte. */
export interface Variabili {
  utente: Io;
  sessioneId: string;
}

export type Contesto = { Bindings: Env; Variables: Variabili };
