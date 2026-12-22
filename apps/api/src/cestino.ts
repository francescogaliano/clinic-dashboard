/*
 * Il cestino (doc 19, blocco 2 bis; mockup Del11, 14/12/2026).
 *
 * Ciò che si toglie da una scheda (un passo, un documento, una medicina, un impegno, una misura, una condizione)
 * resta 30 giorni e ogni responsabile lo rimette con un tocco. Così cancellare «pezzo per pezzo» non è un modo per
 * aggirare la conferma richiesta per eliminare una scheda intera.
 *
 * Come: prima di cancellare si copiano in `cestino.righe` la riga e tutte quelle che il database toglierebbe con lei
 * (ON DELETE CASCADE, seguendo la mappa FIGLI qui sotto, verificata contro lo schema in test/cestino.test.ts), e si
 * annotano i riferimenti che il database azzererebbe (ON DELETE SET NULL). I file restano in R2 fino alla scadenza.
 * Rimettere reinserisce le righe (vincoli rinviati alla fine della transazione) e ripristina i riferimenti, se nel
 * frattempo nessuno li ha cambiati. Se qualcosa a cui era legato non c'è più, non si rimette e lo si dice.
 * Oltre 10 cose tolte nello stesso giorno, gli altri responsabili ricevono un avviso (una volta al giorno).
 */
import { Hono, type Context } from 'hono';
import type { Contesto, Env } from './env';
import { richiediUtente } from './accesso';
import { nuovoId } from './cripto';
import { accessoPersona, NON_TROVATO, oggiRoma } from './comuni';
import { voceRegistro } from './registro';
import { togliCopieFile } from './copie';

export const GIORNI_CESTINO = 30;
export const SOGLIA_AVVISO = 10;
const GIORNO = 86_400_000;
const iso = (t: number) => new Date(t).toISOString();

