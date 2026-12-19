/*
 * Errori tecnici (0052, QD-T02 lacuna S4). L'app manda i suoi (ripuliti anche lì), il server registra i propri;
 * ogni giorno, se ce ne sono stati, un riepilogo agli amministratori. Mai chi, mai dati: regola 8.
 */
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { ripulisciDove, ripulisciErrore, SegnalaErrori } from '@quadro/shared';
import type { Contesto, Env } from './env';
import { richiediUtente } from './accesso';
import { leggiJson } from './comuni';

export async function registraErrore(env: Env, origine: 'app' | 'server', tipo: string, messaggio: string, dove: string): Promise<void> {
  const ora = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO errori (giorno, origine, tipo, messaggio, dove, versione, ultima) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (giorno, origine, tipo, messaggio, dove) DO UPDATE SET volte = volte + 1, ultima = excluded.ultima, versione = excluded.versione`)
    .bind(ora.slice(0, 10), origine, ripulisciErrore(tipo, 40) || 'Errore', ripulisciErrore(messaggio), ripulisciDove(dove), env.VERSIONE ?? '', ora).run();
}

export const errori = new Hono<Contesto>();
errori.use('/errori', richiediUtente, bodyLimit({ maxSize: 8 * 1024, onError: (c) => c.json({ errore: 'Richiesta troppo grande' }, 413) }));
errori.post('/errori', async (c) => {
  const d = SegnalaErrori.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: 'Segnalazione non valida' }, 400);
  for (const e of d.data.errori) await registraErrore(c.env, 'app', e.tipo, e.messaggio, e.dove);
  return c.body(null, 204);
});

/** Per il riepilogo del giorno: quanti, e i più frequenti (già ripuliti). */
export async function erroriDelGiorno(env: Env, giorno: string) {
  const r = await env.DB.prepare('SELECT origine, tipo, messaggio, dove, volte FROM errori WHERE giorno = ? ORDER BY volte DESC LIMIT 20').bind(giorno)
    .all<{ origine: string; tipo: string; messaggio: string; dove: string; volte: number }>();
  return r.results;
}
