/*
 * Cancellazione vera (doc 19, blocco 2).
 *
 * Eliminare una persona: si tolgono TUTTE le sue righe (le tabelle collegate a `persone` cancellano a cascata; le
 * altre con `persona_id` si svuotano qui) e TUTTI i file in R2 sotto `persone/<id>/`, letti dall'elenco del bucket e
 * non solo dalle righe degli allegati. Restano soltanto:
 *  - i consensi, come prova (nessun dato sanitario; la revoca viene segnata);
 *  - il registro degli accessi, con il solo identificativo opaco della persona (nessun contenuto).
 *
 * Cancellare l'account: negli spazi in cui sei l'unico responsabile si eliminano le persone e lo spazio; negli altri
 * esci soltanto. Poi sessioni, passkey, inviti creati, richieste, parentele, codici e l'utente stesso. Al posto
 * dell'utente resta un identificativo pseudonimo (nessuna email, nessun nome), perché consensi e registro sono prove.
 */
import { Hono } from 'hono';
import { deleteCookie } from 'hono/cookie';
import { z } from 'zod';
import type { Contesto, Env } from './env';
import { COOKIE, CODICE_MINUTI, MAX_CODICI_EMAIL_ORA, MAX_TENTATIVI, richiediUtente } from './accesso';
import { codiceSeiCifre, impronta, nuovoId } from './cripto';
import { leggiJson, primoErrore } from './comuni';
import { inviaEmail } from './email';
import { registra, voceRegistro } from './registro';

/** Tabelle con `persona_id` senza cascata da `persone`: si svuotano a mano. Consensi e registro restano di proposito. */
const SENZA_CASCATA = ['chiamate_ai', 'discipline_extra', 'eventi_aree', 'scadenze_aree', 'farmaci_aree', 'analiti_aree'] as const;

export async function eliminaPersona(env: Env, personaId: string, utenteId: string, spazioId: string): Promise<{ file: number }> {
  const db = env.DB;
  const ora = new Date().toISOString();
  await db.batch([
    ...SENZA_CASCATA.map((t) => db.prepare(`DELETE FROM ${t} WHERE persona_id = ?`).bind(personaId)),
    /* i consensi restano come prova, revocati: il consenso finisce con la scheda */
    db.prepare('UPDATE consensi SET revocato = ? WHERE persona_id = ? AND revocato IS NULL').bind(ora, personaId),
    db.prepare('DELETE FROM persone WHERE id = ?').bind(personaId),
    voceRegistro(db, { utenteId, spazioId, personaId, azione: 'eliminazione', risorsa: 'persone/' + personaId }),
  ]);
  /* tutti i file sotto la persona, anche quelli senza riga (caricamenti interrotti, prove del consenso) */
  let file = 0;
  let cursore: string | undefined;
  do {
    const l = await env.FILES.list({ prefix: `persone/${personaId}/`, limit: 1000, ...(cursore ? { cursor: cursore } : {}) });
    const chiavi = l.objects.map((o) => o.key);
    if (chiavi.length) { await env.FILES.delete(chiavi); file += chiavi.length; }
    cursore = l.truncated ? l.cursor : undefined;
  } while (cursore);
  return { file };
}

export const cancellazioni = new Hono<Contesto>();
cancellazioni.use('/auth/cancella/*', richiediUtente);
cancellazioni.use('/auth/cancella', richiediUtente);

/** Cosa succederebbe: gli spazi in cui sei l'unico responsabile (si eliminano, con le persone) e quelli da cui esci. */
async function piano(db: D1Database, utenteId: string) {
  const r = (await db.prepare(`SELECT m.spazio_id, m.ruolo, s.nome,
      (SELECT COUNT(*) FROM membri x WHERE x.spazio_id = m.spazio_id AND x.ruolo = 'titolare' AND x.utente_id <> m.utente_id) AS altri_titolari,
      (SELECT COUNT(*) FROM persone p WHERE p.spazio_id = m.spazio_id) AS persone
    FROM membri m JOIN spazi s ON s.id = m.spazio_id WHERE m.utente_id = ?`).bind(utenteId)
    .all<{ spazio_id: string; ruolo: string; nome: string; altri_titolari: number; persone: number }>()).results;
  return {
    elimina: r.filter((x) => x.ruolo === 'titolare' && x.altri_titolari === 0).map((x) => ({ id: x.spazio_id, nome: x.nome, persone: x.persone })),
    esci: r.filter((x) => !(x.ruolo === 'titolare' && x.altri_titolari === 0)).map((x) => ({ id: x.spazio_id, nome: x.nome })),
  };
}

cancellazioni.get('/auth/cancella', async (c) => c.json(await piano(c.env.DB, c.get('utente').id)));

