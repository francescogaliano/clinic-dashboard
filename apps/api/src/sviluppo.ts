/*
 * Note di sviluppo (0033): un pulsante «✎ nota» fuori da produzione, per scrivere dal punto esatto
 * dell'app cosa non va o cosa cambiare. Testo libero, senza tipo; il contesto lo manda l'app.
 * In produzione le rotte rispondono 404. Niente dati clinici: solo dove ci si trova.
 *
 * Attrezzi per provare (20/12/2026), sempre solo fuori da produzione:
 *  - POST /sviluppo/profili: una famiglia nuova con una scheda inventata per ogni fenotipo scelto, già attiva (consenso «dimostrativo»);
 *  - POST /sviluppo/ricomincia: cancella SUBITO l'account con cui si è entrati, per rifare registrazione e accoglienza.
 */
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { nuovoId } from './cripto';
import { leggiJson, oggiRoma, primoErrore } from './comuni';
import { AREE_BASE, FENOTIPI, type Fenotipo } from '@quadro/shared';
import { attrezzi } from './famiglia-inventata';
import { profiloInventato } from './profili-inventati';
import { inserisci } from './prova';
import { registraConsenso } from './consenso';
import { voceRegistro } from './registro';
import { eseguiCancellaAccount } from './cancellazioni';
import { amministra } from './ammessi';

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
  /* chi amministra le vede tutte; gli altri che provano, solo le loro */
  const q = c.env.DB.prepare("SELECT * FROM note_sviluppo WHERE (?1 IS NULL OR dove = ?1) AND (?2 = 1 OR utente_id = ?3) ORDER BY CASE stato WHEN 'fatta' THEN 1 ELSE 0 END, creata DESC LIMIT 200")
    .bind(dove ?? null, amministra(c) ? 1 : 0, c.get('utente').id);
  const { results } = await q.all<Riga>();
  return c.json(results.map(fuori));
});

