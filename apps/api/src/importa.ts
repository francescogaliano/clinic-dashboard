/*
 * Import dalla vecchia app (file «Esporta tutto (JSON)», schema v12-v17).
 *
 * Si importa SOLO in una persona appena creata e ancora vuota: la base giuridica e il consenso
 * sono già registrati dalla creazione, e non si rischia di mescolare due storie.
 *
 * Il file passa da packages/import-legacy/mappa.js (lo stesso traduttore provato con
 * l'andata e ritorno) e tutto si scrive in UNA transazione: o entra tutto o niente.
 * Gli id della vecchia app vengono sostituiti da id nuovi: sono chiavi globali del database
 * e due import dello stesso file (o di due file con id uguali) non devono scontrarsi.
 * Ogni riferimento punta così per costruzione a dati della STESSA persona.
 *
 * I file restano su Google Drive: si recuperano dopo, uno per volta (POST /allegati/:id/da-drive),
 * perché ogni file è una richiesta a sé e un errore su un file non deve bloccare il resto.
 */
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { AREE_BASE, leggiCodiceFiscale, MAX_BYTE_ALLEGATO } from '@quadro/shared';
import { CAMPI_NOTI, inRighe, type Riga, type Righe } from '../../../packages/import-legacy/mappa.js';
import { copiaFile, togliCopieFile } from './copie';
import type { Contesto, Env } from './env';
import { richiediUtente } from './accesso';
import { NON_TROVATO, accessoPersona, oggiRoma } from './comuni';
import { nuovoId } from './cripto';
import { medicoDiBaseInRubrica } from './medicobase';
import { E_DI_PROVA, inProva } from './prova';
import { voceRegistro, registra } from './registro';
import { TIPI_AMMESSI, sha256Byte, spazioFinito, tipoDaiByte } from './eventi';

export const importa = new Hono<Contesto>();
for (const p of ['/persone/:id/importa', '/persone/:id/file-su-drive', '/allegati/:id/da-drive']) importa.use(p, richiediUtente);

export const MAX_IMPORT = 25 * 1024 * 1024;
export const MAX_RIGHE_IMPORT = 20_000;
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


type Leg = Record<string, unknown>;
const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const lista = (v: unknown): Leg[] => (Array.isArray(v) ? (v as Leg[]) : []);

/**
 * Prima della traduzione: il file della vecchia app può avere nomi che non tornano (un sinonimo o una
 * misura che punta a un parametro rinominato, una dose di una medicina tolta). La vecchia app li tollerava;
 * mappa.js invece si ferma. Qui si sistemano senza perdere dati e si dice cosa è stato fatto:
 * - stesso nome a meno di maiuscole e spazi (e un solo candidato): si aggancia;
 * - misura senza parametro: il parametro si crea (un valore non si butta mai);
 * - sinonimo, riga di modello d'esame, monitoraggio o dose senza destinatario: si tolgono e si contano.
 * I campi che Quadro non conosce bloccano l'import, ma si elencano TUTTI in una volta.
 */
