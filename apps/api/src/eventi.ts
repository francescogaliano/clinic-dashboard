/*
 * Eventi clinici e allegati.
 *
 * Permessi: si leggono con il ruolo «leggere», si scrivono con «scrivere», sempre
 * passando dalla persona -> spazio -> membro. A chi non e' membro: 404.
 *
 * Allegati (regola di portabilita'): il file sta su R2 sotto una chiave logica
 * persone/<persona>/allegati/<id>.<ext>, con la sua impronta SHA-256 nel
 * database. Nessun URL del fornitore viene mai salvato: il file si scarica
 * sempre da /api/allegati/<id>, che controlla i permessi e registra la lettura.
 */
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import {
  MAX_BYTE_ALLEGATO, ModificaEvento, NuovoEvento,
  type Allegato, type Evento,
} from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { nuovoId } from './cripto';
import { puo, ruoloSullaPersona, type Capacita } from './permessi';
import { registra, voceRegistro } from './registro';

const NON_TROVATO = { errore: 'Non trovato' } as const;
const MAX_JSON = 512 * 1024; // un referto lungo sta comodo in mezzo megabyte
const limiteJson = bodyLimit({ maxSize: MAX_JSON, onError: (c) => c.json({ errore: 'Richiesta troppo grande' }, 413) });

async function leggiJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}
const primoErrore = (e: { issues: { message: string }[] }) => e.issues[0]?.message ?? 'Dati non validi';

export const eventi = new Hono<Contesto>();
for (const percorso of ['/persone/:id/eventi', '/eventi/*', '/allegati/*']) eventi.use(percorso, richiediUtente);

/* ------------------------------------------------------------ accesso */

type Accesso = { personaId: string; spazioId: string } | Response;

/** Verifica che l'utente abbia la capacita' sulla persona; altrimenti la risposta d'errore. */
async function accessoPersona(c: Context<Contesto>, personaId: string, serve: Capacita): Promise<Accesso> {
  const acc = await ruoloSullaPersona(c.env.DB, personaId, c.get('utente').id);
  if (!acc || !puo(acc.ruolo, 'leggere')) return c.json(NON_TROVATO, 404);
  if (!puo(acc.ruolo, serve)) return c.json({ errore: 'Il tuo ruolo permette solo di leggere' }, 403);
  return { personaId, spazioId: acc.spazioId };
}

async function personaDellEvento(db: D1Database, eventoId: string): Promise<string | null> {
  const r = await db.prepare('SELECT persona_id FROM eventi WHERE id = ?').bind(eventoId).first<{ persona_id: string }>();
  return r?.persona_id ?? null;
}

async function accessoEvento(c: Context<Contesto>, eventoId: string, serve: Capacita): Promise<Accesso> {
  const personaId = await personaDellEvento(c.env.DB, eventoId);
  if (!personaId) return c.json(NON_TROVATO, 404);
  return accessoPersona(c, personaId, serve);
}

/**
 * I riferimenti di un evento (aree, evento d'origine, collegamenti) devono stare
 * sulla STESSA persona: il database controlla che esistano, ma non che non
 * puntino ai dati di qualcun altro. Lo controlla qui l'API.
 */
