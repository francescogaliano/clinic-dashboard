/*
 * Ripristino di una sola scheda (0057, 20/12/2026; mockup AS5).
 *
 * 1. Chi segue la scheda (con diritto di scrittura) chiede di riportarla com'era in un giorno degli ultimi 30.
 * 2. Chi amministra vede la richiesta nel pannello (email mascherata, giorno, motivo) con il comando da lanciare sul suo
 *    computer: `scripts/ripristina-scheda.mjs` apre la copia cifrata con la chiave privata e ne estrae SOLO le righe di
 *    quella scheda, senza mostrarle. Il file si carica dal pannello: il server controlla che sia proprio quella scheda,
 *    lo tiene in R2 e mostra a chi amministra solo quante cose tornano, spariscono o cambiano.
 * 3. Chi segue la scheda vede l'elenco (titoli e date: sono suoi) e conferma. Solo allora, in un'unica transazione:
 *    ciò che c'è adesso e non c'era, o è cambiato, va nel cestino (30 giorni) e si toglie; ciò che c'era torna com'era.
 *    Il resto delle schede non si tocca. Le «cose» sono quelle del cestino: passi, documenti, medicine, impegni, valori,
 *    diagnosi, ognuna con le righe che dipendono da lei (mappa FIGLI di cestino.ts).
 */
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { NON_TROVATO, accessoPersona, leggiJson, limiteJson, oggiRoma, primoErrore } from './comuni';
import { FIGLI, GIORNI_CESTINO, forseAvvisa, type Copia, type Riga, type Tabella } from './cestino';
import { scriviAgliAmministratori } from './conservazione';
import { nuovoId } from './cripto';
import { inviaEmail } from './email';
import { registra, voceRegistro } from './registro';
import { avvisa } from './decisioni';
import { sha256 } from './cripto';

/** Le tabelle di una foto: quelle con persona_id che fanno la scheda, più le figlie senza persona_id. Uguale allo script. */
export const TABELLE_FOTO = ['aree', 'eventi', 'eventi_aree', 'eventi_medici', 'misure', 'scadenze', 'scadenze_aree', 'farmaci', 'farmaci_aree', 'problemi',
  'problemi_eventi', 'problemi_scartati', 'problemi_volte', 'allegati', 'passaggi', 'provenienze', 'collegamenti', 'cartellina', 'preparativi', 'domande',
  'esiti_evento', 'nomi_percorso', 'percorsi_conclusi', 'percorsi_continui', 'percorsi_riaperti', 'unioni_percorso', 'monitoraggi', 'analiti', 'analiti_aree',
  'alias_analiti', 'fusioni', 'richieste_valori', 'sintomo_medicine', 'decorso', 'medici', 'presidi', 'pannelli', 'contatti_emergenza', 'segue', 'segue_proposte',
  'terapie', 'terapia_sedute', 'terapia_prima', 'terapia_medicine', 'terapia_scelte'] as const;
/** Figlie senza persona_id: [tabella, colonna, tabella madre]. */
export const FIGLIE_FOTO: [string, string, string][] = [['farmaci_fasi', 'farmaco_id', 'farmaci'], ['dosi_prese', 'farmaco_id', 'farmaci'], ['decorso_prese', 'decorso_id', 'decorso'], ['pannelli_righe', 'pannello_id', 'pannelli']];
const RADICI: Tabella[] = ['terapie', 'problemi', 'farmaci', 'eventi', 'scadenze', 'allegati', 'misure'];
const NOMI: Record<Tabella, string> = { eventi: 'passi', allegati: 'documenti', farmaci: 'medicine', scadenze: 'cose da fare', misure: 'valori', problemi: 'diagnosi', terapie: 'terapie a cicli' };

type Foto = Record<string, Riga[]>;
const Caricata = z.object({ formato: z.literal('QRS1'), ripristino: z.string(), persona_id: z.string(), giorno: z.string(), tabelle: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))) });