export function ripulisci(f: Leg): string[] {
  const avvisi: string[] = [];
  for (const [k, v] of Object.entries(f)) if (Array.isArray(v) && v.length > MAX_RIGHE_IMPORT) throw new Error(`Troppe righe in «${k}» (${v.length}): al massimo ${MAX_RIGHE_IMPORT}`);
  // campi sconosciuti, tutti insieme
  const ignoti = new Map<string, number>();
  const guarda = (tipo: string, o: unknown, dove: string) => {
    if (!o || typeof o !== 'object') return;
    for (const k of Object.keys(o)) if (!CAMPI_NOTI[tipo]!.includes(k)) ignoti.set(`${dove}.${k}`, (ignoti.get(`${dove}.${k}`) ?? 0) + 1);
  };
  guarda('radice', f, 'file'); guarda('profilo', f.profilo, 'profilo');
  for (const [k, tipo] of [['aree', 'aree'], ['medici', 'medici'], ['analiti', 'analiti'], ['pannelli', 'pannelli'], ['eventi', 'eventi'], ['misure', 'misure'],
    ['scadenze', 'scadenze'], ['farmaci', 'farmaci'], ['problemi', 'problemi'], ['presidi', 'presidi'], ['monitoraggi', 'monitoraggi']] as const) {
    for (const o of lista(f[k])) {
      guarda(tipo, o, k);
      if (k === 'eventi' || k === 'scadenze') for (const a of lista(o.allegati)) guarda('allegati', a, k + '.allegati');
      if (k === 'farmaci') for (const fa of lista(o.fasi)) guarda('fasi', fa, 'farmaci.fasi');
    }
  }
  if (ignoti.size) {
    throw new Error('Nel file ci sono campi che Quadro non conosce ancora: ' + [...ignoti].map(([k, n]) => `${k} (${n})`).join(', ')
      + ". Niente è stato scritto: vanno aggiunti prima di importare");
  }

  // parametri: nomi duplicati (la vecchia app usava il primo)
  const analiti = lista(f.analiti);
  const visti = new Set<string>();
  const doppi = analiti.filter((a) => { const n = String(a.n); if (visti.has(n)) return true; visti.add(n); return false; });
  if (doppi.length) {
    f.analiti = analiti.filter((a) => !doppi.includes(a));
    avvisi.push(`${doppi.length} ${doppi.length === 1 ? 'parametro definito due volte' : 'parametri definiti due volte'}: tenuta la prima definizione (${doppi.map((a) => a.n).join(', ')})`);
  }
  const risolutore = (nomi: string[]) => {
    const esatti = new Set(nomi);
    const perNorm = new Map<string, string[]>();
    for (const n of nomi) { const k = norm(n), gia = perNorm.get(k); if (gia) gia.push(n); else perNorm.set(k, [n]); }
    return (n: unknown): string | null => {
      if (esatti.has(String(n))) return String(n);
      const c = perNorm.get(norm(n));
      return c && c.length === 1 ? c[0]! : null;
    };
  };
  /* un nome nuovo si aggiunge alle mappe: rifarle per ognuno costerebbe il quadrato dei nomi */
  const nomiAn = new Set(lista(f.analiti).map((a) => String(a.n)));
  const perNormAn = new Map<string, string[]>();
  const conosci = (n: string) => { nomiAn.add(n); const k = norm(n), gia = perNormAn.get(k); if (gia) gia.push(n); else perNormAn.set(k, [n]); };
  for (const n of [...nomiAn]) conosci(n);
  const trova = (n: unknown): string | null => {
    if (nomiAn.has(String(n))) return String(n);
    const c = perNormAn.get(norm(n));
    return c && c.length === 1 ? c[0]! : null;
  };

  // misure: mai perse; se il parametro non c'è si crea
  const creati = new Set<string>();
  for (const m of lista(f.misure)) {
    const r = trova(m.analita);
    if (r) { m.analita = r; continue; }
    const nome = String(m.analita ?? '').trim() || 'Parametro senza nome';
    if (!creati.has(nome)) {
      creati.add(nome);
      (f.analiti as Leg[]).push({ n: nome, area: 'generale', tipo: typeof m.valore === 'number' ? 'numero' : 'testo', um: m.um ?? '' });
      conosci(nome);
    }
    m.analita = trova(nome) ?? nome;
  }
  if (creati.size) avvisi.push(`${creati.size} ${creati.size === 1 ? 'parametro creato' : 'parametri creati'} perché dei valori puntavano a un nome che non c'era più: ${[...creati].join(', ')} (area «generale», da sistemare)`);

  const conta: Record<string, number> = {};
  const via = (cosa: string) => { conta[cosa] = (conta[cosa] ?? 0) + 1; };
  // sinonimi
  if (f.alias && typeof f.alias === 'object') {
    const al = f.alias as Record<string, unknown>;
    for (const [k, v] of Object.entries(al)) { const r = trova(v); if (r) al[k] = r; else { delete al[k]; via('sinonimi'); } }
  }
  // righe dei modelli d'esame
  for (const p of lista(f.pannelli)) {
    p.righe = lista(p.righe).filter((r) => { const x = trova(r.analita); if (x) { r.analita = x; return true; } via("righe di modelli d'esame"); return false; });
  }
  // monitoraggi
  f.monitoraggi = lista(f.monitoraggi).filter((m) => { const x = trova(m.analita); if (x) { m.analita = x; return true; } via('monitoraggi'); return false; });
  // dosi registrate: la chiave è «giorno|nome medicina|orario»
  if (f.log && typeof f.log === 'object') {
    const trovaF = risolutore(lista(f.farmaci).map((x) => String(x.n)));
    const nuovo: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(f.log as Record<string, unknown>)) {
      const [g, nome, ...resto] = k.split('|');
      const x = trovaF(nome);
      if (x) nuovo[[g, x, ...resto].join('|')] = v; else via('dosi segnate di medicine non più presenti');
    }
    f.log = nuovo;
  }
  for (const [cosa, n] of Object.entries(conta)) avvisi.push(`${n} ${cosa} ${n === 1 ? 'puntava' : 'puntavano'} a un parametro o a una medicina che non c'è più: ${n === 1 ? 'tolto' : 'tolti'}`);
  return avvisi;
}