export type Tabella = 'eventi' | 'allegati' | 'farmaci' | 'scadenze' | 'misure' | 'problemi' | 'terapie';
type Arco = [figlio: string, colonna: string, verso: string, azione: 'cascata' | 'null'];
/** Chi rimanda a chi (dallo schema, 0036). Se una migrazione aggiunge un riferimento, test/cestino.test.ts lo nota. */
export const FIGLI: Record<string, Arco[]> = {
  allegati: [["allegati", "sostituito_da", "id", "null"], ["passaggi", "allegato_id", "id", "null"], ["collegamenti", "a_allegato", "id", "cascata"], ["cartellina", "allegato_id", "id", "cascata"]],
  eventi: [["terapie", "origine_id", "id", "null"], ["terapia_sedute", "evento_id", "id", "null"], ["eventi", "scopo_disturbo", "id", "null"], ["eventi", "origine_id", "id", "null"], ["eventi", "percorso_id", "id", "null"], ["scadenze", "percorso_id", "id", "null"], ["eventi_medici", "evento_id", "id", "cascata"], ["domande", "risposta_in", "id", "null"], ["salvataggi", "evento_id", "id", "cascata"], ["eventi_aree", "evento_id", "id", "cascata"], ["eventi_collegati", "b", "id", "cascata"], ["eventi_collegati", "a", "id", "cascata"], ["misure", "evento_id", "id", "cascata"], ["scadenze", "origine_id", "id", "null"], ["scadenze", "evento_id", "id", "null"], ["farmaci", "font_id", "id", "null"], ["farmaci_fasi", "font_id", "id", "null"], ["problemi", "font_id", "id", "null"], ["allegati", "evento_id", "id", "cascata"], ["provenienze", "evento_id", "id", "cascata"], ["provenienze", "da_id", "id", "cascata"], ["nomi_percorso", "radice_id", "id", "cascata"], ["richieste_valori", "da_id", "id", "cascata"], ["richieste_valori", "evento_id", "id", "cascata"], ["collegamenti", "da_evento", "id", "cascata"], ["percorsi_conclusi", "radice_id", "id", "cascata"], ["unioni_percorso", "attacco_id", "id", "cascata"], ["unioni_percorso", "ramo_id", "id", "cascata"], ["unioni_percorso", "tronco_id", "id", "cascata"], ["esiti_evento", "evento_id", "id", "cascata"], ["problemi_eventi", "evento_id", "id", "cascata"], ["problemi_scartati", "evento_id", "id", "cascata"], ["percorsi_continui", "radice_id", "id", "cascata"], ["percorsi_riaperti", "radice_id", "id", "cascata"], ["cartellina", "evento_id", "id", "cascata"], ["assistenze", "oggetto_id", "id", "cascata"], ["assistenza_modifiche", "evento_id", "id", "cascata"], ["sintomo_medicine", "evento_id", "id", "cascata"], ["decorso", "evento_id", "id", "cascata"]],
  sintomo_medicine: [["decorso_prese", "uso_id", "id", "cascata"]],
  decorso: [["decorso_prese", "decorso_id", "id", "cascata"]],
  assistenze: [["assistenza_modifiche", "assistenza_id", "id", "cascata"]],
  farmaci: [["farmaci", "dopo_id", "id", "null"], ["farmaci_aree", "farmaco_id", "id", "cascata"], ["farmaci_fasi", "farmaco_id", "id", "cascata"], ["dosi_prese", "farmaco_id", "id", "cascata"], ["collegamenti", "a_farmaco", "id", "cascata"], ["problemi_scartati", "farmaco_id", "id", "cascata"], ["sintomo_medicine", "farmaco_id", "id", "cascata"], ["terapia_medicine", "farmaco_id", "id", "cascata"], ["terapia_scelte", "farmaco_id", "id", "cascata"]],
  problemi: [["farmaci", "problema_id", "id", "null"], ["problemi_eventi", "problema_id", "id", "cascata"], ["problemi_scartati", "problema_id", "id", "cascata"], ["problemi_volte", "problema_id", "id", "cascata"]],
  scadenze: [["scadenze", "per_id", "id", "null"], ["preparativi", "scadenza_id", "id", "cascata"], ["preparativi", "per_id", "id", "cascata"], ["domande", "scadenza_id", "id", "null"], ["scadenze_aree", "scadenza_id", "id", "cascata"], ["allegati", "scadenza_id", "id", "cascata"], ["passaggi", "scadenza_id", "id", "cascata"], ["provenienze", "scadenza_id", "id", "cascata"], ["collegamenti", "a_scadenza", "id", "cascata"], ["collegamenti", "da_scadenza", "id", "cascata"], ["cartellina", "scadenza_id", "id", "cascata"], ["terapia_sedute", "scadenza_id", "id", "null"], ["terapia_scelte", "scadenza_id", "id", "cascata"]],
  terapie: [["terapia_sedute", "terapia_id", "id", "cascata"], ["terapia_prima", "terapia_id", "id", "cascata"], ["terapia_medicine", "terapia_id", "id", "cascata"]],
  terapia_sedute: [["terapia_scelte", "seduta_id", "id", "cascata"]],
};

export type Riga = Record<string, unknown>;
export interface Copia {
  righe: { t: string; r: Riga }[];
  /* riferimenti azzerati: rimettendo, `colonna` torna `valore` sulla riga `id` (se vale ancora NULL o `sostituto`) */
  nulli: { t: string; colonna: string; id: string; valore: string; sostituto?: string | null }[];
  /* righe che l'API cambia di suo cancellando (es. l'impegno che il passo chiudeva): si rimettono com'erano */
  ritocchi: { t: string; id: string; campi: Riga }[];
  /* tolto perché unito a questo: le righe che erano sue adesso stanno lì, e rimettendo tornano */
  unitoA?: string;
}