/** Il codice di conferma, alla propria email. */
cancellazioni.post('/auth/cancella/codice', async (c) => {
  const env = c.env;
  const io = c.get('utente');
  if (!env.RESEND_API_KEY || !env.AUTH_SEGRETO) return c.json({ errore: 'L’invio dei codici non è ancora configurato' }, 503);
  const adesso = Date.now();
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM codici_accesso WHERE email = ? AND scopo = 'conferma' AND creato > ?").bind(io.email, new Date(adesso - 3_600_000).toISOString()).first<{ n: number }>();
  if ((n?.n ?? 0) >= MAX_CODICI_EMAIL_ORA) return c.json({ errore: 'Troppe richieste: riprova fra un po’' }, 429);
  const codice = codiceSeiCifre();
  const id = nuovoId('cod');
  await env.DB.batch([
    env.DB.prepare("UPDATE codici_accesso SET usato = 1 WHERE email = ? AND scopo = 'conferma' AND usato = 0").bind(io.email),
    env.DB.prepare("INSERT INTO codici_accesso (id, email, codice_hash, scopo, creato, scade) VALUES (?, ?, ?, 'conferma', ?, ?)")
      .bind(id, io.email, await impronta(env.AUTH_SEGRETO, `cancella:${io.email}:${codice}`), new Date(adesso).toISOString(), new Date(adesso + CODICE_MINUTI * 60_000).toISOString()),
  ]);
  try {
    await inviaEmail(env.RESEND_API_KEY, env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', {
      a: io.email, oggetto: `Codice per cancellare il tuo account: ${codice}`,
      testo: `Hai chiesto di cancellare il tuo account di Quadro Clinico. Il codice per confermare è ${codice}.\n\n` +
        `Vale ${CODICE_MINUTI} minuti. La cancellazione non si può annullare.\nSe non l'hai chiesto tu, ignora questa email e cambia il modo in cui entri.\n`,
    }, env.RISPONDI_A_EMAIL);
  } catch { return c.json({ errore: 'Non sono riuscito a inviare l’email: riprova' }, 502); }
  await registra(env.DB, { utenteId: io.id, azione: 'accesso', risorsa: 'codici/' + id, dettaglio: { fase: 'codice_cancellazione' } });
  return c.json({ ok: true });
});

cancellazioni.post('/auth/cancella', async (c) => {
  const env = c.env;
  const db = env.DB;
  const io = c.get('utente');
  const d = z.object({ codice: z.string().regex(/^\d{6}$/, 'Il codice ha 6 cifre') }).safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  if (!env.AUTH_SEGRETO) return c.json({ errore: 'Non configurato' }, 503);
  const r = await db.prepare("SELECT id, codice_hash, tentativi FROM codici_accesso WHERE email = ? AND scopo = 'conferma' AND usato = 0 AND scade > ? ORDER BY creato DESC LIMIT 1")
    .bind(io.email, new Date().toISOString()).first<{ id: string; codice_hash: string; tentativi: number }>();
  if (!r) return c.json({ errore: 'Codice scaduto: chiedine un altro' }, 400);
  if ((await impronta(env.AUTH_SEGRETO, `cancella:${io.email}:${d.data.codice}`)) !== r.codice_hash) {
    const t = r.tentativi + 1;
    await db.prepare('UPDATE codici_accesso SET tentativi = ?, usato = ? WHERE id = ?').bind(t, t >= MAX_TENTATIVI ? 1 : 0, r.id).run();
    return c.json({ errore: 'Codice sbagliato' }, 400);
  }
  await db.prepare('UPDATE codici_accesso SET usato = 1 WHERE id = ?').bind(r.id).run();
  const p = await piano(db, io.id);
  let persone = 0, file = 0;
  for (const s of p.elimina) {
    const ps = (await db.prepare('SELECT id FROM persone WHERE spazio_id = ?').bind(s.id).all<{ id: string }>()).results;
    for (const x of ps) { file += (await eliminaPersona(env, x.id, io.id, s.id)).file; persone++; }
    await db.batch([
      /* le prove restano, ma non puntano più a uno spazio che non c'è */
      db.prepare('UPDATE consensi SET spazio_id = NULL WHERE spazio_id = ?').bind(s.id),
      db.prepare('DELETE FROM chiamate_ai WHERE spazio_id = ?').bind(s.id),
      db.prepare('DELETE FROM spazi WHERE id = ?').bind(s.id),
      voceRegistro(db, { utenteId: io.id, spazioId: s.id, azione: 'eliminazione', risorsa: 'spazi/' + s.id }),
    ]);
  }
  /* l'utente diventa un identificativo pseudonimo: niente email, niente nome. Le righe che servono come prova restano. */
  const pseudonimo = `eliminato-${io.id.replace(/[^a-zA-Z0-9]/g, '').slice(-12).toLowerCase()}@cancellato.invalid`;
  await db.batch([
    db.prepare('DELETE FROM membri WHERE utente_id = ?').bind(io.id),
    db.prepare('DELETE FROM sessioni WHERE utente_id = ?').bind(io.id),
    db.prepare('DELETE FROM passkey WHERE utente_id = ?').bind(io.id),
    db.prepare('DELETE FROM sfide_passkey WHERE utente_id = ?').bind(io.id),
    db.prepare('DELETE FROM richieste_accesso WHERE utente_id = ?').bind(io.id),
    db.prepare('DELETE FROM parentele WHERE utente_id = ?').bind(io.id),
    db.prepare('DELETE FROM inviti WHERE creato_da = ?').bind(io.id),
    db.prepare('DELETE FROM inviti WHERE lower(email) = ?').bind(io.email.toLowerCase()),
    db.prepare('DELETE FROM codici_accesso WHERE email = ?').bind(io.email),
    db.prepare('DELETE FROM note_sviluppo WHERE utente_id = ?').bind(io.id),
    db.prepare("UPDATE utenti SET email = ?, nome = '', stato = 'cancellato', ultimo_accesso = NULL WHERE id = ?").bind(pseudonimo, io.id),
    voceRegistro(db, { utenteId: io.id, azione: 'eliminazione', risorsa: 'utenti/' + io.id, dettaglio: { spazi_eliminati: p.elimina.length, spazi_lasciati: p.esci.length, persone, file } }),
  ]);
  deleteCookie(c, COOKIE, { path: '/', secure: true, prefix: 'host' });
  return c.json({ cancellato: true, spazi_eliminati: p.elimina.length, spazi_lasciati: p.esci.length, persone, file });
});