export interface Preparato { righe: Righe; avvisi: string[]; differiti: { tabella: string; col: string; id: string; valore: string }[] }

/**
 * Traduce il file della vecchia app nelle righe da scrivere per la persona `personaId`,
 * con id nuovi e riferimenti tutti interni. Funzione pura: si prova senza database.
 */
export function prepara(file: unknown, personaId: string, spazioId: string, ora: string): Preparato {
  const avvisi: string[] = file && typeof file === 'object' ? ripulisci(file as Leg) : [];
  const R = inRighe(file, personaId, { spazioId, ora });
  const nuovi: Record<string, Map<string, string>> = {};

  // 1. id nuovi per ogni tabella che ne ha uno; un id ripetuto renderebbe ambigui i riferimenti
  for (const [t, pref] of Object.entries(PREFISSO)) {
    const m = new Map<string, string>();
    for (const r of R[t] ?? []) {
      const vecchio = r.id;
      const nuovo = nuovoId(pref);
      if (typeof vecchio === 'string' && vecchio !== '') {
        if (m.has(vecchio) && t !== 'misure') throw new Error(`Nel file ci sono due ${t} con lo stesso id (${vecchio}): il file è danneggiato`);
        m.set(vecchio, nuovo);
      }
      r.id = nuovo;
    }
    nuovi[t] = m;
  }

  // 2. aree: quelle del file, più quelle usate ma non elencate (dalle aree di partenza, o col loro id come nome)
  const aree = new Map<string, Riga>();
  for (const a of R.aree ?? []) aree.set(String(a.id), a);
  if (aree.size === 0) AREE_BASE.forEach((a, i) => aree.set(a.id, { persona_id: personaId, id: a.id, nome: a.nome, colore: a.colore, gruppo: a.gruppo, ordine: i }));
  for (const [t, { col, obbligatoria }] of Object.entries(COLONNE_AREA)) {
    for (const r of R[t] ?? []) {
      if (r[col] === null || r[col] === undefined || r[col] === '') { if (obbligatoria) r[col] = 'generale'; else continue; }
      const id = String(r[col]);
      if (!aree.has(id)) {
        // «multi» nella vecchia app era la voce «Multidisciplinare / Esami generali», non un'area mancante
        const base = id === 'multi' ? { nome: 'Multidisciplinare / Esami generali', colore: '#64748b', gruppo: 'trasversale' as const } : AREE_BASE.find((a) => a.id === id);
        aree.set(id, { persona_id: personaId, id, nome: base?.nome ?? id, colore: base?.colore ?? '#64748b', gruppo: base?.gruppo ?? 'corpo', ordine: aree.size });
        if (!base) avvisi.push(`Area «${id}» usata ma non definita nel file: creata con questo nome, rinominala da «gestisci aree»`);
      }
    }
  }
  R.aree = [...aree.values()];

  // 3. riferimenti: si traducono negli id nuovi; quelli verso dati che non esistono più si tolgono (e si dice)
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
    avvisi.push(`${n} ${n === 1 ? 'riferimento' : 'riferimenti'} in «${t}» ${n === 1 ? 'puntava' : 'puntavano'} a dati che non esistono più nel file: ${n === 1 ? 'tolto' : 'tolti'}`);
  }
  // collegamenti fra eventi: (a, b) con a < b, senza doppioni dopo la traduzione
  const coppie = new Set<string>();
  R.eventi_collegati = (R.eventi_collegati ?? []).flatMap((r) => {
    const [a, b] = [String(r.a), String(r.b)].sort();
    if (a === b || coppie.has(a + '|' + b)) return [];
    coppie.add(a + '|' + b);
    return [{ a: a!, b: b! }];
  });

  // 4. un evento può nascere da un evento scritto dopo (e un impegno preparare un impegno scritto dopo):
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
  /* una cosa «fatta» con una data che deve ancora venire: si importa com'è, ma si dice (poi in Oggi
     c'è l'elenco per sistemarle, una per una) */
  const oggi = oggiRoma();
  const futuri = (R.eventi ?? []).filter((e) => typeof e.data === 'string' && e.data > oggi).length;
  if (futuri) avvisi.push(`${futuri} ${futuri === 1 ? 'visita o esame segnato fatto ha' : 'visite o esami segnati fatti hanno'} una data nel futuro: li trovi in «Oggi», da sistemare (spostarli in agenda o correggere la data)`);
  return { righe: R, avvisi, differiti };
}