/** Come `copia` di cestino.ts, ma sulle righe in memoria: ciò che la cancellazione toglierebbe o azzererebbe. */
export function copiaDa(foto: Foto, tabella: string, id: string): Copia {
  const righe: Copia['righe'] = [], nulli: Copia['nulli'] = [], visti = new Set<string>();
  const nul: { t: string; colonna: string; da: Riga[] }[] = [];
  const visita = (t: string, sel: Riga[], prof: number) => {
    for (const r of sel) { const k = t + JSON.stringify(r); if (!visti.has(k)) { visti.add(k); righe.push({ t, r }); } }
    if (prof > 4 || !sel.length) return;
    for (const [figlio, col, verso, az] of FIGLI[t] ?? []) {
      const chiavi = new Set(sel.map((r) => r[verso]));
      const sotto = (foto[figlio] ?? []).filter((r) => r[col] !== null && r[col] !== undefined && chiavi.has(r[col]));
      if (az === 'cascata') visita(figlio, sotto, prof + 1); else nul.push({ t: figlio, colonna: col, da: sotto });
    }
  };
  visita(tabella, (foto[tabella] ?? []).filter((r) => r.id === id), 0);
  const tolti = new Set(righe.map((x) => `${x.t}:${String(x.r.id ?? '')}`));
  for (const n of nul) for (const r of n.da) if (!tolti.has(`${n.t}:${String(r.id)}`)) nulli.push({ t: n.t, colonna: n.colonna, id: String(r.id), valore: String(r[n.colonna]) });
  return { righe, nulli, ritocchi: [] };
}

/** Le righe di adesso della scheda, nello stesso formato della foto. */
async function fotoDiAdesso(db: D1Database, personaId: string): Promise<Foto> {
  const q = [...TABELLE_FOTO.map((t) => db.prepare(`SELECT * FROM ${t} WHERE persona_id = ?`).bind(personaId)),
    ...FIGLIE_FOTO.map(([t, col, madre]) => db.prepare(`SELECT * FROM ${t} WHERE ${col} IN (SELECT id FROM ${madre} WHERE persona_id = ?)`).bind(personaId))];
  const r = await db.batch(q);
  const f: Foto = {};
  [...TABELLE_FOTO, ...FIGLIE_FOTO.map((x) => x[0])].forEach((t, i) => { f[t] = r[i]!.results as Riga[]; });
  return f;
}

const firma = (c: Copia) => c.righe.map((x) => x.t + JSON.stringify(Object.fromEntries(Object.entries(x.r).sort()))).sort().join('\n');
const titolo = (t: Tabella, r: Riga, f: Foto) => {
  if (t === 'eventi') return [r.tit || r.tipo, r.data].filter(Boolean).join(' · ');
  if (t === 'allegati') return String(r.etichetta || r.nome_file || 'documento');
  if (t === 'misure') return [f.analiti?.find((a) => a.id === r.analita_id)?.nome ?? 'valore', r.data].filter(Boolean).join(' · ');
  return String(r.nome ?? r.tit ?? '');
};

/**
 * I nomi di colonna del file finiscono nel testo dell'istruzione SQL: valgono solo quelli che la tabella ha davvero. E un id che
 * esiste già su un'altra scheda non passa: ci si attaccherebbero righe figlie. Si controlla al caricamento e di nuovo alla conferma.
 */