sviluppo.post('/sviluppo/note', bodyLimit({ maxSize: 2_200_000, onError: (c) => c.json({ errore: 'Immagine troppo grande' }, 413) }), async (c) => {
  const d = NuovaNota.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const oggi = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM note_sviluppo WHERE utente_id = ? AND creata > ?').bind(c.get('utente').id, new Date(Date.now() - 86_400_000).toISOString()).first<{ n: number }>();
  if ((oggi?.n ?? 0) >= 100) return c.json({ errore: 'Troppe note oggi' }, 429);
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
  const r = await c.env.DB.prepare('SELECT immagine FROM note_sviluppo WHERE id = ? AND (? = 1 OR utente_id = ?)').bind(c.req.param('id'), amministra(c) ? 1 : 0, c.get('utente').id).first<{ immagine: string }>();
  if (!r?.immagine) return c.json({ errore: 'Nessuna immagine' }, 404);
  const o = await c.env.FILES.get(r.immagine);
  if (!o) return c.json({ errore: 'Nessuna immagine' }, 404);
  return new Response(o.body, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' } });
});

/* ------------------------------------------------------------------ profili inventati per fenotipo */
const NuoviProfili = z.object({
  fenotipi: z.array(z.enum(FENOTIPI)).min(1).max(FENOTIPI.length).refine((x) => new Set(x).size === x.length, 'Voci ripetute'),
  /** true = «Chi segui?» si chiede ancora (per provare la domanda); false = le voci sono già scelte */
  chiedi_segue: z.boolean().default(false),
});

sviluppo.post('/sviluppo/profili', async (c) => {
  const d = NuoviProfili.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const io = c.get('utente'), db = c.env.DB;
  const ora = new Date().toISOString(), oggi = oggiRoma();
  const famigliaId = nuovoId('fam');
  const nomi: Record<Fenotipo, string> = { anziano: 'anziana', oncologico: 'oncologica', bambino: 'bambino', disabilita: 'disabilità', cronico: 'cronico', cicli: 'cicli' };
  const nomeFam = `Prova: ${d.data.fenotipi.map((f) => nomi[f]).join(', ')}`.slice(0, 80);
  const s = attrezzi(oggi, nuovoId);
  /* «oncologico» e «cicli» sono la stessa persona: una scheda sola con tutte e due le voci */
  const schede = new Map<string, { p: ReturnType<typeof profiloInventato>; voci: Fenotipo[] }>();
  for (const f of d.data.fenotipi) {
    const k = f === 'cicli' ? 'oncologico' : f;
    const x = schede.get(k);
    if (x) x.voci.push(f); else schede.set(k, { p: profiloInventato(f, s), voci: [f] });
  }
  const lista: D1PreparedStatement[] = [
    db.prepare('INSERT INTO famiglie (id, nome, creato, creato_da) VALUES (?, ?, ?, ?)').bind(famigliaId, nomeFam, ora, io.id),
    db.prepare('INSERT INTO famiglie_membri (famiglia_id, utente_id, aggiunto) VALUES (?, ?, ?)').bind(famigliaId, io.id, ora),
  ];
  /* come per le persone vere (0049): ogni scheda ha la sua lista di chi la vede */
  const spazi = new Map([...schede.keys()].map((k) => [k, nuovoId('sp')]));
  let i = 0;
  for (const [k, { p, voci }] of schede) {
    const personaId = p.persona.id as string, spazioId = spazi.get(k)!;
    const creato = new Date(Date.parse(ora) + i++).toISOString();
    lista.push(db.prepare('INSERT INTO spazi (id, nome, creato, creato_da, prova) VALUES (?, ?, ?, ?, 0)').bind(spazioId, 'Scheda', ora, io.id),
      db.prepare('INSERT INTO spazi_famiglie (spazio_id, famiglia_id) VALUES (?, ?)').bind(spazioId, famigliaId),
      db.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto, titolare_dal) VALUES (?, ?, 'titolare', ?, ?)").bind(spazioId, io.id, ora, ora),
      voceRegistro(db, { utenteId: io.id, spazioId, azione: 'creazione', risorsa: 'spazi/' + spazioId, dettaglio: { sviluppo: true } }),
      inserisci(db, 'persone', { ...p.persona, spazio_id: spazioId, stato: 'bozza', creato, modificato: creato, base_giuridica: 'consenso_interessato', segue_chiesto: d.data.chiedi_segue ? null : ora }),
      inserisci(db, 'parentele', { persona_id: personaId, utente_id: io.id, relazione: p.relazione }),
      ...AREE_BASE.map((a, n) => inserisci(db, 'aree', { persona_id: personaId, id: a.id, nome: a.nome, colore: a.colore, gruppo: a.gruppo, ordine: n })),
      ...p.righe.map(([tab, r]) => inserisci(db, tab, r)),
      ...(d.data.chiedi_segue ? [] : voci.map((f) => db.prepare("INSERT INTO segue (persona_id, fenotipo, origine, dal, da_utente) VALUES (?, ?, 'scelto', ?, ?)").bind(personaId, f, ora, io.id))),
      voceRegistro(db, { utenteId: io.id, spazioId, personaId, azione: 'creazione', risorsa: 'persone/' + personaId, dettaglio: { sviluppo: true } }));
  }
  await db.batch(lista);
  /* il permesso della persona: quello «dimostrativo», come per il profilo dimostrativo (mai in produzione) */
  for (const [k, { p }] of schede)
    await registraConsenso(c, { personaId: p.persona.id as string, spazioId: spazi.get(k)! }, { prova: 'dimostrativo', firmatario: 'persona', autorizzati: [{ utente_id: io.id, ruolo: 'titolare' }], allegati: [] });
  return c.json({ spazio_id: [...spazi.values()][0], famiglia_id: famigliaId, persone: [...schede.values()].map(({ p, voci }) => ({ id: p.persona.id, nome: p.persona.nome, voci })) }, 201);
});

/* ------------------------------------------------------------------ ricominciare come utente nuovo */
sviluppo.post('/sviluppo/ricomincia', async (c) => {
  /* l'account di chi amministra non si cancella da qui: con lui sparirebbero le note di sviluppo e l'accesso al pannello */
  if (amministra(c)) return c.json({ errore: 'Questo è l’account di chi amministra: per provare la registrazione entra con un altro indirizzo (per esempio il tuo con +1 prima della @)' }, 409);
  await eseguiCancellaAccount(c.env, c.get('utente').id);
  return c.json({ cancellato: true });
});
