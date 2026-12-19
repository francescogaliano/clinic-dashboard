/*
 * Service desk (0054, canvas AD4). L'utente segnala dall'app; l'amministratore vede, risponde (l'email parte a chi ha
 * scritto) e chiude dal pannello. Le richieste sui diritti hanno la scadenza dei 30 giorni. Avviso agli amministratori a
 * ogni segnalazione nuova, senza il testo.
 */
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { NuovaSegnalazione, ripulisciDove, ripulisciErrore } from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { leggiJson, primoErrore } from './comuni';
import { scriviAgliAmministratori } from './conservazione';
import { nuovoId } from './cripto';
import { inviaEmail } from './email';
import { registra } from './registro';

const GIORNO = 86_400_000;
const iso = (t: number) => new Date(t).toISOString();
const NOMI: Record<string, string> = { problema: 'un problema', idea: 'un’idea', domanda: 'una domanda', diritti: 'una richiesta sui dati' };

export const segnalazioni = new Hono<Contesto>();
segnalazioni.use('/segnalazioni', richiediUtente, bodyLimit({ maxSize: 8 * 1024, onError: (c) => c.json({ errore: 'Testo troppo lungo' }, 413) }));

segnalazioni.post('/segnalazioni', async (c) => {
  const d = NuovaSegnalazione.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const io = c.get('utente'), db = c.env.DB, ora = Date.now();
  const n = await db.prepare('SELECT COUNT(*) AS n FROM segnalazioni WHERE utente_id = ? AND creato > ?').bind(io.id, iso(ora - GIORNO)).first<{ n: number }>();
  if ((n?.n ?? 0) >= 10) return c.json({ errore: 'Hai già mandato molte segnalazioni oggi: scrivi a supporto@quadroclinico.it' }, 429);
  const id = nuovoId('seg'), s = d.data;
  await db.prepare('INSERT INTO segnalazioni (id, creato, utente_id, email, fonte, tipo, testo, dove, dispositivo, scadenza) VALUES (?, ?, ?, ?, \'app\', ?, ?, ?, ?, ?)')
    .bind(id, iso(ora), io.id, io.email, s.tipo, s.testo, ripulisciDove(s.dove), ripulisciErrore(s.dispositivo, 80), s.tipo === 'diritti' ? iso(ora + 30 * GIORNO).slice(0, 10) : null).run();
  await registra(db, { utenteId: io.id, azione: 'creazione', risorsa: `segnalazioni/${id}`, dettaglio: { tipo: s.tipo } });
  await scriviAgliAmministratori(c.env, `Quadro (${c.env.AMBIENTE}): ${NOMI[s.tipo]} dal service desk`,
    `È arrivata ${NOMI[s.tipo]}${s.tipo === 'diritti' ? ': si risponde entro 30 giorni' : ''}. La trovi nel pannello, «Service desk».\n`).catch(() => undefined);
  return c.json({ id }, 201);
});

/* ---- dal pannello (montate in pannello.ts, dopo richiediPannello) */
export const Segnalazione = z.object({
  id: z.string(), creato: z.string(), email: z.string(), fonte: z.string(), tipo: z.enum(['problema', 'idea', 'domanda', 'diritti']), testo: z.string(),
  dove: z.string(), dispositivo: z.string(), stato: z.enum(['nuova', 'in_corso', 'in_attesa', 'chiusa']), scadenza: z.string().nullable(),
  risposta: z.string(), risposto: z.string().nullable(), chiusa: z.string().nullable(),
});
export const CambiaSegnalazione = z.object({
  stato: z.enum(['nuova', 'in_corso', 'in_attesa', 'chiusa']).optional(),
  risposta: z.string().trim().max(4000).optional(),
  invia: z.boolean().default(false),
});
export const AnnotaEmail = z.object({ email: z.string().trim().toLowerCase().email().max(200), tipo: z.enum(['problema', 'idea', 'domanda', 'diritti']), testo: z.string().trim().min(3).max(2000) });