async function fotoNonValida(db: D1Database, personaId: string, foto: Foto): Promise<string | null> {
  const madri = new Set<string>(TABELLE_FOTO), figlie = new Map(FIGLIE_FOTO.map((x) => [x[0], x]));
  for (const [t, righe] of Object.entries(foto)) {
    if (!madri.has(t) && !figlie.has(t)) return `Tabella non prevista: ${t.slice(0, 40)}`;
    if (!righe.length) continue;
    const info = (await db.prepare(`SELECT name, pk FROM pragma_table_info('${t}')`).all<{ name: string; pk: number }>()).results;
    const col = new Set(info.map((x) => x.name));
    /* aree e simili hanno id uguali in ogni scheda (la chiave è persona + id): lì non c'è niente da confondere */
    const unico = info.filter((x) => x.pk).map((x) => x.name).join() === 'id';
    if (righe.some((r) => Object.keys(r).some((k) => !col.has(k)))) return 'Il file contiene colonne che non esistono';
    if (madri.has(t) && righe.some((r) => r.persona_id !== personaId)) return 'Il file contiene righe di un’altra scheda';
    if (madri.has(t) && unico) {
      const altrui = await db.prepare(`SELECT 1 FROM ${t} WHERE persona_id <> ? AND id IN (SELECT value FROM json_each(?)) LIMIT 1`).bind(personaId, JSON.stringify(righe.map((r) => String(r.id)))).first();
      if (altrui) return 'Il file contiene righe di un’altra scheda';
    }
  }
  for (const [t, [, c, madre]] of figlie) {
    const ids = new Set((foto[madre] ?? []).map((r) => r.id));
    if ((foto[t] ?? []).some((r) => !ids.has(r[c]))) return 'Il file contiene righe di un’altra scheda';
  }
  return null;
}
/** I documenti che provano un consenso non si toccano, nemmeno con un ripristino. */
async function proveDi(db: D1Database, personaId: string): Promise<Set<string>> {
  const k = (await db.prepare("SELECT allegati FROM consensi WHERE persona_id = ? AND allegati <> '[]'").bind(personaId).all<{ allegati: string }>()).results;
  return new Set(k.flatMap((x) => { try { return JSON.parse(x.allegati) as string[]; } catch { return []; } }));
}

type Voce = { t: Tabella; id: string; titolo: string; ora?: Copia; prima?: Copia };
/** Cosa cambia riportando la scheda alla foto: tornano (c'erano), spariscono (aggiunte dopo), tornano com'erano (cambiate). */
export function piano(foto: Foto, adesso: Foto, prove: Set<string> = new Set()) {
  const torna: Voce[] = [], sparisce: Voce[] = [], cambia: Voce[] = [];
  for (const t of RADICI) {
    const f = new Map((foto[t] ?? []).map((r) => [String(r.id), r])), a = new Map((adesso[t] ?? []).map((r) => [String(r.id), r]));
    for (const [id, r] of f) {
      if (t === 'allegati' && prove.has(id)) continue;
      const prima = copiaDa(foto, t, id);
      if (!a.has(id)) torna.push({ t, id, titolo: titolo(t, r, foto), prima });
      else { const ora = copiaDa(adesso, t, id); if (firma(ora) !== firma(prima)) cambia.push({ t, id, titolo: titolo(t, r, foto), ora, prima }); }
    }
    for (const [id, r] of a) if (!f.has(id) && !(t === 'allegati' && prove.has(id))) sparisce.push({ t, id, titolo: titolo(t, r, adesso), ora: copiaDa(adesso, t, id) });
  }
  /* una cosa che sta già dentro un'altra della stessa lista (un valore dentro il suo esame) non si conta due volte */
  const dentro = (l: Voce[], lato: 'ora' | 'prima') => {
    const altri = new Map<string, number>();
    l.forEach((v, i) => v[lato]?.righe.forEach((x) => { const k = `${x.t}:${String(x.r.id)}`; if (!(x.t === v.t && x.r.id === v.id)) altri.set(k, i); }));
    return l.filter((v) => !altri.has(`${v.t}:${v.id}`));
  };
  return { torna: dentro(torna, 'prima'), sparisce: dentro(sparisce, 'ora'), cambia: dentro(dentro(cambia, 'ora'), 'prima') };
}
const conteggi = (p: ReturnType<typeof piano>) => Object.fromEntries((['torna', 'sparisce', 'cambia'] as const).map((k) => [k, Object.fromEntries(RADICI.map((t) => [t, p[k].filter((v) => v.t === t).length]).filter(([, n]) => n))]));