/* ------------------------------------------------------------------------- */

importa.post('/persone/:id/importa', limiteImport, async (c) => {
  const personaId = c.req.param('id');
  const acc = await accessoPersona(c, personaId, 'gestire');
  if (acc instanceof Response) return acc;
  const db = c.env.DB;
  if (await inProva(db, acc.spazioId)) return c.json(E_DI_PROVA, 409);

  const conti = await db.batch(DATI.map((t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE persona_id = ?`).bind(personaId)));
  if (conti.some((r) => ((r.results[0] as { n: number } | undefined)?.n ?? 0) > 0)) {
    return c.json({ errore: "Questa persona ha già dei dati: l'import si fa su una persona appena creata" }, 409);
  }

  let file: unknown;
  try { file = JSON.parse(await c.req.text()); } catch { return c.json({ errore: 'Il file non è un JSON valido' }, 400); }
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
  /* chi è la persona l'ha già detto chi ha creato la scheda: dal file si prende solo quello che manca, e solo se torna */
  const oggiE = (await db.prepare('SELECT nato, codice_fiscale FROM persone WHERE id = ?').bind(personaId).first<{ nato: string | null; codice_fiscale: string }>())!;
  const cfFile = leggiCodiceFiscale(String(profilo.codice_fiscale ?? ''));
  const natoFile = typeof profilo.nato === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(profilo.nato) && profilo.nato <= oggiRoma() ? profilo.nato : null;
  const cf = oggiE.codice_fiscale || (cfFile && (!oggiE.nato || cfFile.nato === oggiE.nato) ? cfFile.cf : '');
  const nato = oggiE.nato ?? (cf ? leggiCodiceFiscale(cf)!.nato : natoFile);
  if ((cfFile && cfFile.cf !== cf) || (natoFile && natoFile !== nato)) p.avvisi.push('Nel file la data di nascita o il codice fiscale sono diversi da quelli della scheda: tenuti quelli della scheda');

  const ist: D1PreparedStatement[] = [
    db.prepare('DELETE FROM aree WHERE persona_id = ?').bind(personaId), // le aree di partenza lasciano il posto a quelle del file
    db.prepare('DELETE FROM contatti_emergenza WHERE persona_id = ?').bind(personaId),
    // il profilo si aggiorna; base giuridica, consenso e spazio restano quelli della creazione
    db.prepare(
      `UPDATE persone SET nome = COALESCE(NULLIF(?, ''), nome), cognome = COALESCE(NULLIF(?, ''), cognome), nato = ?,
         codice_fiscale = ?, gruppo_sanguigno = ?, allergie = ?, indirizzo = ?, telefono = ?, contatti = ?, riassunto = ?, riassunto_paziente = ?,
         mdb_nome = ?, mdb_indirizzo = ?, mdb_telefono = ?, mdb_cellulare = ?, schema_app = ?, modificato = ? WHERE id = ?`,
    ).bind(profilo.nome ?? '', profilo.cognome ?? '', nato, cf, profilo.gruppo_sanguigno ?? '', profilo.allergie ?? '',
      profilo.indirizzo ?? '', profilo.telefono ?? '', profilo.contatti ?? '', profilo.riassunto ?? '', profilo.riassunto_paziente ?? '',
      profilo.mdb_nome ?? '', profilo.mdb_indirizzo ?? '', profilo.mdb_telefono ?? '', profilo.mdb_cellulare ?? '', profilo.schema_app ?? null, ora, personaId),
  ];
  for (const t of ORDINE) {
    for (const r of R[t] ?? []) {
      const k = Object.keys(r); // nomi di colonna scritti da mappa.js, non dal file: i valori passano solo come parametri
      ist.push(db.prepare(`INSERT INTO ${t} (${k.join(', ')}) VALUES (${k.map(() => '?').join(', ')})`).bind(...k.map((x) => r[x] ?? null)));
    }
  }
  ist.push(...medicoDiBaseInRubrica(db, personaId, nuovoId('med')));
  for (const d of p.differiti) ist.push(db.prepare(`UPDATE ${d.tabella} SET ${d.col} = ? WHERE id = ?`).bind(d.valore, d.id));
  const conteggi = Object.fromEntries(ORDINE.map((t) => [t, R[t]?.length ?? 0]).filter(([, n]) => (n as number) > 0)) as Record<string, number>;
  ist.push(voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId, azione: 'creazione', risorsa: `persone/${personaId}/importa`,
    dettaglio: { eventi: conteggi.eventi ?? 0, misure: conteggi.misure ?? 0, allegati: conteggi.allegati ?? 0, avvisi: p.avvisi.length } }));

  try {
    await db.batch(ist); // una transazione: se una riga viola un vincolo non si scrive niente
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // il messaggio del vincolo dice quale campo non va (mai il contenuto: i valori sono parametri)
    return c.json({ errore: `Import annullato, niente è stato scritto: ${msg.replace(/^D1_ERROR:\s*/, '')}` }, 422);
  }

  // si restituisce cio' che è stato SALVATO, contato nel database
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

/** Il corpo di una risposta, fermandosi se supera il massimo: la dimensione dichiarata può mancare o non essere vera. */
async function leggiAlMassimo(r: Response, max: number): Promise<ArrayBuffer | null> {
  if (!r.body) return new ArrayBuffer(0);
  const lettore = r.body.getReader(), parti: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await lettore.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { await lettore.cancel(); return null; }
    parti.push(value);
  }
  const out = new Uint8Array(n);
  let i = 0;
  for (const x of parti) { out.set(x, i); i += x.byteLength; }
  return out.buffer;
}

async function togliSeNessuno(env: Env, id: string, chiave: string) {
  if (await env.DB.prepare('SELECT 1 FROM allegati WHERE id = ? AND chiave = ?').bind(id, chiave).first()) return;
  await env.FILES.delete(chiave);
  await togliCopieFile(env, [chiave]);
}

async function daDrive(c: Context<Contesto>, id: string) {
  const riga = await c.env.DB.prepare('SELECT persona_id, chiave, drive_url, nome_file FROM allegati WHERE id = ?')
    .bind(id).first<{ persona_id: string; chiave: string | null; drive_url: string; nome_file: string }>();
  if (!riga) return c.json(NON_TROVATO, 404);
  const acc = await accessoPersona(c, riga.persona_id, 'scrivere');
  if (acc instanceof Response) return acc;
  if (riga.chiave) return c.json({ errore: "Il file è già nell'archivio" }, 409);
  const fid = idDrive(riga.drive_url ?? '');
  if (!fid) return c.json({ errore: 'Nessun link di Google Drive valido per questo documento' }, 400);

  // l'indirizzo lo costruisce il server dall'id: non si scarica mai da un indirizzo scritto nel file
  let risp: Response;
  try {
    risp = await fetch(`https://drive.usercontent.google.com/download?id=${fid}&export=download&confirm=t`, { redirect: 'follow' });
  } catch {
    return c.json({ errore: 'Google Drive non risponde: riprova più tardi' }, 502);
  }
  const dichiarati = Number(risp.headers.get('content-length') ?? 0);
  if (!risp.ok || dichiarati > MAX_BYTE_ALLEGATO) {
    return c.json({ errore: risp.ok ? 'File troppo grande (massimo 25 MB)' : 'Drive non ha dato il file (forse non è più condiviso): caricalo a mano' }, 422);
  }
  const dati = await leggiAlMassimo(risp, MAX_BYTE_ALLEGATO);
  if (!dati || dati.byteLength === 0) return c.json({ errore: 'File vuoto o troppo grande' }, 422);
  if (await spazioFinito(c.env.DB, acc.personaId, dati.byteLength)) return c.json({ errore: 'Questa scheda ha finito lo spazio per i documenti' }, 413);
  const byte = new Uint8Array(dati);
  const tipo = tipoDaiByte(byte, riga.nome_file);
  if (!tipo) {
    // Drive risponde con una pagina HTML se il file non è pubblico: non è un referto
    const pagina = /^\s*<(!doctype|html)/i.test(new TextDecoder().decode(byte.subarray(0, 64)));
    return c.json({ errore: pagina ? 'Drive non ha dato il file (forse non è più condiviso): aprilo da Drive e caricalo a mano'
      : `Il file è arrivato, ma è di un tipo che Quadro non archivia (si accettano ${TIPI_AMMESSI})` }, 422);
  }

  const impronta = await sha256Byte(dati);
  const chiave = `persone/${acc.personaId}/allegati/${id}.${tipo.ext}`;
  await c.env.FILES.put(chiave, dati, { httpMetadata: { contentType: tipo.mime }, customMetadata: { sha256: impronta }, sha256: impronta });
  await copiaFile(c.env, chiave, dati);
  try {
    const [agg] = await c.env.DB.batch([
      c.env.DB.prepare('UPDATE allegati SET chiave = ?, mime = ?, byte = ?, sha256 = ?, caricato = COALESCE(caricato, ?) WHERE id = ? AND chiave IS NULL')
        .bind(chiave, tipo.mime, dati.byteLength, impronta, new Date().toISOString(), id),
      voceRegistro(c.env.DB, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'allegati/' + id, dettaglio: { da: 'drive', byte: dati.byteLength } }),
    ]);
    /* due richieste insieme: chi arriva secondo toglie il file solo se non è quello buono dell'altra */
    if (!agg!.meta.changes) { await togliSeNessuno(c.env, id, chiave); return c.json({ errore: "Il file è già nell'archivio" }, 409); }
  } catch (e) {
    await togliSeNessuno(c.env, id, chiave); // niente file senza riga nel database
    throw e;
  }
  return c.json({ id, byte: dati.byteLength, mime: tipo.mime, sha256: impronta });
}
importa.post('/allegati/:id/da-drive', (c) => daDrive(c, c.req.param('id')));