async function areeValide(db: D1Database, personaId: string, aree: string[]): Promise<boolean> {
  if (aree.length === 0) return true;
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM aree WHERE persona_id = ? AND id IN (${aree.map(() => '?').join(',')})`)
    .bind(personaId, ...aree).first<{ n: number }>();
  return r?.n === new Set(aree).size;
}
async function stessaPersona(db: D1Database, personaId: string, eventoId: string): Promise<boolean> {
  return (await personaDellEvento(db, eventoId)) === personaId;
}

/* ------------------------------------------------------------ lettura */

type RigaEvento = Omit<Evento, 'aree' | 'collegati' | 'allegati'>;
type RigaAllegato = Omit<Allegato, 'disponibile'> & { evento_id: string; chiave: string | null };

async function caricaEventi(db: D1Database, personaId: string, soloId?: string): Promise<Evento[]> {
  const filtro = soloId ? ' AND e.id = ?' : '';
  const legami = soloId ? [personaId, soloId] : [personaId];
  const [ev, aree, coll, all] = await db.batch([
    db.prepare(
      `SELECT e.id, e.persona_id, e.data, e.ora, e.tipo, e.tit, e.dove, e.chi, e.testo, e.disciplina, e.categoria,
              e.tipo_prestazione, e.origine_id
       FROM eventi e WHERE e.persona_id = ?${filtro} ORDER BY e.data DESC, e.ora DESC, e.id`,
    ).bind(...legami),
    db.prepare(`SELECT ea.evento_id, ea.area_id FROM eventi_aree ea JOIN eventi e ON e.id = ea.evento_id WHERE e.persona_id = ?${filtro} ORDER BY ea.ordine`).bind(...legami),
    db.prepare(
      `SELECT c.a, c.b FROM eventi_collegati c JOIN eventi e ON e.id = c.a WHERE e.persona_id = ?${soloId ? ' AND (c.a = ? OR c.b = ?)' : ''}`,
    ).bind(...(soloId ? [personaId, soloId, soloId] : [personaId])),
    db.prepare(
      `SELECT a.id, a.evento_id, a.etichetta, a.nome_file, a.mime, a.byte, a.sha256, a.caricato, a.chiave
       FROM allegati a JOIN eventi e ON e.id = a.evento_id WHERE e.persona_id = ?${filtro} ORDER BY a.ordine, a.caricato`,
    ).bind(...legami),
  ]);
  const areeDi = new Map<string, string[]>();
  for (const r of (aree!.results as { evento_id: string; area_id: string }[])) areeDi.set(r.evento_id, [...(areeDi.get(r.evento_id) ?? []), r.area_id]);
  const collDi = new Map<string, string[]>();
  for (const r of (coll!.results as { a: string; b: string }[])) {
    collDi.set(r.a, [...(collDi.get(r.a) ?? []), r.b]);
    collDi.set(r.b, [...(collDi.get(r.b) ?? []), r.a]);
  }
  const allDi = new Map<string, Allegato[]>();
  for (const r of (all!.results as RigaAllegato[])) {
    const { evento_id, chiave, ...resto } = r;
    allDi.set(evento_id, [...(allDi.get(evento_id) ?? []), { ...resto, disponibile: chiave !== null }]);
  }
  return (ev!.results as RigaEvento[]).map((e) => ({
    ...e,
    aree: areeDi.get(e.id) ?? [],
    collegati: (collDi.get(e.id) ?? []).sort(),
    allegati: allDi.get(e.id) ?? [],
  }));
}

eventi.get('/persone/:id/eventi', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const lista = await caricaEventi(c.env.DB, acc.personaId);
  await registra(c.env.DB, {
    utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId,
    azione: 'lettura', risorsa: `persone/${acc.personaId}/eventi`, dettaglio: { righe: lista.length },
  });
  return c.json(lista);
});

eventi.get('/eventi/:id', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoEvento(c, id, 'leggere');
  if (acc instanceof Response) return acc;
  const [ev] = await caricaEventi(c.env.DB, acc.personaId, id);
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: 'eventi/' + id });
  return c.json(ev);
});

/* ---------------------------------------------------------- scrittura */

eventi.post('/persone/:id/eventi', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovoEvento.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const e = d.data;
  const aree = [...new Set(e.aree)];
  if (!(await areeValide(c.env.DB, acc.personaId, aree))) return c.json({ errore: 'Area non valida' }, 400);
  if (e.origine_id && !(await stessaPersona(c.env.DB, acc.personaId, e.origine_id))) return c.json({ errore: "Evento d'origine non valido" }, 400);

  const id = nuovoId('ev');
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO eventi (id, persona_id, data, ora, tipo, tit, dove, chi, testo, disciplina, categoria, tipo_prestazione, origine_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, acc.personaId, e.data, e.ora, e.tipo, e.tit, e.dove, e.chi, e.testo, e.disciplina, e.categoria, e.tipo_prestazione, e.origine_id),
    ...aree.map((a, i) => c.env.DB.prepare('INSERT INTO eventi_aree (evento_id, persona_id, area_id, ordine) VALUES (?, ?, ?, ?)').bind(id, acc.personaId, a, i)),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: 'eventi/' + id }),
  ]);
  const [creato] = await caricaEventi(c.env.DB, acc.personaId, id);
  return c.json(creato, 201);
});

/* colonne modificabili: elenco chiuso, niente nomi di colonna presi dalla richiesta */
const COLONNE = ['data', 'ora', 'tipo', 'tit', 'dove', 'chi', 'testo', 'disciplina', 'categoria', 'tipo_prestazione', 'origine_id'] as const;

eventi.patch('/eventi/:id', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoEvento(c, id, 'scrivere');
  if (acc instanceof Response) return acc;
  const d = ModificaEvento.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const m = d.data;
  if (m.aree && !(await areeValide(c.env.DB, acc.personaId, [...new Set(m.aree)]))) return c.json({ errore: 'Area non valida' }, 400);
  if (m.origine_id === id) return c.json({ errore: "Un evento non puo' essere l'origine di se stesso" }, 400);
  if (m.origine_id && !(await stessaPersona(c.env.DB, acc.personaId, m.origine_id))) return c.json({ errore: "Evento d'origine non valido" }, 400);

  const campi = COLONNE.filter((k) => m[k] !== undefined);
  const istruzioni: D1PreparedStatement[] = [];
  if (campi.length) {
    istruzioni.push(c.env.DB.prepare(`UPDATE eventi SET ${campi.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...campi.map((k) => m[k] ?? null), id));
  }
  if (m.aree) {
    istruzioni.push(c.env.DB.prepare('DELETE FROM eventi_aree WHERE evento_id = ?').bind(id));
    [...new Set(m.aree)].forEach((a, i) =>
      istruzioni.push(c.env.DB.prepare('INSERT INTO eventi_aree (evento_id, persona_id, area_id, ordine) VALUES (?, ?, ?, ?)').bind(id, acc.personaId, a, i)));
  }
  istruzioni.push(voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'eventi/' + id, dettaglio: { campi: [...campi, ...(m.aree ? ['aree'] : [])].join(',') } }));
  await c.env.DB.batch(istruzioni);
  const [ev] = await caricaEventi(c.env.DB, acc.personaId, id);
  return c.json(ev);
});

