/*
 * La lista degli ammessi alla prova (doc 19, blocco 9). La gestisce solo chi amministra Quadro: le email nel Worker
 * secret AMMINISTRATORI. Aggiungere qualcuno manda un'email di invito (senza dati di nessuno).
 */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { leggiJson, primoErrore } from './comuni';
import { inviaEmail } from './email';
import { registra } from './registro';

export const ammessi = new Hono<Contesto>();
ammessi.use('/ammessi', richiediUtente);
ammessi.use('/ammessi/*', richiediUtente);

export function amministra(c: Context<Contesto>): boolean {
  const chi = (c.env.AMMINISTRATORI ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  return chi.includes(c.get('utente').email.toLowerCase());
}
const NO = { errore: 'Non trovato' } as const;

/** Se chi chiede amministra: serve solo a mostrare le prove riservate (doc 33). Non dice chi altro amministra. */
ammessi.get('/ammessi/io', (c) => c.json({ amministratore: amministra(c) }));

ammessi.get('/ammessi', async (c) => {
  /* con la registrazione aperta la lista non serve: la sezione non si mostra */
  if (!amministra(c) || c.env.REGISTRAZIONE === 'libera') return c.json(NO, 404);
  const r = await c.env.DB.prepare('SELECT email, aggiunto, usato FROM ammessi ORDER BY aggiunto DESC').all<{ email: string; aggiunto: string; usato: string | null }>();
  return c.json(r.results);
});

ammessi.post('/ammessi', async (c) => {
  if (!amministra(c)) return c.json(NO, 404);
  const d = z.object({ email: z.string().trim().toLowerCase().email('Email non valida').max(200) }).safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const io = c.get('utente');
  const r = await c.env.DB.prepare('INSERT INTO ammessi (email, aggiunto, aggiunto_da) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING')
    .bind(d.data.email, new Date().toISOString(), io.id).run();
  if (r.meta.changes && c.env.RESEND_API_KEY) {
    const sito = new URL(c.req.url).origin;
    try {
      await inviaEmail(c.env.RESEND_API_KEY, c.env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', {
        a: d.data.email, oggetto: 'Sei invitato a provare Quadro Clinico',
        testo: `Ciao, ti invito a provare Quadro Clinico: tiene in ordine referti, medicine, visite e appuntamenti di chi segui.\n\n` +
          `Entra da ${sito} con questa email: ti arriva un codice, niente password.\n\nÈ una prova: se qualcosa non torna, rispondi a questa email.\n`,
      }, c.env.RISPONDI_A_EMAIL);
    } catch { /* l'ammissione resta: si può rimandare l'invito a voce */ }
  }
  await registra(c.env.DB, { utenteId: io.id, azione: 'modifica', risorsa: 'ammessi', dettaglio: { fase: 'aggiunto' } });
  const x = await c.env.DB.prepare('SELECT email, aggiunto, usato FROM ammessi WHERE email = ?').bind(d.data.email).first();
  return c.json(x, r.meta.changes ? 201 : 200);
});

ammessi.post('/ammessi/togli', async (c) => {
  if (!amministra(c)) return c.json(NO, 404);
  const d = z.object({ email: z.string().trim().toLowerCase().max(200) }).safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  /* chi è già entrato resta: si toglie solo l'invito non ancora usato */
  const r = await c.env.DB.prepare('DELETE FROM ammessi WHERE email = ? AND usato IS NULL').bind(d.data.email).run();
  if (!r.meta.changes) return c.json({ errore: 'Non c’è un invito da togliere (forse è già entrato)' }, 409);
  await registra(c.env.DB, { utenteId: c.get('utente').id, azione: 'modifica', risorsa: 'ammessi', dettaglio: { fase: 'tolto' } });
  return c.json({ tolto: true });
});