/* ================================================================== chi segue la scheda */
export const ripristini = new Hono<Contesto>();
for (const p of ['/persone/:id/ripristino', '/ripristini/*']) ripristini.use(p, richiediUtente);

const RIGA = `r.id, r.persona_id, r.giorno, r.motivo, r.stato, r.riepilogo, r.chiesto, r.preparato, r.chiuso, r.nota, u.email AS chi_email, u.nome AS chi_nome`;
type RigaR = { id: string; persona_id: string; giorno: string; motivo: string; stato: string; riepilogo: string | null; chiesto: string; preparato: string | null; chiuso: string | null; nota: string | null; chi_email: string | null; chi_nome: string | null; foto_chiave?: string | null; foto_sha256?: string };

async function leggiFoto(c: Context<Contesto>, chiave: string, attesa?: string): Promise<Foto | null> {
  const o = await c.env.FILES.get(chiave);
  if (!o) return null;
  const testo = new TextDecoder().decode(await o.arrayBuffer());
  if (attesa && (await sha256(testo)) !== attesa) return null;
  return (JSON.parse(testo) as { tabelle: Foto }).tabelle;
}

/** La richiesta aperta (o l'ultima chiusa) e, se è pronta, cosa cambia con i titoli: li vede solo chi segue la scheda. */
ripristini.get('/persone/:id/ripristino', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const db = c.env.DB;
  const r = await db.prepare(`SELECT ${RIGA}, r.foto_chiave, r.foto_sha256 FROM ripristini r LEFT JOIN utenti u ON u.id = r.chiesto_da WHERE r.persona_id = ? ORDER BY r.chiesto DESC LIMIT 1`).bind(acc.personaId).first<RigaR>();
  if (!r) return c.json({ ripristino: null });
  const base = { id: r.id, giorno: r.giorno, motivo: r.motivo, stato: r.stato, chiesto: r.chiesto, chiuso: r.chiuso, nota: r.nota, chi: r.chi_nome || 'chi segue la scheda' };
  if (r.stato !== 'pronto' || !r.foto_chiave) return c.json({ ripristino: base });
  const foto = await leggiFoto(c, r.foto_chiave);
  if (!foto) return c.json({ ripristino: base });
  const p = piano(foto, await fotoDiAdesso(db, acc.personaId), await proveDi(db, acc.personaId));
  await registra(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: 'ripristini/' + r.id });
  const elenco = (l: Voce[]) => l.map((v) => ({ tipo: v.t, titolo: v.titolo }));
  return c.json({ ripristino: { ...base, impronta: r.foto_sha256 ?? '', torna: elenco(p.torna), sparisce: elenco(p.sparisce), cambia: elenco(p.cambia) } });
});

const NuovoRipristino = z.object({ giorno: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), motivo: z.string().trim().min(3, 'Scrivi cosa è successo').max(500) });
ripristini.post('/persone/:id/ripristino', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovoRipristino.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const oggi = oggiRoma(), minimo = new Date(Date.parse(oggi) - (GIORNI_CESTINO - 1) * 86_400_000).toISOString().slice(0, 10);
  if (d.data.giorno >= oggi || d.data.giorno < minimo) return c.json({ errore: 'Scegli un giorno degli ultimi 30, prima di oggi: le copie durano 30 giorni' }, 400);
  const db = c.env.DB;
  if (await db.prepare("SELECT 1 FROM ripristini WHERE persona_id = ? AND stato IN ('chiesto', 'pronto')").bind(acc.personaId).first())
    return c.json({ errore: 'C’è già una richiesta di ripristino per questa scheda' }, 409);
  /* anche quelle annullate contano: ogni richiesta scrive a chi amministra */
  const fatte = await db.prepare('SELECT COUNT(*) AS n FROM ripristini WHERE chiesto > ? AND (persona_id = ? OR chiesto_da = ?)').bind(new Date(Date.now() - 86_400_000).toISOString(), acc.personaId, c.get('utente').id).first<{ n: number }>();
  if ((fatte?.n ?? 0) >= 3) return c.json({ errore: 'Hai già chiesto tre ripristini oggi: scrivi a supporto@quadroclinico.it' }, 429);
  const id = nuovoId('rp');
  await db.batch([
    db.prepare('INSERT INTO ripristini (id, persona_id, chiesto_da, chiesto, giorno, motivo) VALUES (?, ?, ?, ?, ?, ?)').bind(id, acc.personaId, c.get('utente').id, new Date().toISOString(), d.data.giorno, d.data.motivo),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: 'ripristini/' + id, dettaglio: { giorno: d.data.giorno } }),
  ]);
  await scriviAgliAmministratori(c.env, `Quadro (${c.env.AMBIENTE}): richiesta di ripristino`, `Un utente chiede di riportare una scheda com’era il ${d.data.giorno}.\nLa trovi nel pannello › Service desk, con il comando da lanciare.`).catch(() => {});
  return c.json({ id }, 201);
});

