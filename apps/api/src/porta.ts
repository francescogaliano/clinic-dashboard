/*
 * La porta di chi amministra: essere nell'elenco non basta, il pannello dev'essere aperto (passkey, codice di recupero
 * o chiave d'emergenza) su QUESTA sessione e usato negli ultimi 30 minuti. Sta in un file suo perché la usano sia il
 * pannello sia i comandi sotto /amministrazione e /ammessi.
 */
import type { Context, MiddlewareHandler } from 'hono';
import type { Contesto } from './env';

export const PANNELLO_MINUTI = 30;

export function amministra(c: Context<Contesto>): boolean {
  const chi = (c.env.AMMINISTRATORI ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  return chi.includes(c.get('utente').email.toLowerCase());
}
export const emailAmministra = (env: Contesto['Bindings'], email: string) =>
  (env.AMMINISTRATORI ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).includes(email.toLowerCase());

export async function pannelloAperto(c: Context<Contesto>): Promise<boolean> {
  const a = await c.env.DB.prepare('SELECT ultimo FROM pannello_aperture WHERE sessione_id = ? AND utente_id = ?')
    .bind(c.get('sessioneId'), c.get('utente').id).first<{ ultimo: string }>();
  return Boolean(a && Date.parse(a.ultimo) >= Date.now() - PANNELLO_MINUTI * 60_000);
}

/** Il pannello è aperto su questa sessione; ogni richiesta lo tiene aperto. */
export const richiediPannello: MiddlewareHandler<Contesto> = async (c, next) => {
  if (!(await pannelloAperto(c))) return c.json({ errore: 'Il pannello è chiuso: aprilo di nuovo', chiuso: true }, 401);
  await c.env.DB.prepare('UPDATE pannello_aperture SET ultimo = ? WHERE sessione_id = ?').bind(new Date().toISOString(), c.get('sessioneId')).run();
  return next();
};

/** Chi non amministra riceve 404 e non sa che la rotta esiste; chi amministra, 401 finché non apre il pannello. */
export const soloAmministra: MiddlewareHandler<Contesto> = async (c, next) =>
  (amministra(c) ? richiediPannello(c, next) : c.json({ errore: 'Non trovato' }, 404));
