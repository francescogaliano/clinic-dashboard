/*
 * «Chi ha visto cosa» (doc 19, blocco 4): il registro di una persona, per il responsabile. Solo azioni e riferimenti
 * (il registro non contiene dati clinici); il titolo di una visita, una medicina, un impegno o un documento si legge
 * adesso dalla sua riga, se c'è ancora. Anche guardare il registro resta nel registro.
 */
import { Hono } from 'hono';
import { sospesa, rispostaSospesa } from './sospensioni';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { NON_TROVATO } from './comuni';
import { puo, ruoloSullaPersona } from './permessi';
import { registra } from './registro';

export const chivisto = new Hono<Contesto>();
chivisto.use('/persone/:id/registro', richiediUtente);
chivisto.use('/ultime-letture', richiediUtente);

const TITOLI: Record<string, string> = {
  eventi: "SELECT COALESCE(NULLIF(tit, ''), tipo) || ' · ' || data FROM eventi WHERE id = ?",
  farmaci: 'SELECT nome FROM farmaci WHERE id = ?',
  agenda: 'SELECT tit FROM scadenze WHERE id = ?',
  allegati: "SELECT COALESCE(NULLIF(etichetta, ''), nome_file) FROM allegati WHERE id = ?",
  condizioni: 'SELECT nome FROM problemi WHERE id = ?',
};

/**
 * Per la pagina «Privacy»: chi, oltre a me, ha guardato per ultimo ogni scheda di cui sono delegato. Una riga per scheda, senza
 * dire cosa ha guardato: il dettaglio sta nel registro della scheda, che resta scritto quando si apre.
 */
chivisto.get('/ultime-letture', async (c) => {
  const io = c.get('utente');
  const r = (await c.env.DB.prepare(`SELECT p.id AS persona_id, r.quando, u.nome, u.email, u.stato FROM persone p
    JOIN membri m ON m.spazio_id = p.spazio_id AND m.utente_id = ?1 AND m.ruolo = 'titolare'
    JOIN registro_accessi r ON r.id = (SELECT x.id FROM registro_accessi x WHERE x.persona_id = p.id AND x.azione = 'lettura' AND x.esito = 'ok'
      AND x.utente_id IS NOT NULL AND x.utente_id <> ?1 ORDER BY x.quando DESC LIMIT 1)
    JOIN utenti u ON u.id = r.utente_id
    WHERE NOT EXISTS (SELECT 1 FROM sospensioni so WHERE so.persona_id = p.id AND so.chiusa IS NULL)`).bind(io.id)
    .all<{ persona_id: string; quando: string; nome: string; email: string; stato: string }>()).results;
  return c.json(r.map((x) => ({ persona_id: x.persona_id, quando: x.quando, chi: x.stato === 'cancellato' ? 'un account cancellato' : x.nome || x.email.split('@')[0] })));
});

chivisto.get('/persone/:id/registro', async (c) => {
  const db = c.env.DB;
  const io = c.get('utente');
  const id = c.req.param('id');
  const acc = await ruoloSullaPersona(db, id, io.id);
  if (!acc || !puo(acc.ruolo, 'leggere')) return c.json(NON_TROVATO, 404);
  { const s = await sospesa(c.env.DB, id); if (s) return rispostaSospesa(c, s); }
  if (!puo(acc.ruolo, 'gestire')) return c.json({ errore: 'Il registro lo vede il responsabile della scheda' }, 403);
  const prima = c.req.query('prima') ?? '9999';
  const r = (await db.prepare(`SELECT r.quando, r.utente_id, r.azione, r.risorsa, r.esito, u.nome, u.email, u.stato
    FROM registro_accessi r LEFT JOIN utenti u ON u.id = r.utente_id
    WHERE r.persona_id = ? AND r.quando < ? ORDER BY r.quando DESC LIMIT 300`).bind(id, prima)
    .all<{ quando: string; utente_id: string | null; azione: string; risorsa: string; esito: string; nome: string | null; email: string | null; stato: string | null }>()).results;
  /* i titoli di adesso, una domanda per riferimento */
  const titoli = new Map<string, string>();
  const rif = [...new Set(r.map((x) => x.risorsa).filter((x) => TITOLI[x.split('/')[0]!] && x.split('/').length === 2))].slice(0, 80);
  if (rif.length) {
    const ris = await db.batch(rif.map((x) => db.prepare(TITOLI[x.split('/')[0]!]!).bind(x.split('/')[1]!)));
    rif.forEach((x, i) => { const v = Object.values((ris[i]!.results[0] ?? {}) as Record<string, string>)[0]; if (v) titoli.set(x, v); });
  }
  await registra(db, { utenteId: io.id, spazioId: acc.spazioId, personaId: id, azione: 'lettura', risorsa: `persone/${id}/registro` });
  return c.json(r.map((x) => ({
    quando: x.quando, azione: x.azione, esito: x.esito, tipo: x.risorsa.split('/')[0] === 'persone' ? (x.risorsa.split('/')[2] ?? 'scheda') : x.risorsa.split('/')[0],
    titolo: titoli.get(x.risorsa) ?? '',
    chi: !x.utente_id ? 'Quadro (lavoro automatico)' : x.utente_id === io.id ? 'tu' : x.stato === 'cancellato' ? 'un account cancellato' : (x.nome || x.email?.split('@')[0] || 'qualcuno'),
  })));
});