/**
 * Eliminare un evento elimina anche i suoi allegati e le misure che ne
 * derivano (vincoli ON DELETE CASCADE). Prima il database, poi i file: se
 * qualcosa si interrompe restano al massimo file orfani, mai riferimenti a file
 * inesistenti.
 */
eventi.delete('/eventi/:id', async (c) => {
  const id = c.req.param('id');
  const acc = await accessoEvento(c, id, 'scrivere');
  if (acc instanceof Response) return acc;
  const chiavi = (await c.env.DB.prepare('SELECT chiave FROM allegati WHERE evento_id = ? AND chiave IS NOT NULL').bind(id).all<{ chiave: string }>()).results.map((r) => r.chiave);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM eventi WHERE id = ?').bind(id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'eliminazione', risorsa: 'eventi/' + id, dettaglio: { file: chiavi.length } }),
  ]);
  if (chiavi.length) await c.env.FILES.delete(chiavi);
  return c.json({ eliminato: true });
});

/* ------------------------------------------------------- collegamenti */

eventi.post('/eventi/:id/collegamenti', limiteJson, async (c) => {
  const id = c.req.param('id');
  const acc = await accessoEvento(c, id, 'scrivere');
  if (acc instanceof Response) return acc;
  const corpo = (await leggiJson(c.req.raw)) as { altro?: unknown } | null;
  const altro = typeof corpo?.altro === 'string' ? corpo.altro : '';
  if (!altro || altro === id || !(await stessaPersona(c.env.DB, acc.personaId, altro))) return c.json({ errore: 'Collegamento non valido' }, 400);
  const [a, b] = id < altro ? [id, altro] : [altro, id];
  await c.env.DB.prepare('INSERT INTO eventi_collegati (a, b) VALUES (?, ?) ON CONFLICT DO NOTHING').bind(a, b).run();
  return c.json({ collegati: true }, 201);
});

eventi.delete('/eventi/:id/collegamenti/:altro', async (c) => {
  const id = c.req.param('id');
  const altro = c.req.param('altro');
  const acc = await accessoEvento(c, id, 'scrivere');
  if (acc instanceof Response) return acc;
  const [a, b] = id < altro ? [id, altro] : [altro, id];
  const r = await c.env.DB.prepare('DELETE FROM eventi_collegati WHERE a = ? AND b = ?').bind(a, b).run();
  if (r.meta.changes !== 1) return c.json(NON_TROVATO, 404);
  return c.json({ scollegati: true });
});

/* ---------------------------------------------------------- allegati */

