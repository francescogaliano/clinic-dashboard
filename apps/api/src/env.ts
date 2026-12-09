import type { Ambiente } from '@quadro/shared';

/** Risorse che Cloudflare mette a disposizione del Worker (vedi wrangler.jsonc). */
export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  ASSETS: Fetcher;
  AMBIENTE: Ambiente;
  /** Commit da cui e' stato pubblicato il Worker; lo imposta la pipeline. */
  VERSIONE?: string;
}
