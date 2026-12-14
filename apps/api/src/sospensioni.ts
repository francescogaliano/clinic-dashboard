/*
 * Schede sospese (Termini §4.5, 14/12/2026). Dopo una segnalazione seria sul consenso, l'amministratore (secret
 * AMMINISTRATORI) chiude a chiave una scheda finché non è chiarita: nessuno della famiglia la apre, scrive o scarica;
 * nulla si cancella. Le richieste di gestione e il cestino di quella persona si fermano. La persona assistita può
 * sempre chiedere la cancellazione dalla sua pagina pubblica (che non passa di qui).
 *
 * L'amministratore trova la scheda dal codice fiscale della segnalazione e vede solo quanto serve a riconoscerla:
 * mai nome, documenti o dati. Ogni passo va nel registro. Si chiude riattivando, o cancellando con il riferimento
 * di una richiesta legittima (vincolo nel database).
 */
import { Hono, type Context } from 'hono';
import type { Contesto, Env } from './env';
import { richiediUtente } from './accesso';
import { amministra } from './ammessi';
import { registra } from './registro';
import { nuovoId } from './cripto';
import { avvisa } from './decisioni';
import { eliminaPersona } from './cancellazioni';
import { leggiJson } from './comuni';

export type Motivo = 'consenso_negato' | 'conflitto' | 'rappresentante';
export const MOTIVI: Record<Motivo, string> = {
  consenso_negato: 'la persona dice di non aver dato il permesso',
  conflitto: 'un conflitto fra familiari',
  rappresentante: 'un dubbio sul rappresentante legale',
};
export type Sospesa = { dal: string; motivo: Motivo };

/** La sospensione aperta di una persona, se c'è. */
export async function sospesa(db: D1Database, personaId: string): Promise<Sospesa | null> {
  return db.prepare('SELECT dal, motivo FROM sospensioni WHERE persona_id = ? AND chiusa IS NULL').bind(personaId).first<Sospesa>();
}

/** La risposta per chi prova ad aprire una scheda sospesa: 423, con quando e perché (lo vede chi è nella famiglia). */
export function rispostaSospesa(c: Context<Contesto>, s: Sospesa) {
  return c.json({ errore: 'Questa scheda è sospesa finché non è chiarita una segnalazione sul permesso', sospesa: s }, 423);
}

const OGGETTO_SOSP = 'Una scheda che segui è stata sospesa';
const TESTO_SOSP = 'Una scheda che segui in Quadro Clinico è stata sospesa dopo una segnalazione.\n\n'
  + 'Non è stato cancellato niente. Apri l’app per sapere il motivo e cosa mandarci per chiarire.\n';
const OGGETTO_RIATT = 'Una scheda che segui è di nuovo disponibile';
const TESTO_RIATT = 'La segnalazione è chiarita: la scheda che era sospesa è di nuovo disponibile in Quadro Clinico, com’era prima.\n';

export const sospensioni = new Hono<Contesto>();
sospensioni.use('/amministrazione/*', richiediUtente);
const NO = { errore: 'Non trovato' } as const;
const normaCf = (x: unknown) => String(x ?? '').toUpperCase().replace(/\s+/g, '');

/** Cerca dal codice fiscale: solo quanto serve a riconoscere la scheda. */
sospensioni.post('/amministrazione/schede/cerca', async (c) => {
  if (!amministra(c)) return c.json(NO, 404);
  const cf = normaCf(((await leggiJson(c.req.raw)) as { codice_fiscale?: string } | null)?.codice_fiscale);
  if (!/^[A-Z0-9]{16}$/.test(cf)) return c.json({ errore: 'Scrivi un codice fiscale di 16 caratteri' }, 400);
  const r = (await c.env.DB.prepare(
    `SELECT p.id AS persona_id, p.creato, p.stato,
       (SELECT COUNT(*) FROM membri m WHERE m.spazio_id = p.spazio_id AND m.ruolo = 'titolare') AS responsabili,
       (SELECT k.prova FROM consensi k WHERE k.persona_id = p.id AND k.prova <> '' AND k.revocato IS NULL ORDER BY k.dato DESC LIMIT 1) AS consenso,
       (SELECT s.dal FROM sospensioni s WHERE s.persona_id = p.id AND s.chiusa IS NULL) AS sospesa_dal
     FROM persone p WHERE upper(replace(p.codice_fiscale, ' ', '')) = ?`).bind(cf).all()).results;
  await registra(c.env.DB, { utenteId: c.get('utente').id, azione: 'lettura', risorsa: 'amministrazione/schede', dettaglio: { ricerca: 'codice_fiscale', trovate: r.length } });
  return c.json(r);
});

