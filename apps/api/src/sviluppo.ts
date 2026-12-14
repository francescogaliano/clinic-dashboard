/*
 * Note di sviluppo (0033): un pulsante «✎ nota» fuori da produzione, per scrivere dal punto esatto
 * dell'app cosa non va o cosa cambiare. Testo libero, senza tipo; il contesto lo manda l'app.
 * In produzione le rotte rispondono 404. Niente dati clinici: solo dove ci si trova.
 */
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { nuovoId } from './cripto';
import { leggiJson, primoErrore } from './comuni';

export const sviluppo = new Hono<Contesto>();
sviluppo.use('/sviluppo/*', richiediUtente);
sviluppo.use('/sviluppo/*', async (c, next) => {
  if (c.env.AMBIENTE === 'prod') return c.json({ errore: 'Non disponibile' }, 404);
  await next();
});

const MAX_IMMAGINE = 1_500_000; // byte del jpeg
const NuovaNota = z.object({
  dove: z.string().trim().min(1).max(200),
  testo: z.string().trim().min(1, 'Scrivi la nota').max(4000),
  contesto: z.record(z.string().max(60), z.union([z.string().max(400), z.number(), z.boolean()])).default({}),
  immagine: z.string().startsWith('data:image/jpeg;base64,').max(Math.ceil(MAX_IMMAGINE * 4 / 3) + 40).nullable().default(null),
});
type Riga = { id: string; dove: string; testo: string; contesto: string; immagine: string; stato: string; commit_fatta: string; creata: string; aggiornata: string };
const fuori = (r: Riga) => ({ ...r, contesto: JSON.parse(r.contesto) as Record<string, unknown>, immagine: r.immagine !== '' });

sviluppo.get('/sviluppo/note', async (c) => {
  const dove = c.req.query('dove');
  const q = dove
    ? c.env.DB.prepare("SELECT * FROM note_sviluppo WHERE dove = ? ORDER BY CASE stato WHEN 'fatta' THEN 1 ELSE 0 END, creata DESC LIMIT 200").bind(dove)
    : c.env.DB.prepare("SELECT * FROM note_sviluppo ORDER BY CASE stato WHEN 'fatta' THEN 1 ELSE 0 END, creata DESC LIMIT 200");
  const { results } = await q.all<Riga>();
  return c.json(results.map(fuori));
});

sviluppo.post('/sviluppo/note', bodyLimit({ maxSize: 2_200_000, onError: (c) => c.json({ errore: 'Immagine troppo grande' }, 413) }), async (c) => {
  const d = NuovaNota.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const id = nuovoId('ns');
  let chiave = '';
  if (d.data.immagine) {
    const byte = Uint8Array.from(atob(d.data.immagine.slice(d.data.immagine.indexOf(',') + 1)), (x) => x.charCodeAt(0));
    if (byte.length > MAX_IMMAGINE || byte[0] !== 0xff || byte[1] !== 0xd8) return c.json({ errore: 'Immagine non valida' }, 400);
    chiave = `sviluppo/${id}.jpg`;
    await c.env.FILES.put(chiave, byte, { httpMetadata: { contentType: 'image/jpeg' } });
  }
  const ora = new Date().toISOString();
  await c.env.DB.prepare('INSERT INTO note_sviluppo (id, utente_id, dove, testo, contesto, immagine, creata, aggiornata) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, c.get('utente').id, d.data.dove, d.data.testo, JSON.stringify(d.data.contesto), chiave, ora, ora).run();
  const r = await c.env.DB.prepare('SELECT * FROM note_sviluppo WHERE id = ?').bind(id).first<Riga>();
  return c.json(fuori(r!), 201);
});

sviluppo.get('/sviluppo/note/:id/immagine', async (c) => {
  const r = await c.env.DB.prepare('SELECT immagine FROM note_sviluppo WHERE id = ?').bind(c.req.param('id')).first<{ immagine: string }>();
  if (!r?.immagine) return c.json({ errore: 'Nessuna immagine' }, 404);
  const o = await c.env.FILES.get(r.immagine);
  if (!o) return c.json({ errore: 'Nessuna immagine' }, 404);
  return new Response(o.body, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' } });
});