export function rotteDesk(p: Hono<Contesto>) {
  p.get('/pannello/segnalazioni', async (c) => {
    const aperte = c.req.query('stato') !== 'chiuse';
    const r = await c.env.DB.prepare(`SELECT id, creato, email, fonte, tipo, testo, dove, dispositivo, stato, scadenza, risposta, risposto, chiusa FROM segnalazioni
      WHERE ${aperte ? "stato <> 'chiusa'" : "stato = 'chiusa'"} ORDER BY (tipo = 'diritti') DESC, creato DESC LIMIT 200`).all();
    await registra(c.env.DB, { utenteId: c.get('utente').id, azione: 'lettura', risorsa: 'pannello/segnalazioni', dettaglio: { righe: r.results.length } });
    return c.json(z.array(Segnalazione).parse(r.results));
  });
  p.patch('/pannello/segnalazioni/:id', async (c) => {
    const d = CambiaSegnalazione.safeParse(await leggiJson(c.req.raw));
    if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
    const db = c.env.DB, id = c.req.param('id'), ora = iso(Date.now()), m = d.data;
    const s = await db.prepare('SELECT * FROM segnalazioni WHERE id = ?').bind(id).first<z.infer<typeof Segnalazione>>();
    if (!s) return c.json({ errore: 'Non trovata' }, 404);
    if (m.invia) {
      if (!m.risposta) return c.json({ errore: 'Scrivi la risposta' }, 400);
      if (!c.env.RESEND_API_KEY) return c.json({ errore: 'L’invio delle email non è configurato' }, 503);
      try {
        await inviaEmail(c.env.RESEND_API_KEY, c.env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', {
          a: s.email, oggetto: 'Quadro Clinico: risposta alla tua segnalazione',
          testo: `${m.risposta}\n\n— Quadro Clinico, supporto\nPer rispondere scrivi a supporto@quadroclinico.it.\n`,
        }, c.env.RISPONDI_A_EMAIL);
      } catch { return c.json({ errore: 'L’email non è partita: riprova' }, 502); }
    }
    const stato = m.stato ?? (m.invia ? 'in_attesa' : s.stato);
    await db.prepare('UPDATE segnalazioni SET stato = ?, risposta = ?, risposto = ?, chiusa = ? WHERE id = ?')
      .bind(stato, m.risposta ?? s.risposta, m.invia ? ora : s.risposto, stato === 'chiusa' ? (s.chiusa ?? ora) : null, id).run();
    await registra(db, { utenteId: c.get('utente').id, azione: 'modifica', risorsa: `segnalazioni/${id}`, dettaglio: { stato, inviata: m.invia } });
    return c.json(Segnalazione.parse(await db.prepare('SELECT id, creato, email, fonte, tipo, testo, dove, dispositivo, stato, scadenza, risposta, risposto, chiusa FROM segnalazioni WHERE id = ?').bind(id).first()));
  });
  /** Una email arrivata al supporto, annotata a mano per seguirla qui. */
  p.post('/pannello/segnalazioni', async (c) => {
    const d = AnnotaEmail.safeParse(await leggiJson(c.req.raw));
    if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
    const id = nuovoId('seg'), ora = Date.now(), s = d.data;
    const u = await c.env.DB.prepare('SELECT id FROM utenti WHERE email = ?').bind(s.email).first<{ id: string }>();
    await c.env.DB.prepare('INSERT INTO segnalazioni (id, creato, utente_id, email, fonte, tipo, testo, scadenza) VALUES (?, ?, ?, ?, \'email\', ?, ?, ?)')
      .bind(id, iso(ora), u?.id ?? null, s.email, s.tipo, s.testo, s.tipo === 'diritti' ? iso(ora + 30 * GIORNO).slice(0, 10) : null).run();
    await registra(c.env.DB, { utenteId: c.get('utente').id, azione: 'creazione', risorsa: `segnalazioni/${id}`, dettaglio: { fonte: 'email' } });
    return c.json({ id }, 201);
  });
}