/** Le sospensioni aperte, dalla più vecchia: una dimenticata si vede. */
sospensioni.get('/amministrazione/sospensioni', async (c) => {
  if (!amministra(c)) return c.json(NO, 404);
  const r = await c.env.DB.prepare('SELECT id, persona_id, motivo, riferimento, dal FROM sospensioni WHERE chiusa IS NULL ORDER BY dal').all();
  return c.json(r.results);
});

sospensioni.post('/amministrazione/sospensioni', async (c) => {
  if (!amministra(c)) return c.json(NO, 404);
  const d = (await leggiJson(c.req.raw)) as { persona_id?: string; motivo?: string; riferimento?: string } | null;
  if (!d?.persona_id || !d.motivo || !(d.motivo in MOTIVI)) return c.json({ errore: 'Scegli la scheda e il motivo' }, 400);
  const riferimento = String(d.riferimento ?? '').trim();
  if (riferimento.length < 3 || riferimento.length > 200) return c.json({ errore: 'Scrivi il riferimento della segnalazione' }, 400);
  const p = await c.env.DB.prepare('SELECT spazio_id FROM persone WHERE id = ?').bind(d.persona_id).first<{ spazio_id: string }>();
  if (!p) return c.json(NO, 404);
  if (await sospesa(c.env.DB, d.persona_id)) return c.json({ errore: 'La scheda è già sospesa' }, 409);
  const io = c.get('utente');
  const id = nuovoId('sosp');
  await c.env.DB.prepare('INSERT INTO sospensioni (id, persona_id, motivo, riferimento, da, dal) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, d.persona_id, d.motivo, riferimento, io.email, new Date().toISOString()).run();
  await registra(c.env.DB, { utenteId: io.id, spazioId: p.spazio_id, personaId: d.persona_id, azione: 'modifica', risorsa: 'sospensioni/' + id, dettaglio: { sospesa: d.motivo } });
  await avvisa(c.env, p.spazio_id, '', true, OGGETTO_SOSP, TESTO_SOSP);
  return c.json(await c.env.DB.prepare('SELECT id, persona_id, motivo, riferimento, dal FROM sospensioni WHERE id = ?').bind(id).first(), 201);
});

async function aperta(env: Env, id: string) {
  return env.DB.prepare('SELECT s.id, s.persona_id, p.spazio_id FROM sospensioni s JOIN persone p ON p.id = s.persona_id WHERE s.id = ? AND s.chiusa IS NULL')
    .bind(id).first<{ id: string; persona_id: string; spazio_id: string }>();
}

sospensioni.post('/amministrazione/sospensioni/:id/riattiva', async (c) => {
  if (!amministra(c)) return c.json(NO, 404);
  const s = await aperta(c.env, c.req.param('id'));
  if (!s) return c.json(NO, 404);
  const io = c.get('utente');
  await c.env.DB.prepare("UPDATE sospensioni SET chiusa = ?, esito = 'riattivata' WHERE id = ?").bind(new Date().toISOString(), s.id).run();
  await registra(c.env.DB, { utenteId: io.id, spazioId: s.spazio_id, personaId: s.persona_id, azione: 'modifica', risorsa: 'sospensioni/' + s.id, dettaglio: { esito: 'riattivata' } });
  await avvisa(c.env, s.spazio_id, '', true, OGGETTO_RIATT, TESTO_RIATT);
  return c.json({ esito: 'riattivata' });
});

/** Cancellare una scheda sospesa: solo con il riferimento di una richiesta legittima (anche il database lo esige). */
sospensioni.post('/amministrazione/sospensioni/:id/cancella', async (c) => {
  if (!amministra(c)) return c.json(NO, 404);
  const s = await aperta(c.env, c.req.param('id'));
  if (!s) return c.json(NO, 404);
  const rif = String(((await leggiJson(c.req.raw)) as { riferimento?: string } | null)?.riferimento ?? '').trim();
  if (rif.length < 3 || rif.length > 200) return c.json({ errore: 'Scrivi il riferimento della richiesta di cancellazione' }, 400);
  await c.env.DB.prepare("UPDATE sospensioni SET chiusa = ?, esito = 'cancellata', riferimento_chiusura = ? WHERE id = ?").bind(new Date().toISOString(), rif, s.id).run();
  await eliminaPersona(c.env, s.persona_id, c.get('utente').id, s.spazio_id, 'sospensione');
  return c.json({ esito: 'cancellata' });
});
