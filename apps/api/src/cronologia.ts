/*
 * Cronologia (12/12/2026, «un log di ogni azione»): cosa è cambiato per una persona, chi l'ha fatto
 * e quando. Legge il registro degli accessi, che per regola non contiene dati clinici (solo azione,
 * risorsa come chiave e dettagli tecnici): i nomi delle cose li mette l'app con i dati che ha già.
 * Le letture non compaiono (sono tante e non cambiano niente); la consultazione stessa si registra.
 */
import { Hono } from 'hono';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { accessoPersona } from './comuni';
import { registra } from './registro';

export const cronologia = new Hono<Contesto>();
cronologia.use('/persone/:id/cronologia', richiediUtente);

cronologia.get('/persone/:id/cronologia', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const limite = Math.min(200, Math.max(1, Number(c.req.query('limite') ?? 100) || 100));
  const { results } = await c.env.DB.prepare(
    `SELECT quando, utente_id, azione, risorsa, dettaglio FROM registro_accessi
      WHERE persona_id = ? AND esito = 'ok' AND azione IN ('creazione','modifica','eliminazione')
      ORDER BY quando DESC LIMIT ?`).bind(acc.personaId, limite)
    .all<{ quando: string; utente_id: string | null; azione: string; risorsa: string; dettaglio: string }>();
  const voci = results.map((r) => {
    let dettaglio: Record<string, unknown> = {};
    try { const x = JSON.parse(r.dettaglio || '{}'); if (x && typeof x === 'object' && !Array.isArray(x)) dettaglio = x; } catch { /* dettaglio non JSON: si ignora */ }
    return { quando: r.quando, utente_id: r.utente_id, azione: r.azione, risorsa: r.risorsa, dettaglio };
  });
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/cronologia`, dettaglio: { righe: voci.length } });
  return c.json(voci);
});
