import type { Ambiente, Io } from '@quadro/shared';

/** Risorse che Cloudflare mette a disposizione del Worker (vedi wrangler.jsonc). */
export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  ASSETS: Fetcher;
  AMBIENTE: Ambiente;
  /** Commit da cui è stato pubblicato il Worker; lo imposta la pipeline. */
  VERSIONE?: string;
  /** Mittente delle email, es. "Quadro <accesso@dominio>". */
  MITTENTE_EMAIL?: string;
  /** Casella a cui arrivano le risposte alle email automatiche, es. "supporto@dominio". */
  RISPONDI_A_EMAIL?: string;
  /** Segreto: chiave delle impronte HMAC (codici, IP). Mai nel repo. */
  AUTH_SEGRETO?: string;
  /** Segreto: chiave API di Resend per l'invio delle email. Mai nel repo. */
  RESEND_API_KEY?: string;
  /** Chi si può registrare (doc 19, blocco 9): 'invito' (predefinito se manca) o 'libera'. Dal 14/12 Francesco: 'libera' in tutti gli ambienti. */
  REGISTRAZIONE?: 'invito' | 'libera';
  /** Segreto: email di chi amministra Quadro (separate da virgole): gestisce la lista degli ammessi. Mai nel repo. */
  AMMINISTRATORI?: string;
  /** Bucket delle copie di sicurezza (blocco 6): manca dove le copie non servono (staging, prove). */
  COPIE?: R2Bucket;
  /** Pannello: la chiave d'emergenza se la passkey e i codici di recupero sono persi (la mette il titolare, a mano; poi la toglie) */
  CHIAVE_EMERGENZA_PANNELLO?: string;
  /** «1»: l'assistenza su richiesta è accesa anche in produzione (dopo l'aggiornamento di informativa e termini) */
  ASSISTENZA_ATTIVA?: string;
  /** Segreto: chiave PUBBLICA RSA (PEM) con cui si cifrano le copie. La privata non sta mai qui. */
  BACKUP_CHIAVE_PUBBLICA?: string;
  /** Segreto: chiave API di Amazon Bedrock (doc 26). Solo dove si prova la lettura con l'AI. Mai nel repo. */
  BEDROCK_API_KEY?: string;
}

/** Valori che i middleware mettono a disposizione delle rotte. */
export interface Variabili {
  /** la chiave di invio di questa richiesta è già stata guardata (0045) */
  invio?: boolean;
  utente: Io;
  sessioneId: string;
}

export type Contesto = { Bindings: Env; Variables: Variabili };
