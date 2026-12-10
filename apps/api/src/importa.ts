/*
 * Import dalla vecchia app (file «Esporta tutto (JSON)», schema v12-v17).
 *
 * Si importa SOLO in una persona appena creata e ancora vuota: la base giuridica e il consenso
 * sono gia' registrati dalla creazione, e non si rischia di mescolare due storie.
 *
 * Il file passa da packages/import-legacy/mappa.js (lo stesso traduttore provato con
 * l'andata e ritorno) e tutto si scrive in UNA transazione: o entra tutto o niente.
 * Gli id della vecchia app vengono sostituiti da id nuovi: sono chiavi globali del database
 * e due import dello stesso file (o di due file con id uguali) non devono scontrarsi.
 * Ogni riferimento punta cosi' per costruzione a dati della STESSA persona.
 *
 * I file restano su Google Drive: si recuperano dopo, uno per volta (POST /allegati/:id/da-drive),
 * perche' ogni file e' una richiesta a sé e un errore su un file non deve bloccare il resto.
 */
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { AREE_BASE, MAX_BYTE_ALLEGATO } from '@quadro/shared';
import { inRighe, type Riga, type Righe } from '../../../packages/import-legacy/mappa.js';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { NON_TROVATO, accessoPersona } from './comuni';
import { nuovoId } from './cripto';
import { voceRegistro, registra } from './registro';
import { sha256Byte, tipoDaiByte } from './eventi';

export const importa = new Hono<Contesto>();
for (const p of ['/persone/:id/importa', '/persone/:id/file-su-drive', '/allegati/:id/da-drive']) importa.use(p, richiediUtente);

export const MAX_IMPORT = 25 * 1024 * 1024;
const limiteImport = bodyLimit({ maxSize: MAX_IMPORT, onError: (c) => c.json({ errore: 'File troppo grande (massimo 25 MB)' }, 413) });

/* tabelle che, se hanno righe, rendono la persona «non vuota» */
const DATI = ['eventi', 'misure', 'analiti', 'farmaci', 'scadenze', 'problemi', 'presidi', 'medici', 'allegati', 'pannelli', 'monitoraggi'] as const;

/* ordine di scrittura che rispetta le chiavi esterne (come scripts/prova-andata-ritorno.mjs) */
const ORDINE = ['contatti_emergenza', 'aree', 'discipline_extra', 'medici', 'analiti', 'analiti_aree', 'alias_analiti', 'pannelli', 'pannelli_righe',
  'eventi', 'eventi_aree', 'eventi_collegati', 'misure', 'scadenze', 'scadenze_aree', 'allegati', 'farmaci', 'farmaci_aree', 'farmaci_fasi',
  'dosi_prese', 'problemi', 'presidi', 'monitoraggi'] as const;

/* tabelle con un id proprio, e il prefisso dei nuovi id */
const PREFISSO: Record<string, string> = {
  contatti_emergenza: 'em', medici: 'med', analiti: 'an', pannelli: 'pan', eventi: 'ev', misure: 'mis', scadenze: 'sc',
  allegati: 'al', farmaci: 'fa', farmaci_fasi: 'fas', problemi: 'pr', presidi: 'pre', monitoraggi: 'mon',
};