ripristini.post('/ripristini/:id/annulla', async (c) => {
  const db = c.env.DB;
  const r = await db.prepare("SELECT persona_id, foto_chiave FROM ripristini WHERE id = ? AND stato IN ('chiesto', 'pronto')").bind(c.req.param('id')).first<{ persona_id: string; foto_chiave: string | null }>();
  if (!r) return c.json(NON_TROVATO, 404);
  const acc = await accessoPersona(c, r.persona_id, 'scrivere');
  if (acc instanceof Response) return acc;
  await db.batch([
    db.prepare("UPDATE ripristini SET stato = 'annullato', chiuso = ?, chiuso_da = ?, foto_chiave = NULL, preparato = COALESCE(preparato, ?) WHERE id = ?").bind(new Date().toISOString(), c.get('utente').id, new Date().toISOString(), c.req.param('id')),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'ripristini/' + c.req.param('id'), dettaglio: { fase: 'annullato' } }),
  ]);
  if (r.foto_chiave) await c.env.FILES.delete(r.foto_chiave);
  return c.json({ annullato: true });
});

/** Conferma: in un'unica transazione si tolgono (nel cestino) le cose aggiunte o cambiate dopo, e tornano quelle della foto. */
ripristini.post('/ripristini/:id/conferma', async (c) => {
  const db = c.env.DB;
  const r = await db.prepare("SELECT id, persona_id, giorno, foto_chiave, foto_sha256 FROM ripristini WHERE id = ? AND stato = 'pronto'").bind(c.req.param('id')).first<{ id: string; persona_id: string; giorno: string; foto_chiave: string; foto_sha256: string }>();
  if (!r) return c.json(NON_TROVATO, 404);
  const acc = await accessoPersona(c, r.persona_id, 'scrivere');
  if (acc instanceof Response) return acc;
  /* si conferma ciò che si è visto: se nel frattempo il file è cambiato, lo si guarda di nuovo */
  const vista = ((await leggiJson(c.req.raw)) as { impronta?: unknown } | null)?.impronta;
  if (!r.foto_sha256 || vista !== r.foto_sha256) return c.json({ errore: 'La copia preparata è cambiata: riapri la pagina e guarda di nuovo cosa torna e cosa sparisce', riapri: true }, 409);
  const foto = await leggiFoto(c, r.foto_chiave, r.foto_sha256);
  if (!foto) return c.json({ errore: 'La copia preparata non c’è più: chiedi di nuovo il ripristino' }, 410);
  { const no = await fotoNonValida(db, acc.personaId, foto); if (no) return c.json({ errore: no }, 409); }
  const p = piano(foto, await fotoDiAdesso(db, acc.personaId), await proveDi(db, acc.personaId));
  const io = c.get('utente').id, ora = Date.now(), iso = (t: number) => new Date(t).toISOString();
  const ist: D1PreparedStatement[] = [db.prepare('PRAGMA defer_foreign_keys = on')];
  /* 1. ciò che va via o cambia: nel cestino, poi si toglie (il database toglie anche ciò che ne dipende) */
  for (const v of [...p.sparisce, ...p.cambia]) {
    const file = v.ora!.righe.filter((x) => x.t === 'allegati' && typeof x.r.chiave === 'string' && x.r.chiave).map((x) => String(x.r.chiave));
    ist.push(db.prepare(`INSERT INTO cestino (id, persona_id, tabella, riga_id, titolo, righe, file, tolto_da, tolto, scade) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(nuovoId('ce'), acc.personaId, v.t, v.id, `${v.titolo} (prima del ripristino)`.slice(0, 200), JSON.stringify([v.ora]), JSON.stringify(file), io, iso(ora), iso(ora + GIORNI_CESTINO * 86_400_000)),
      db.prepare(`DELETE FROM ${v.t} WHERE id = ? AND persona_id = ?`).bind(v.id, acc.personaId));
  }
  /* 2. ciò che torna com'era, senza inserire due volte la stessa riga */
  const messe = new Set<string>();
  for (const v of [...p.torna, ...p.cambia]) {
    for (const { t, r: riga } of v.prima!.righe) {
      const k = `${t}:${JSON.stringify(riga.id ?? riga)}`;
      if (messe.has(k)) continue;
      messe.add(k);
      const col = Object.keys(riga);
      ist.push(db.prepare(`INSERT OR IGNORE INTO ${t} (${col.join(', ')}) VALUES (${col.map(() => '?').join(', ')})`).bind(...col.map((x) => riga[x] ?? null)));
    }
    for (const n of v.prima!.nulli) ist.push(db.prepare(`UPDATE ${n.t} SET ${n.colonna} = ?1 WHERE id = ?2 AND ${n.colonna} IS NULL`).bind(n.valore, n.id));
  }
  ist.push(db.prepare("UPDATE ripristini SET stato = 'fatto', chiuso = ?, chiuso_da = ?, foto_chiave = NULL WHERE id = ? AND stato = 'pronto'").bind(iso(ora), io, r.id),
    voceRegistro(db, { utenteId: io, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'ripristini/' + r.id, dettaglio: { fase: 'fatto', giorno: r.giorno, torna: p.torna.length, sparisce: p.sparisce.length, cambia: p.cambia.length } }));
  try { await db.batch(ist); }
  catch (e) {
    await db.prepare("UPDATE ripristini SET stato = 'fallito', chiuso = ?, chiuso_da = ?, foto_chiave = NULL, nota = ? WHERE id = ?").bind(iso(Date.now()), io, 'Non riuscito: qualcosa a cui la scheda era legata non c’è più (per esempio un medico tolto). Niente è stato cambiato.', r.id).run();
    await c.env.FILES.delete(r.foto_chiave);
    console.error('ripristino non riuscito', r.id, e instanceof Error ? e.message.slice(0, 200) : '');
    return c.json({ errore: 'Non è stato possibile: qualcosa a cui la scheda era legata non c’è più. Niente è stato cambiato; l’assistenza è avvisata.' }, 409);
  }
  await c.env.FILES.delete(r.foto_chiave);
  await forseAvvisa(c, acc.personaId, acc.spazioId);
  await avvisa(c.env, acc.spazioId, io, true, 'Una scheda che segui è stata riportata indietro',
    'Una scheda che segui su Quadro Clinico è stata riportata com’era in un giorno passato. Ciò che c’era di più è nel cestino per 30 giorni: «Scheda» › «Tolti di recente».\n');
  return c.json({ fatto: true, torna: p.torna.length, sparisce: p.sparisce.length, cambia: p.cambia.length });
});

/* ================================================================== chi amministra (dentro il pannello) */
const mascherata = (e: string | null) => (e ? `${e.split('@')[0]!.slice(0, 8)}@…` : '—');
export function rotteRipristiniPannello(p: Hono<Contesto>) {
  p.get('/pannello/ripristini', async (c) => {
    const r = await c.env.DB.prepare(`SELECT ${RIGA} FROM ripristini r LEFT JOIN utenti u ON u.id = r.chiesto_da WHERE r.stato IN ('chiesto', 'pronto') OR r.chiuso > ? ORDER BY r.chiesto DESC LIMIT 30`)
      .bind(new Date(Date.now() - 7 * 86_400_000).toISOString()).all<RigaR>();
    return c.json(r.results.map((x) => ({ id: x.id, persona_id: x.persona_id, giorno: x.giorno, motivo: x.motivo, stato: x.stato, chiesto: x.chiesto, chiuso: x.chiuso, chi: mascherata(x.chi_email),
      riepilogo: x.riepilogo ? JSON.parse(x.riepilogo) as unknown : null,
      comando: `node scripts/ripristina-scheda.mjs --chiave chiave-privata.pem --richiesta ${x.id} --persona ${x.persona_id} --giorno ${x.giorno}` })));
  });

  /** Il file preparato dallo script: si controlla che sia quella scheda, si tiene in R2, si mostrano solo i conteggi. */
  p.post('/pannello/ripristini/:id/foto', bodyLimit({ maxSize: 20 * 1024 * 1024, onError: (c) => c.json({ errore: 'File troppo grande' }, 413) }), async (c) => {
    const db = c.env.DB;
    const r = await db.prepare(`SELECT ${RIGA}, r.foto_chiave FROM ripristini r LEFT JOIN utenti u ON u.id = r.chiesto_da WHERE r.id = ? AND r.stato IN ('chiesto', 'pronto')`).bind(c.req.param('id')).first<RigaR>();
    if (!r) return c.json(NON_TROVATO, 404);
    const d = Caricata.safeParse(await leggiJson(c.req.raw));
    if (!d.success) return c.json({ errore: 'Non è un file preparato da ripristina-scheda.mjs' }, 400);
    const f = d.data;
    if (f.ripristino !== r.id || f.persona_id !== r.persona_id || f.giorno !== r.giorno) return c.json({ errore: 'Il file è di un’altra richiesta, di un’altra scheda o di un altro giorno' }, 400);
    { const no = await fotoNonValida(db, r.persona_id, f.tabelle as Foto); if (no) return c.json({ errore: no }, 400); }
    const p0 = piano(f.tabelle as Foto, await fotoDiAdesso(db, r.persona_id), await proveDi(db, r.persona_id));
    const riepilogo = conteggi(p0);
    const chiave = `ripristini/${r.id}.json`, ora = new Date().toISOString();
    const testo = JSON.stringify({ tabelle: f.tabelle });
    await c.env.FILES.put(chiave, new TextEncoder().encode(testo), { httpMetadata: { contentType: 'application/json' } });
    const sp = await db.prepare('SELECT spazio_id FROM persone WHERE id = ?').bind(r.persona_id).first<{ spazio_id: string }>();
    await db.batch([
      db.prepare("UPDATE ripristini SET stato = 'pronto', foto_chiave = ?, foto_sha256 = ?, riepilogo = ?, preparato = ? WHERE id = ?").bind(chiave, await sha256(testo), JSON.stringify(riepilogo), ora, r.id),
      voceRegistro(db, { utenteId: c.get('utente').id, spazioId: sp?.spazio_id ?? null, personaId: r.persona_id, azione: 'modifica', risorsa: 'ripristini/' + r.id, dettaglio: { fase: 'preparato' } }),
    ]);
    if (r.chi_email && c.env.RESEND_API_KEY) await inviaEmail(c.env.RESEND_API_KEY, c.env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', {
      a: r.chi_email, oggetto: 'Quadro Clinico: il ripristino è pronto da confermare',
      testo: `Il ripristino che hai chiesto (com’era il ${r.giorno}) è pronto.\n\nApri la scheda in Quadro Clinico: vedrai cosa torna e cosa sparisce, e decidi tu se confermare. Finché non confermi, non cambia niente.\n\n— Quadro Clinico, supporto\n`,
    }, c.env.RISPONDI_A_EMAIL).catch(() => {});
    return c.json({ riepilogo, nomi: NOMI });
  });
}
