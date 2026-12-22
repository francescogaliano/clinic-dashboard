/*
 * Scaricare i propri dati (doc 19, blocco 3; portabilità, art. 20 GDPR).
 *
 *  - GET /api/persone/:id/esporta: tutto ciò che Quadro tiene di una persona, in JSON leggibile (una chiave per
 *    tabella), con l'elenco dei file da scaricare uno per uno. Solo il responsabile.
 *  - GET /api/auth/esporta: i dati del proprio account.
 * Lo ZIP con i documenti originali lo costruisce il browser (doc 19). Ogni esportazione va nel registro come
 * `esportazione`, e gli altri responsabili ricevono un avviso, senza nomi.
 * Non si esporta: impronte di codici e token (colonne *_hash, *_hmac), richieste d'aiuto di altre persone,
 * codici del consenso in corso.
 */
import { Hono } from 'hono';
import { sospesa, rispostaSospesa } from './sospensioni';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { NON_TROVATO } from './comuni';
import { puo, ruoloSullaPersona } from './permessi';
import { registra } from './registro';
import { avvisa } from './decisioni';

/** Escluse di proposito: codici del consenso in corso, richieste d'aiuto di altre persone, contatori interni. */
/* sospensioni: atto dell'amministratore, e una scheda sospesa non si scarica comunque */
export const ESCLUSE = ['consenso_codici', 'richieste_accesso', 'avvisi_cestino', 'sospensioni', 'file_da_togliere'];
/**
 * Tabelle della persona, lette per `persona_id`. Tutte quelle con la colonna, salvo le ESCLUSE: test/esporta.test.ts
 * controlla contro lo schema che non ne manchi nessuna (una migrazione nuova con persona_id va aggiunta qui).
 */
export const TABELLE_PERSONA = ['consensi', 'registro_accessi', 'chiamate_ai', 'contatti_emergenza', 'aree', 'discipline_extra', 'medici', 'analiti',
  'alias_analiti', 'pannelli', 'eventi', 'eventi_aree', 'misure', 'scadenze', 'scadenze_aree', 'farmaci', 'farmaci_aree', 'monitoraggi', 'analiti_aree',
  'problemi', 'presidi', 'allegati', 'passaggi', 'fusioni', 'provenienze', 'preparativi', 'parentele', 'nomi_percorso', 'richieste_valori', 'collegamenti',
  'percorsi_conclusi', 'unioni_percorso', 'esiti_evento', 'problemi_eventi', 'problemi_scartati', 'percorsi_continui', 'percorsi_riaperti',
  'problemi_volte', 'richieste_gestione', 'cestino', 'eventi_medici', 'domande', 'salvataggi', 'cartellina', 'segue', 'segue_proposte', 'assistenze', 'assistenza_modifiche', 'sintomo_medicine', 'decorso', 'ripristini', 'rappresentanti', 'decisioni_rappresentante', 'terapie', 'terapia_sedute', 'terapia_prima', 'terapia_medicine', 'terapia_scelte'];
/** Tabelle senza persona_id che appartengono a una riga della persona: [colonna, tabella madre]. */
export const FIGLIE: Record<string, [string, string]> = {
  farmaci_fasi: ['farmaco_id', 'farmaci'], dosi_prese: ['farmaco_id', 'farmaci'],
  eventi_collegati: ['a', 'eventi'], pannelli_righe: ['pannello_id', 'pannelli'], decorso_prese: ['decorso_id', 'decorso'],
};
export const FORMATO = 'quadro-esportazione-1';

const pulisci = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).filter(([k]) => !/_(hash|hmac)$/.test(k)));

export const esporta = new Hono<Contesto>();
esporta.use('/persone/:id/esporta', richiediUtente);
esporta.use('/auth/esporta', richiediUtente);