/** Legge tutto ciò che la cancellazione toglierebbe o toccherebbe. Una sola andata al database. */
export async function copia(db: D1Database, tabella: Tabella, id: string): Promise<Copia> {
  type Nodo = { t: string; dove: string };
  const nodi: Nodo[] = [];
  const nulli: { t: string; colonna: string; dove: string }[] = [];
  const visita = (t: string, dove: string, prof: number) => {
    nodi.push({ t, dove });
    if (prof > 4) return;
    for (const [figlio, col, verso, az] of FIGLI[t] ?? []) {
      const sub = `${col} IN (SELECT ${verso} FROM ${t} WHERE ${dove})`;
      if (az === 'cascata') visita(figlio, sub, prof + 1);
      else nulli.push({ t: figlio, colonna: col, dove: sub });
    }
  };
  visita(tabella, `id = ?1`, 0);
  const extra = tabella === 'eventi' ? [
    db.prepare('SELECT id, fatto, fatto_il, evento_id FROM scadenze WHERE evento_id = ?1').bind(id),
    db.prepare('SELECT id, stato, fatto_il, automatico, allegato_id FROM passaggi WHERE scadenza_id IN (SELECT id FROM scadenze WHERE evento_id = ?1)').bind(id),
  ] : [];
  const ris = await db.batch([
    ...nodi.map((n) => db.prepare(`SELECT * FROM ${n.t} WHERE ${n.dove}`).bind(id)),
    ...nulli.map((n) => db.prepare(`SELECT id, ${n.colonna} AS v FROM ${n.t} WHERE ${n.dove}`).bind(id)),
    ...extra,
  ]);
  const visti = new Set<string>();
  const righe: Copia['righe'] = [];
  nodi.forEach((n, i) => {
    for (const r of ris[i]!.results as Riga[]) {
      const k = n.t + JSON.stringify(r);
      if (!visti.has(k)) { visti.add(k); righe.push({ t: n.t, r }); }
    }
  });
  const tolti = new Set(righe.map((x) => `${x.t}:${String(x.r.id ?? '')}`));
  const nul: Copia['nulli'] = [];
  nulli.forEach((n, i) => {
    for (const r of ris[nodi.length + i]!.results as { id: string; v: string }[]) {
      if (!tolti.has(`${n.t}:${r.id}`)) nul.push({ t: n.t, colonna: n.colonna, id: r.id, valore: r.v });
    }
  });
  const ritocchi: Copia['ritocchi'] = [];
  if (extra.length) {
    const base = nodi.length + nulli.length;
    for (const r of ris[base]!.results as Riga[]) ritocchi.push({ t: 'scadenze', id: String(r.id), campi: { fatto: r.fatto, fatto_il: r.fatto_il } });
    for (const r of ris[base + 1]!.results as Riga[]) ritocchi.push({ t: 'passaggi', id: String(r.id), campi: { stato: r.stato, fatto_il: r.fatto_il, automatico: r.automatico, allegato_id: r.allegato_id } });
  }
  return { righe, nulli: nul, ritocchi };
}

/**
 * Da chiamare PRIMA di cancellare: ritorna l'istruzione che mette la copia nel cestino (da mettere nello stesso
 * batch della cancellazione) e le chiavi dei file, che la rotta NON deve più togliere da R2.
 */