/** Riconosce il tipo dai primi byte: il nome del file e l'intestazione si possono falsificare. */
export function tipoDaiByte(b: Uint8Array): { mime: string; ext: string } | null {
  const inizia = (sig: number[], da = 0) => sig.every((x, i) => b[da + i] === x);
  const ascii = (da: number, n: number) => String.fromCharCode(...b.slice(da, da + n));
  if (inizia([0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: 'application/pdf', ext: 'pdf' }; // %PDF-
  if (inizia([0xff, 0xd8, 0xff])) return { mime: 'image/jpeg', ext: 'jpg' };
  if (inizia([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: 'image/png', ext: 'png' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (ascii(4, 4) === 'ftyp' && ['heic', 'heix', 'hevc', 'mif1', 'msf1'].includes(ascii(8, 4))) return { mime: 'image/heic', ext: 'heic' };
  return null;
}

/** Nome del file pulito per mostrarlo e per il download: niente percorsi ne' caratteri di controllo. */
function nomePulito(n: string): string {
  // eslint-disable-next-line no-control-regex
  const base = n.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f"]/g, '').trim();
  return base.slice(0, 200) || 'documento';
}

async function sha256Byte(b: ArrayBuffer): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/**
 * Caricamento: il corpo della richiesta e' il file stesso (niente multipart),
 * nome ed etichetta nella query. Si rifiutano file troppo grandi e tipi non
 * ammessi prima di scrivere qualsiasi cosa.
 */
eventi.post(
  '/eventi/:id/allegati',
  bodyLimit({ maxSize: MAX_BYTE_ALLEGATO, onError: (c) => c.json({ errore: `File troppo grande (massimo ${MAX_BYTE_ALLEGATO / 1024 / 1024} MB)` }, 413) }),
  async (c) => {
    const eventoId = c.req.param('id');
    const acc = await accessoEvento(c, eventoId, 'scrivere');
    if (acc instanceof Response) return acc;
    const dati = await c.req.arrayBuffer();
    if (dati.byteLength === 0) return c.json({ errore: 'File vuoto' }, 400);
    const tipo = tipoDaiByte(new Uint8Array(dati, 0, Math.min(16, dati.byteLength)));
    if (!tipo) return c.json({ errore: 'Tipo di file non ammesso: PDF, JPEG, PNG, WEBP o HEIC' }, 415);

    const id = nuovoId('al');
    const chiave = `persone/${acc.personaId}/allegati/${id}.${tipo.ext}`;
    const impronta = await sha256Byte(dati);
    const nome = nomePulito(c.req.query('nome') ?? '');
    const etichetta = (c.req.query('etichetta') ?? '').slice(0, 200);
    const ora = new Date().toISOString();

    await c.env.FILES.put(chiave, dati, {
      httpMetadata: { contentType: tipo.mime },
      customMetadata: { sha256: impronta },
      sha256: impronta, // R2 verifica l'integrita' all'arrivo
    });
    try {
      await c.env.DB.batch([
        c.env.DB.prepare(
          `INSERT INTO allegati (id, persona_id, evento_id, ordine, etichetta, nome_file, chiave, mime, byte, sha256, caricato)
           VALUES (?, ?, ?, (SELECT COUNT(*) FROM allegati WHERE evento_id = ?), ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(id, acc.personaId, eventoId, eventoId, etichetta, nome, chiave, tipo.mime, dati.byteLength, impronta, ora),
        voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: 'allegati/' + id, dettaglio: { byte: dati.byteLength, mime: tipo.mime } }),
      ]);
    } catch (e) {
      await c.env.FILES.delete(chiave); // niente file senza riga nel database
      throw e;
    }
    const a: Allegato = { id, etichetta, nome_file: nome, mime: tipo.mime, byte: dati.byteLength, sha256: impronta, caricato: ora, disponibile: true };
    return c.json(a, 201);
  },
);

async function allegatoConAccesso(c: Context<Contesto>, id: string, serve: Capacita) {
  const a = await c.env.DB.prepare('SELECT id, persona_id, nome_file, mime, chiave FROM allegati WHERE id = ?')
    .bind(id).first<{ id: string; persona_id: string; nome_file: string; mime: string; chiave: string | null }>();
  if (!a) return { risposta: c.json(NON_TROVATO, 404) };
  const acc = await accessoPersona(c, a.persona_id, serve);
  if (acc instanceof Response) return { risposta: acc };
  return { a, acc };
}

/**
 * Scaricamento. Le intestazioni impediscono che un file venga eseguito come
 * pagina del nostro sito (sandbox, nosniff) e che resti in cache.
 * ?vedi=1 per aprirlo nel browser invece di scaricarlo.
 */
eventi.get('/allegati/:id', async (c) => {
  const r = await allegatoConAccesso(c, c.req.param('id'), 'leggere');
  if ('risposta' in r) return r.risposta;
  const { a, acc } = r;
  if (!a.chiave) return c.json({ errore: 'File non ancora caricato' }, 404);
  const obj = await c.env.FILES.get(a.chiave);
  if (!obj) return c.json({ errore: 'File non trovato' }, 404);
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: 'allegati/' + a.id });
  const modo = c.req.query('vedi') === '1' ? 'inline' : 'attachment';
  return new Response(obj.body, {
    headers: {
      'Content-Type': a.mime,
      'Content-Length': String(obj.size),
      'Content-Disposition': `${modo}; filename*=UTF-8''${encodeURIComponent(a.nome_file)}`,
      'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  });
});

eventi.delete('/allegati/:id', async (c) => {
  const r = await allegatoConAccesso(c, c.req.param('id'), 'scrivere');
  if ('risposta' in r) return r.risposta;
  const { a, acc } = r;
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM allegati WHERE id = ?').bind(a.id),
    voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'eliminazione', risorsa: 'allegati/' + a.id }),
  ]);
  if (a.chiave) await c.env.FILES.delete(a.chiave);
  return c.json({ eliminato: true });
});