esporta.get('/persone/:id/esporta', async (c) => {
  const db = c.env.DB;
  const io = c.get('utente');
  const id = c.req.param('id');
  const acc = await ruoloSullaPersona(db, id, io.id);
  if (!acc || !puo(acc.ruolo, 'leggere')) return c.json(NON_TROVATO, 404);
  { const s = await sospesa(c.env.DB, id); if (s) return rispostaSospesa(c, s); }
  if (!puo(acc.ruolo, 'gestire')) return c.json({ errore: 'Scarica i dati solo il responsabile della scheda' }, 403);
  const ieri = new Date(Date.now() - 86_400_000).toISOString();
  const gia = (await db.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE utente_id = ? AND persona_id = ? AND azione = 'esportazione' AND quando > ?").bind(io.id, id, ieri).first<{ n: number }>())?.n ?? 0;
  if (gia >= 10) return c.json({ errore: 'Hai già scaricato questa scheda molte volte oggi: riprova domani' }, 429);
  const conPersona = TABELLE_PERSONA;
  const ist = [
    db.prepare('SELECT * FROM persone WHERE id = ?').bind(id),
    ...conPersona.map((t) => db.prepare(`SELECT * FROM "${t}" WHERE persona_id = ?`).bind(id)),
    ...Object.entries(FIGLIE).map(([t, [col, madre]]) => db.prepare(`SELECT * FROM "${t}" WHERE ${col} IN (SELECT id FROM ${madre} WHERE persona_id = ?)`).bind(id)),
  ];
  const ris = await db.batch(ist);
  const nomi = ['persone', ...conPersona, ...Object.keys(FIGLIE)];
  const dati = Object.fromEntries(nomi.map((t, i) => [t, (ris[i]!.results as Record<string, unknown>[]).map(pulisci)]).filter(([, r]) => (r as unknown[]).length));
  const file = ((dati.allegati ?? []) as Record<string, unknown>[]).filter((a) => a.chiave).map((a) => ({
    id: a.id, nome_file: a.nome_file, etichetta: a.etichetta, mime: a.mime, byte: a.byte, sha256: a.sha256, scarica: `/api/allegati/${String(a.id)}`,
  }));
  await registra(db, { utenteId: io.id, spazioId: acc.spazioId, personaId: id, azione: 'esportazione', risorsa: `persone/${id}`, dettaglio: { tabelle: Object.keys(dati).length, file: file.length } });
  /* un avviso al giorno basta: ogni scaricamento resta comunque in «Chi ha visto cosa» */
  if (!gia) await avvisa(c.env, acc.spazioId, io.id, true, 'Sono stati scaricati i dati di una scheda che segui',
    'Un responsabile ha scaricato tutti i dati di una scheda che segui su Quadro Clinico. Resta scritto in «Chi ha visto cosa».\n');
  return c.json({ formato: FORMATO, creato: new Date().toISOString(), persona_id: id, tabelle: dati, file });
});

esporta.get('/auth/esporta', async (c) => {
  const db = c.env.DB;
  const io = c.get('utente');
  const r = await db.batch([
    db.prepare('SELECT id, email, nome, creato, ultimo_accesso, stato FROM utenti WHERE id = ?').bind(io.id),
    db.prepare('SELECT * FROM consensi WHERE utente_id = ? AND persona_id IS NULL').bind(io.id),
    db.prepare('SELECT f.id, f.nome, m.aggiunto FROM famiglie_membri m JOIN famiglie f ON f.id = m.famiglia_id WHERE m.utente_id = ?').bind(io.id),
    db.prepare('SELECT id, creata, scade, ultimo_uso, dispositivo, revocata FROM sessioni WHERE utente_id = ?').bind(io.id),
    db.prepare('SELECT id, nome, creata, ultimo_uso FROM passkey WHERE utente_id = ?').bind(io.id),
    db.prepare('SELECT persona_id, relazione, inversa FROM parentele WHERE utente_id = ?').bind(io.id),
    db.prepare('SELECT id, famiglia_id, email, creato, scade, accettato, revocato FROM inviti WHERE creato_da = ?').bind(io.id),
    db.prepare('SELECT quando, spazio_id, persona_id, azione, risorsa, esito FROM registro_accessi WHERE utente_id = ? ORDER BY quando').bind(io.id),
    db.prepare("SELECT p.id, p.nome, p.cognome FROM persone p JOIN membri m ON m.spazio_id = p.spazio_id AND m.utente_id = ? AND m.ruolo = 'titolare'").bind(io.id),
    db.prepare('SELECT m.spazio_id, p.id AS persona_id, m.ruolo, m.solo_emergenze, m.aggiunto, m.titolare_dal FROM membri m LEFT JOIN persone p ON p.spazio_id = m.spazio_id WHERE m.utente_id = ?').bind(io.id),
  ]);
  const [utente, consensi, famiglie, sessioni, passkey, parentele, inviti, registro, schede, accessi] = r.map((x) => x.results);
  await registra(db, { utenteId: io.id, azione: 'esportazione', risorsa: 'utenti/' + io.id });
  return c.json({ formato: FORMATO, creato: new Date().toISOString(), account: utente![0], consensi, famiglie, accessi, sessioni, passkey, parentele, inviti, registro,
    schede_di_cui_sei_responsabile: schede });
});