/* colonna -> tabella a cui punta. obbligatorio: senza il padre la riga non ha senso e si scarta */
const RIFERIMENTI: Record<string, { col: string; a: string; obbligatorio?: boolean }[]> = {
  analiti_aree: [{ col: 'analita_id', a: 'analiti', obbligatorio: true }],
  alias_analiti: [{ col: 'analita_id', a: 'analiti', obbligatorio: true }],
  pannelli_righe: [{ col: 'pannello_id', a: 'pannelli', obbligatorio: true }, { col: 'analita_id', a: 'analiti', obbligatorio: true }],
  eventi: [{ col: 'medico_id', a: 'medici' }, { col: 'origine_id', a: 'eventi' }],
  eventi_aree: [{ col: 'evento_id', a: 'eventi', obbligatorio: true }],
  eventi_collegati: [{ col: 'a', a: 'eventi', obbligatorio: true }, { col: 'b', a: 'eventi', obbligatorio: true }],
  misure: [{ col: 'evento_id', a: 'eventi' }, { col: 'analita_id', a: 'analiti', obbligatorio: true }],
  scadenze: [{ col: 'medico_id', a: 'medici' }, { col: 'evento_id', a: 'eventi' }, { col: 'origine_id', a: 'eventi' }, { col: 'per_id', a: 'scadenze' }],
  scadenze_aree: [{ col: 'scadenza_id', a: 'scadenze', obbligatorio: true }],
  allegati: [{ col: 'evento_id', a: 'eventi' }, { col: 'scadenza_id', a: 'scadenze' }],
  farmaci: [{ col: 'font_id', a: 'eventi' }],
  farmaci_aree: [{ col: 'farmaco_id', a: 'farmaci', obbligatorio: true }],
  farmaci_fasi: [{ col: 'farmaco_id', a: 'farmaci', obbligatorio: true }, { col: 'font_id', a: 'eventi' }],
  dosi_prese: [{ col: 'farmaco_id', a: 'farmaci', obbligatorio: true }],
  problemi: [{ col: 'font_id', a: 'eventi' }],
  monitoraggi: [{ col: 'analita_id', a: 'analiti', obbligatorio: true }],
};

/* colonne che puntano a un'area della persona; quelle obbligatorie ricadono su «generale» */
const COLONNE_AREA: Record<string, { col: string; obbligatoria: boolean }> = {
  discipline_extra: { col: 'area_id', obbligatoria: true }, analiti: { col: 'area_id', obbligatoria: true },
  analiti_aree: { col: 'area_id', obbligatoria: true }, pannelli: { col: 'area_id', obbligatoria: true },
  eventi_aree: { col: 'area_id', obbligatoria: true }, scadenze_aree: { col: 'area_id', obbligatoria: true },
  farmaci_aree: { col: 'area_id', obbligatoria: true }, problemi: { col: 'area_id', obbligatoria: true },
  presidi: { col: 'area_id', obbligatoria: false },
};

const NOMI: Record<string, string> = {
  eventi: 'evento', scadenze: 'impegno', farmaci: 'medicina', analiti: 'parametro', medici: 'medico', pannelli: 'pannello',
};

export interface Preparato { righe: Righe; avvisi: string[]; differiti: { tabella: string; col: string; id: string; valore: string }[] }

/**
 * Traduce il file della vecchia app nelle righe da scrivere per la persona `personaId`,
 * con id nuovi e riferimenti tutti interni. Funzione pura: si prova senza database.
 */