export async function nelCestino(c: Context<Contesto>, o: { personaId: string; tabella: Tabella; id: string; titolo: string; sostituto?: string | null; unitoA?: string;
  /** cose tolte insieme e che tornano insieme (le sedute in agenda di una terapia) */
  insieme?: [Tabella, string][] }) {
  const db = c.env.DB;
  const x = await copia(db, o.tabella, o.id);
  if (o.insieme?.length) {
    const viste = new Set(x.righe.map((r) => r.t + JSON.stringify(r.r)));
    for (const [t, id] of o.insieme) { const y = await copia(db, t, id);
      for (const r of y.righe) { const k = r.t + JSON.stringify(r.r); if (!viste.has(k)) { viste.add(k); x.righe.push(r); } }
      x.nulli.push(...y.nulli); }
    const tolti = new Set(x.righe.map((r) => `${r.t}:${String(r.r.id ?? '')}`));
    x.nulli = x.nulli.filter((n) => !tolti.has(`${n.t}:${n.id}`));
  }
  /* cancellando un passo, chi ne discendeva passa al passo prima: rimettendo, torna a lui se nessuno l'ha cambiato */
  if (o.sostituto !== undefined) for (const n of x.nulli) if (n.colonna === 'origine_id') n.sostituto = o.sostituto;
  if (o.unitoA) { x.unitoA = o.unitoA; for (const n of x.nulli) n.sostituto = o.unitoA; }
  const file = x.righe.filter((r) => r.t === 'allegati' && typeof r.r.chiave === 'string' && r.r.chiave).map((r) => String(r.r.chiave));
  const adesso = Date.now();
  const id = nuovoId('ce');
  return {
    id,
    istruzione: db.prepare(`INSERT INTO cestino (id, persona_id, tabella, riga_id, titolo, righe, file, tolto_da, tolto, scade)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, o.personaId, o.tabella, o.id, o.titolo.slice(0, 200),
      JSON.stringify([x]), JSON.stringify(file),
      c.get('utente').id, iso(adesso), iso(adesso + GIORNI_CESTINO * GIORNO)),
  };
}

/** Una fase di dosi tolta da una medicina che resta: nel cestino ci va solo lei. */
export async function faseNelCestino(c: Context<Contesto>, personaId: string, faseId: string) {
  const db = c.env.DB;
  const [f, d] = await db.batch([
    db.prepare('SELECT * FROM farmaci_fasi WHERE id = ?').bind(faseId),
    db.prepare('SELECT a.id, a.nome FROM farmaci a JOIN farmaci_fasi x ON x.farmaco_id = a.id WHERE x.id = ?').bind(faseId),
  ]);
  const riga = f!.results[0] as Riga, farmaco = d!.results[0] as { id: string; nome: string };
  const adesso = Date.now(), id = nuovoId('ce'), copiaFase: Copia = { righe: [{ t: 'farmaci_fasi', r: riga }], nulli: [], ritocchi: [] };
  return { id, istruzione: db.prepare(`INSERT INTO cestino (id, persona_id, tabella, riga_id, titolo, righe, file, tolto_da, tolto, scade) VALUES (?, ?, 'farmaci', ?, ?, ?, '[]', ?, ?, ?)`)
    .bind(id, personaId, farmaco.id, `${farmaco.nome} · un periodo di dosi`.slice(0, 200), JSON.stringify([copiaFase]), c.get('utente').id, iso(adesso), iso(adesso + GIORNI_CESTINO * GIORNO)) };
}

/** Dopo la cancellazione: se oggi da questa scheda sono state tolte più di 10 cose, avvisa gli altri responsabili. */
export async function forseAvvisa(c: Context<Contesto>, personaId: string, spazioId: string) {
  const db = c.env.DB;
  const oggi = oggiRoma();
  const n = (await db.prepare('SELECT COUNT(*) AS n FROM cestino WHERE persona_id = ? AND tolto >= ?').bind(personaId, iso(Date.now() - GIORNO)).first<{ n: number }>())?.n ?? 0;
  if (n <= SOGLIA_AVVISO) return;
  const nuovo = await db.prepare('INSERT INTO avvisi_cestino (persona_id, giorno) VALUES (?, ?) ON CONFLICT DO NOTHING').bind(personaId, oggi).run();
  if (!nuovo.meta.changes) return;
  const { avvisa } = await import('./decisioni');
  await avvisa(c.env, spazioId, c.get('utente').id, true, 'Molte cose tolte da una scheda che segui',
    'Oggi da una scheda che segui su Quadro Clinico sono state tolte molte cose. Restano nel cestino per 30 giorni e si possono rimettere: ' +
    'apri la scheda, «Scheda» › «Tolti di recente».\n');
}

/** Il lavoro programmato: ciò che è scaduto se ne va davvero, file compresi. Pochi per volta. */
export async function svuotaCestino(env: Env, ora = Date.now(), max = 20): Promise<number> {
  const db = env.DB;
  const r = (await db.prepare('SELECT id, file FROM cestino WHERE rimesso IS NULL AND scade <= ? AND persona_id NOT IN (SELECT persona_id FROM sospensioni WHERE chiusa IS NULL) LIMIT ?').bind(iso(ora), max).all<{ id: string; file: string }>()).results;
  for (const x of r) {
    const chiavi = (JSON.parse(x.file) as string[]);
    /* un file che nel frattempo è tornato in uso (rimesso da un'altra copia) non si tocca */
    const libere: string[] = [];
    for (const k of chiavi) if (!(await db.prepare('SELECT 1 FROM allegati WHERE chiave = ?').bind(k).first())) libere.push(k);
    if (libere.length) { await env.FILES.delete(libere); await togliCopieFile(env, libere); }
    await db.prepare('DELETE FROM cestino WHERE id = ?').bind(x.id).run();
  }
  /* le copie già rimesse non servono più dopo 30 giorni */
  await db.prepare('DELETE FROM cestino WHERE rimesso IS NOT NULL AND rimesso <= ?').bind(iso(ora - GIORNI_CESTINO * GIORNO)).run();
  return r.length;
}

export const cestino = new Hono<Contesto>();
for (const p of ['/persone/:id/cestino', '/cestino/*']) cestino.use(p, richiediUtente);

cestino.get('/persone/:id/cestino', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const r = (await c.env.DB.prepare(`SELECT x.id, x.tabella, x.titolo, x.tolto, x.scade, u.nome AS tolto_nome, x.tolto_da
    FROM cestino x LEFT JOIN utenti u ON u.id = x.tolto_da WHERE x.persona_id = ? AND x.rimesso IS NULL AND x.scade > ? ORDER BY x.tolto DESC`)
    .bind(acc.personaId, iso(Date.now())).all<{ id: string; tabella: Tabella; titolo: string; tolto: string; scade: string; tolto_nome: string | null; tolto_da: string }>()).results;
  const io = c.get('utente').id;
  return c.json(r.map((x) => ({ id: x.id, tabella: x.tabella, titolo: x.titolo, tolto: x.tolto, scade: x.scade, tolto_nome: x.tolto_da === io ? 'tu' : (x.tolto_nome || 'qualcuno') })));
});

cestino.post('/cestino/:id/rimetti', async (c) => {
  const db = c.env.DB;
  const x = await db.prepare('SELECT * FROM cestino WHERE id = ?').bind(c.req.param('id')).first<{ id: string; persona_id: string; tabella: Tabella; riga_id: string; righe: string; rimesso: string | null; scade: string }>();
  if (!x) return c.json(NON_TROVATO, 404);
  const acc = await accessoPersona(c, x.persona_id, 'scrivere');
  if (acc instanceof Response) return acc;
  if (x.rimesso) return c.json({ errore: 'È già stato rimesso' }, 409);
  if (Date.parse(x.scade) <= Date.now()) return c.json({ errore: 'Sono passati 30 giorni: non si può più rimettere' }, 410);
  const [copiaSalvata] = JSON.parse(x.righe) as Copia[];
  const ist: D1PreparedStatement[] = [db.prepare('PRAGMA defer_foreign_keys = on')];
  for (const { t, r } of copiaSalvata!.righe) {
    const col = Object.keys(r);
    /* ciò che era passato all'altro con l'unione esiste ancora: si riattacca, senza toccare quello che ci si è scritto dopo */
    if (copiaSalvata!.unitoA) {
      const verso = col.filter((k) => r[k] === x.riga_id && k !== 'id');
      ist.push(db.prepare(`INSERT INTO ${t} (${col.join(', ')}) VALUES (${col.map(() => '?').join(', ')}) ${col.includes('id') && verso.length
        ? `ON CONFLICT (id) DO UPDATE SET ${verso.map((k) => `${k} = excluded.${k}`).join(', ')}` : 'ON CONFLICT DO NOTHING'}`).bind(...col.map((k) => r[k] ?? null)));
      continue;
    }
    ist.push(db.prepare(`INSERT INTO ${t} (${col.join(', ')}) VALUES (${col.map(() => '?').join(', ')})`).bind(...col.map((k) => r[k] ?? null)));
  }
  for (const n of copiaSalvata!.nulli) {
    ist.push(db.prepare(`UPDATE ${n.t} SET ${n.colonna} = ?1 WHERE id = ?2 AND (${n.colonna} IS NULL OR ${n.colonna} = ?3)`).bind(n.valore, n.id, n.sostituto ?? null));
  }
  for (const r of copiaSalvata!.ritocchi) {
    const k = Object.keys(r.campi);
    ist.push(db.prepare(`UPDATE ${r.t} SET ${k.map((x, i) => `${x} = ?${i + 2}`).join(', ')} WHERE id = ?1`).bind(r.id, ...k.map((x) => r.campi[x] ?? null)));
  }
  const io = c.get('utente').id;
  ist.push(db.prepare('UPDATE cestino SET rimesso = ?, rimesso_da = ? WHERE id = ? AND rimesso IS NULL').bind(iso(Date.now()), io, x.id));
  ist.push(voceRegistro(db, { utenteId: io, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: `${x.tabella}/${x.riga_id}`, dettaglio: { fase: 'rimesso_dal_cestino' } }));
  try { await db.batch(ist); }
  catch { return c.json({ errore: 'Non si può rimettere: nel frattempo è cambiato qualcosa a cui era legato (o c’è già di nuovo)' }, 409); }
  return c.json({ rimesso: true, tabella: x.tabella, id: x.riga_id });
});
