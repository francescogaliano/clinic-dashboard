/*
 * Protezioni trasversali dell'API.
 */
import type { MiddlewareHandler } from 'hono';
import type { Contesto } from './env';

const METODI_SICURI = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Contro le richieste forgiate da altri siti (CSRF): ogni richiesta che
 * modifica qualcosa deve dichiarare di venire dalla nostra stessa origine.
 * I browser mettono sempre l'intestazione Origin sulle POST fatte con fetch;
 * se manca o e' diversa, la richiesta non parte dalla nostra app.
 * Si somma al cookie SameSite=Strict: due difese indipendenti.
 */
export const stessaOrigine: MiddlewareHandler<Contesto> = async (c, next) => {
  if (METODI_SICURI.has(c.req.method)) return next();
  const origine = c.req.header('Origin');
  const nostra = new URL(c.req.url).origin;
  if (!origine || origine !== nostra) {
    return c.json({ errore: 'Richiesta non consentita' }, 403);
  }
  return next();
};