export function prepara(file: unknown, personaId: string, spazioId: string, ora: string): Preparato {
  const R = inRighe(file, personaId, { spazioId, ora });
  const avvisi: string[] = [];
  const nuovi: Record<string, Map<string, string>> = {};

  // 1. id nuovi per ogni tabella che ne ha uno; un id ripetuto renderebbe ambigui i riferimenti
  for (const [t, pref] of Object.entries(PREFISSO)) {
    const m = new Map<string, string>();
    for (const r of R[t] ?? []) {
      const vecchio = r.id;
      const nuovo = nuovoId(pref);
      if (typeof vecchio === 'string' && vecchio !== '') {
        if (m.has(vecchio) && t !== 'misure') throw new Error(`Nel file ci sono due ${t} con lo stesso id (${vecchio}): il file e' danneggiato`);
        m.set(vecchio, nuovo);
      }
      r.id = nuovo;
    }
    nuovi[t] = m;
  }

  // 2. aree: quelle del file, piu' quelle usate ma non elencate (dalle aree di partenza, o col loro id come nome)
  const aree = new Map<string, Riga>();
  for (const a of R.aree ?? []) aree.set(String(a.id), a);
  if (aree.size === 0) AREE_BASE.forEach((a, i) => aree.set(a.id, { persona_id: personaId, id: a.id, nome: a.nome, colore: a.colore, gruppo: a.gruppo, ordine: i }));
  for (const [t, { col, obbligatoria }] of Object.entries(COLONNE_AREA)) {
    for (const r of R[t] ?? []) {
      if (r[col] === null || r[col] === undefined || r[col] === '') { if (obbligatoria) r[col] = 'generale'; else continue; }
      const id = String(r[col]);
      if (!aree.has(id)) {
        const base = AREE_BASE.find((a) => a.id === id);
        aree.set(id, { persona_id: personaId, id, nome: base?.nome ?? id, colore: base?.colore ?? '#64748b', gruppo: base?.gruppo ?? 'corpo', ordine: aree.size });
        if (!base) avvisi.push(`Area «${id}» usata ma non definita nel file: creata con questo nome, rinominala da «gestisci aree»`);
      }
    }
  }
  R.aree = [...aree.values()];

  // 3. riferimenti: si traducono negli id nuovi; quelli verso dati che non esistono piu' si tolgono (e si dice)
  const persi: Record<string, number> = {};
  const differiti: Preparato['differiti'] = [];
  for (const [t, refs] of Object.entries(RIFERIMENTI)) {
    R[t] = (R[t] ?? []).filter((r) => {
      for (const { col, a, obbligatorio } of refs) {
        const v = r[col];
        if (v === null || v === undefined || v === '') continue;
        const nuovo = nuovi[a]?.get(String(v));
        if (nuovo) { r[col] = nuovo; continue; }
        persi[t] = (persi[t] ?? 0) + 1;
        if (obbligatorio) return false;
        r[col] = null;
      }
      return true;
    });
  }
  for (const [t, n] of Object.entries(persi)) {
    avvisi.push(`${n} ${n === 1 ? 'riferimento' : 'riferimenti'} in «${t}» ${n === 1 ? 'puntava' : 'puntavano'} a dati che non esistono piu' nel file: ${n === 1 ? 'tolto' : 'tolti'}`);
  }
  // collegamenti fra eventi: (a, b) con a < b, senza doppioni dopo la traduzione
  const coppie = new Set<string>();
  R.eventi_collegati = (R.eventi_collegati ?? []).flatMap((r) => {
    const [a, b] = [String(r.a), String(r.b)].sort();
    if (a === b || coppie.has(a + '|' + b)) return [];
    coppie.add(a + '|' + b);
    return [{ a: a!, b: b! }];
  });

  // 4. un evento puo' nascere da un evento scritto dopo (e un impegno preparare un impegno scritto dopo):
  //    si inseriscono senza il puntamento e lo si mette alla fine, quando esistono tutti
  for (const [t, col] of [['eventi', 'origine_id'], ['scadenze', 'per_id']] as const) {
    for (const r of R[t] ?? []) {
      if (r[col]) { differiti.push({ tabella: t, col, id: String(r.id), valore: String(r[col]) }); r[col] = null; }
    }
  }

  // 5. documenti: i file sono su Drive, non ancora qui. Come la migrazione 0007: sotto visite ed esami sono referti,
  //    con la data dell'evento. Un'eventuale chiave della vecchia app non vale in questo archivio.
  const evento = new Map((R.eventi ?? []).map((e) => [String(e.id), e]));
  for (const a of R.allegati ?? []) {
    a.chiave = null; a.mime = ''; a.byte = null; a.sha256 = null;
    const e = a.evento_id ? evento.get(String(a.evento_id)) : undefined;
    if (e) {
      if (['visita', 'esame', 'imaging'].includes(String(e.tipo))) a.tipo_doc = 'referto';
      a.data_doc = e.data ?? null;
    }
  }
  return { righe: R, avvisi, differiti };
}

/* ------------------------------------------------------------------------- */

importa.post('/persone/:id/importa', limiteImport, async (c) => {
  const personaId = c.req.param('id');
  const acc = await accessoPersona(c, personaId, 'gestire');
  if (acc instanceof Response) return acc;
  const db = c.env.DB;

  const conti = await db.batch(DATI.map((t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE persona_id = ?`).bind(personaId)));
  if (conti.some((r) => ((r.results[0] as { n: number } | undefined)?.n ?? 0) > 0)) {
    return c.json({ errore: "Questa persona ha gia' dei dati: l'import si fa su una persona appena creata" }, 409);
  }

  let file: unknown;
  try { file = JSON.parse(await c.req.text()); } catch { return c.json({ errore: 'Il file non e\' un JSON valido' }, 400); }
  if (!file || typeof file !== 'object' || Array.isArray(file) || !Array.isArray((file as { eventi?: unknown }).eventi)) {
    return c.json({ errore: 'Non sembra un file della vecchia app (usa «Esporta tutto (JSON)»)' }, 400);
  }

  const ora = new Date().toISOString();
  let p: Preparato;
  try { p = prepara(file, personaId, acc.spazioId, ora); } catch (e) {
    return c.json({ errore: e instanceof Error ? e.message : 'File non leggibile' }, 400);
  }
  const R = p.righe;
  const profilo = R.persone?.[0] ?? {};

  const ist: D1PreparedStatement[] = [
    db.prepare('DELETE FROM aree WHERE persona_id = ?').bind(personaId), // le aree di partenza lasciano il posto a quelle del file
    db.prepare('DELETE FROM contatti_emergenza WHERE persona_id = ?').bind(personaId),
    // il profilo si aggiorna; base giuridica, consenso e spazio restano quelli della creazione
    db.prepare(
      `UPDATE persone SET nome = COALESCE(NULLIF(?, ''), nome), cognome = COALESCE(NULLIF(?, ''), cognome), nato = COALESCE(?, nato),
         codice_fiscale = ?, gruppo_sanguigno = ?, allergie = ?, indirizzo = ?, telefono = ?, contatti = ?, riassunto = ?, riassunto_paziente = ?,
         mdb_nome = ?, mdb_indirizzo = ?, mdb_telefono = ?, mdb_cellulare = ?, schema_app = ?, modificato = ? WHERE id = ?`,
    ).bind(profilo.nome ?? '', profilo.cognome ?? '', profilo.nato ?? null, profilo.codice_fiscale ?? '', profilo.gruppo_sanguigno ?? '', profilo.allergie ?? '',
      profilo.indirizzo ?? '', profilo.telefono ?? '', profilo.contatti ?? '', profilo.riassunto ?? '', profilo.riassunto_paziente ?? '',
      profilo.mdb_nome ?? '', profilo.mdb_indirizzo ?? '', profilo.mdb_telefono ?? '', profilo.mdb_cellulare ?? '', profilo.schema_app ?? null, ora, personaId),
  ];
  for (const t of ORDINE) {
    for (const r of R[t] ?? []) {
      const k = Object.keys(r); // nomi di colonna scritti da mappa.js, non dal file: i valori passano solo come parametri
      ist.push(db.prepare(`INSERT INTO ${t} (${k.join(', ')}) VALUES (${k.map(() => '?').join(', ')})`).bind(...k.map((x) => r[x] ?? null)));
    }
  }
  for (const d of p.differiti) ist.push(db.prepare(`UPDATE ${d.tabella} SET ${d.col} = ? WHERE id = ?`).bind(d.valore, d.id));
  const conteggi = Object.fromEntries(ORDINE.map((t) => [t, R[t]?.length ?? 0]).filter(([, n]) => (n as number) > 0)) as Record<string, number>;
  ist.push(voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId, azione: 'creazione', risorsa: `persone/${personaId}/importa`,
    dettaglio: { eventi: conteggi.eventi ?? 0, misure: conteggi.misure ?? 0, allegati: conteggi.allegati ?? 0, avvisi: p.avvisi.length } }));

  try {
    await db.batch(ist); // una transazione: se una riga viola un vincolo non si scrive niente
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // il messaggio del vincolo dice quale campo non va (mai il contenuto: i valori sono parametri)
    return c.json({ errore: `Import annullato, niente e' stato scritto: ${msg.replace(/^D1_ERROR:\s*/, '')}` }, 422);
  }

  // si restituisce cio' che e' stato SALVATO, contato nel database
  const salvati = await db.batch([...DATI, 'aree'].map((t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE persona_id = ?`).bind(personaId)));
  const nel = Object.fromEntries([...DATI, 'aree'].map((t, i) => [t, (salvati[i]!.results[0] as { n: number }).n]));
  const daDrive = await db.prepare("SELECT COUNT(*) AS n FROM allegati WHERE persona_id = ? AND chiave IS NULL AND drive_url <> ''").bind(personaId).first<{ n: number }>();
  return c.json({ salvati: nel, avvisi: p.avvisi, file_su_drive: daDrive?.n ?? 0 }, 201);
});

/* ------------------------------------------------------------------------- */
/* File rimasti su Google Drive                                               */

importa.get('/persone/:id/file-su-drive', async (c) => {
  const personaId = c.req.param('id');
  const acc = await accessoPersona(c, personaId, 'scrivere');
  if (acc instanceof Response) return acc;
  const { results } = await c.env.DB.prepare(
    "SELECT id, etichetta, nome_file, data_doc FROM allegati WHERE persona_id = ? AND chiave IS NULL AND drive_url <> '' ORDER BY data_doc, id",
  ).bind(personaId).all<{ id: string; etichetta: string; nome_file: string; data_doc: string | null }>();
  await registra(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId, azione: 'lettura', risorsa: `persone/${personaId}/file-su-drive` });
  return c.json(results);
});

/** L'id del file nei link di Drive: /file/d/<id>/..., ?id=<id>, /open?id=<id>. */
export function idDrive(url: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (!/^(drive|docs)\.google\.com$/.test(u.hostname)) return null;
  const m = /\/d\/([A-Za-z0-9_-]{10,})/.exec(u.pathname);
  const id = m?.[1] ?? u.searchParams.get('id');
  return id && /^[A-Za-z0-9_-]{10,}$/.test(id) ? id : null;
}

async function daDrive(c: Context<Contesto>, id: string) {
  const riga = await c.env.DB.prepare('SELECT persona_id, chiave, drive_url FROM allegati WHERE id = ?')
    .bind(id).first<{ persona_id: string; chiave: string | null; drive_url: string }>();
  if (!riga) return c.json(NON_TROVATO, 404);
  const acc = await accessoPersona(c, riga.persona_id, 'scrivere');
  if (acc instanceof Response) return acc;
  if (riga.chiave) return c.json({ errore: "Il file e' gia' nell'archivio" }, 409);
  const fid = idDrive(riga.drive_url ?? '');
  if (!fid) return c.json({ errore: 'Nessun link di Google Drive valido per questo documento' }, 400);

  // l'indirizzo lo costruisce il server dall'id: non si scarica mai da un indirizzo scritto nel file
  let risp: Response;
  try {
    risp = await fetch(`https://drive.usercontent.google.com/download?id=${fid}&export=download&confirm=t`, { redirect: 'follow' });
  } catch {
    return c.json({ errore: 'Google Drive non risponde: riprova piu\' tardi' }, 502);
  }
  const dichiarati = Number(risp.headers.get('content-length') ?? 0);
  if (!risp.ok || dichiarati > MAX_BYTE_ALLEGATO) {
    return c.json({ errore: risp.ok ? 'File troppo grande (massimo 25 MB)' : 'Drive non ha dato il file (forse non e\' piu\' condiviso): caricalo a mano' }, 422);
  }
  const dati = await risp.arrayBuffer();
  if (dati.byteLength === 0 || dati.byteLength > MAX_BYTE_ALLEGATO) return c.json({ errore: 'File vuoto o troppo grande' }, 422);
  const tipo = tipoDaiByte(new Uint8Array(dati, 0, Math.min(16, dati.byteLength)));
  // Drive risponde con una pagina HTML se il file non e' pubblico: non e' un referto
  if (!tipo) return c.json({ errore: 'Drive non ha dato il file (forse non e\' piu\' condiviso): caricalo a mano' }, 422);

  const impronta = await sha256Byte(dati);
  const chiave = `persone/${acc.personaId}/allegati/${id}.${tipo.ext}`;
  await c.env.FILES.put(chiave, dati, { httpMetadata: { contentType: tipo.mime }, customMetadata: { sha256: impronta }, sha256: impronta });
  try {
    const [agg] = await c.env.DB.batch([
      c.env.DB.prepare('UPDATE allegati SET chiave = ?, mime = ?, byte = ?, sha256 = ?, caricato = COALESCE(caricato, ?) WHERE id = ? AND chiave IS NULL')
        .bind(chiave, tipo.mime, dati.byteLength, impronta, new Date().toISOString(), id),
      voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'allegati/' + id, dettaglio: { da: 'drive', byte: dati.byteLength } }),
    ]);
    if (!agg!.meta.changes) { await c.env.FILES.delete(chiave); return c.json({ errore: "Il file e' gia' nell'archivio" }, 409); }
  } catch (e) {
    await c.env.FILES.delete(chiave); // niente file senza riga nel database
    throw e;
  }
  return c.json({ id, byte: dati.byteLength, mime: tipo.mime, sha256: impronta });
}
importa.post('/allegati/:id/da-drive', (c) => daDrive(c, c.req.param('id')));
