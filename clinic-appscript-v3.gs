/**
 * Clinical — Storage endpoint (generico)
 *
 * Scheda `store`  : non più usata per il KV (dati su Drive, senza limite celle).
 * Schede display  : tabelle leggibili, costruite da ciò che il client dichiara.
 *
 * Lo script non conosce la struttura dei dati: la riceve.
 * Non va aggiornato quando aggiungi strumenti nuovi.
 *
 * v2 — KV storage su Google Drive (nessun limite 50k chars/cella Sheets)
 * v3 — nuova azione `analizzaParametri`: revisione clinica dell'anagrafica
 *      parametri (fusioni, unità, intervalli, nomi canonici)
 *    — nuova azione `getAll`: i tre chunk in una sola chiamata, per non
 *      sommare tre volte la latenza al caricamento iniziale
 *    — modello Gemini in una sola costante (GEMINI_MODEL)
 *    — chiamate Gemini con ritentativo automatico sulla quota al minuto
 *      del piano gratuito (429) e sul sovraccarico temporaneo (503)
 *    — lavori asincroni: le chiamate lunghe girano in un trigger, perché il
 *      browser non riceve risposte che arrivino dopo ~18s (redirect 404)
 */

const TOKEN = '__SCRIPT_TOKEN__';
const STORE = 'store';
const RISERVATE = ['store'];
const DRIVE_ROOT_FOLDER = 'QuadroClinico';

/* Modello Gemini — unico punto da cambiare quando Google ne dismette uno.
   Se una chiamata risponde "no longer available to new users", aggiorna qui. */
const GEMINI_MODEL = 'gemini-3.6-flash';
function _geminiUrl(apiKey) {
  return 'https://generativelanguage.googleapis.com/v1beta/models/' +
    GEMINI_MODEL + ':generateContent?key=' + apiKey;
}

/* Chiamata a Gemini con ritentativo sulla quota.
   Il piano gratuito limita le richieste al minuto: superato il tetto l'API
   risponde 429 indicando essa stessa quanto attendere ("Please retry in
   17.8s"). Poiché qui siamo dentro un trigger, che ha 6 minuti di tempo,
   aspettare e riprovare è gratis — l'utente è già in attesa.
   Stessa cosa per il 503 "high demand", che è transitorio. */
function _geminiChiama(apiKey, payload) {
  const MAX = 3;
  let ultimo = null;
  for (let tentativo = 1; tentativo <= MAX; tentativo++) {
    const resp = UrlFetchApp.fetch(_geminiUrl(apiKey), {
      method: 'post', contentType: 'application/json',
      muteHttpExceptions: true, payload: JSON.stringify(payload)
    });
    const codice = resp.getResponseCode();
    let result;
    try { result = JSON.parse(resp.getContentText()); }
    catch (e) { return { error: { message: 'risposta non leggibile (HTTP ' + codice + ')' } }; }

    if (!result.error) return result;
    ultimo = result;
    const msg = String(result.error.message || '');
    const ritentabile = codice === 429 || codice === 503 ||
      /quota|rate limit|high demand|overloaded|try again/i.test(msg);
    if (!ritentabile || tentativo === MAX) break;

    /* l'API suggerisce l'attesa: la si rispetta, con un margine */
    const m = msg.match(/retry in ([\d.]+)\s*s/i);
    const attesa = m ? Math.min(Math.ceil(parseFloat(m[1])) + 2, 60) : 20 * tentativo;
    Logger.log('Gemini ' + codice + ' (tentativo ' + tentativo + '/' + MAX +
      '): attendo ' + attesa + 's — ' + msg.slice(0, 120));
    Utilities.sleep(attesa * 1000);
  }
  return ultimo || { error: { message: 'nessuna risposta' } };
}

function _ss() { return SpreadsheetApp.getActiveSpreadsheet(); }

// ══════════════════════════════════════════════════════════════════
// KV STORAGE SU DRIVE  (sostituisce le celle della scheda store)
// ══════════════════════════════════════════════════════════════════

function _kvFolder() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('KV_FOLDER_ID');
  if (id) {
    try { return DriveApp.getFolderById(id); } catch(e) { /* cartella spostata/eliminata */ }
  }
  const roots = DriveApp.getFoldersByName(DRIVE_ROOT_FOLDER);
  const root = roots.hasNext() ? roots.next() : DriveApp.createFolder(DRIVE_ROOT_FOLDER);
  const kvs = root.getFoldersByName('_kv');
  const kv = kvs.hasNext() ? kvs.next() : root.createFolder('_kv');
  props.setProperty('KV_FOLDER_ID', kv.getId());
  return kv;
}

/* getFilesByName() è una ricerca su Drive e costa secondi a ogni chiamata.
   Memorizzando l'id del file si passa a getFileById(), che è diretto.
   Se l'id non è più valido (file spostato o rimosso) si torna alla ricerca. */
function _kvIdProp(tool, key) { return 'KVID_' + tool + '_' + key; }

function _kvFile(tool, key, creaSeManca) {
  const props = PropertiesService.getScriptProperties();
  const prop = _kvIdProp(tool, key);
  const id = props.getProperty(prop);
  if (id) {
    try {
      const f = DriveApp.getFileById(id);
      if (!f.isTrashed()) return f;
    } catch(e) { /* id obsoleto: si ricade sulla ricerca */ }
    props.deleteProperty(prop);
  }
  const filename = tool + '_' + key + '.json';
  const files = _kvFolder().getFilesByName(filename);
  if (files.hasNext()) {
    const f = files.next();
    props.setProperty(prop, f.getId());
    return f;
  }
  if (!creaSeManca) return null;
  const f = _kvFolder().createFile(filename, '{}', MimeType.PLAIN_TEXT);
  props.setProperty(prop, f.getId());
  return f;
}

/* Cache di script: le letture da Drive costano secondi, e tutte le scritture
   passano da qui, quindi l'invalidazione in _kvSet è affidabile.
   CacheService rifiuta valori oltre ~100KB: in quel caso si salta la cache. */
function _kvCacheKey(tool, key) { return 'KVC_' + tool + '_' + key; }
const _KV_CACHE_TTL = 3600;
const _KV_CACHE_MAX = 90000;
/* marcatore per "chiave assente": i valori veri sono sempre JSON serializzato,
   quindi non possono coincidere con questa stringa */
const _KV_ASSENTE = '@@assente@@';

function _kvGet(tool, key) {
  let cache = null;
  try { cache = CacheService.getScriptCache(); } catch(e) {}
  const ck = _kvCacheKey(tool, key);
  if (cache) {
    const hit = cache.get(ck);
    if (hit !== null) {
      if (hit === _KV_ASSENTE) return null;          /* assenza memorizzata */
      try { return JSON.parse(hit); } catch(e) {}
    }
  }
  const f = _kvFile(tool, key, false);
  if (!f) {
    if (cache) { try { cache.put(ck, _KV_ASSENTE, 60); } catch(e) {} }
    return null;
  }
  const txt = f.getBlob().getDataAsString();
  if (!txt) return null;
  if (cache && txt.length <= _KV_CACHE_MAX) {
    try { cache.put(ck, txt, _KV_CACHE_TTL); } catch(e) {}
  }
  try { return JSON.parse(txt); } catch(e) { return null; }
}

function _kvSet(tool, key, value) {
  _kvFile(tool, key, true).setContent(JSON.stringify(value));
  /* la copia in cache non è più valida */
  try { CacheService.getScriptCache().remove(_kvCacheKey(tool, key)); } catch(e) {}
}

function _kvList(tool) {
  const files = _kvFolder().getFiles();
  const out = [];
  const prefix = tool + '_';
  while (files.hasNext()) {
    const f = files.next();
    const name = f.getName();
    if (name.startsWith(prefix) && name.endsWith('.json'))
      out.push({ key: name.slice(prefix.length, -5), updated: f.getLastUpdated().toISOString() });
  }
  return out;
}

function _kvDelete(tool, key) {
  const f = _kvFile(tool, key, false);
  if (f) f.setTrashed(true);
  const props = PropertiesService.getScriptProperties();
  props.deleteProperty(_kvIdProp(tool, key));
  try { CacheService.getScriptCache().remove(_kvCacheKey(tool, key)); } catch(e) {}
}

// ══════════════════════════════════════════════════════════════════
// MIGRAZIONE UNA-TANTUM: scheda store → Drive
// Esegui manualmente dall'editor AS prima del primo deploy v2.
// Non viene mai chiamata dal client.
// ══════════════════════════════════════════════════════════════════

function migraSheetToDrive() {
  const sh = _ss().getSheetByName(STORE);
  if (!sh) { Logger.log('Scheda store non trovata — niente da migrare.'); return; }
  const rows = sh.getDataRange().getValues();
  let ok = 0, err = 0;
  for (let i = 1; i < rows.length; i++) {
    const [tool, key, valStr] = rows[i];
    if (!tool || !key || !valStr) { err++; continue; }
    try {
      _kvSet(String(tool), String(key), JSON.parse(valStr));
      Logger.log('OK  ' + tool + ' / ' + key);
      ok++;
    } catch(e) {
      Logger.log('ERR ' + tool + ' / ' + key + ' — ' + e);
      err++;
    }
  }
  Logger.log('Fatto: ' + ok + ' migrate, ' + err + ' errori.');
}

// ══════════════════════════════════════════════════════════════════
// DISPLAY SU SHEETS
// ══════════════════════════════════════════════════════════════════

function _ok(o) {
  return ContentService.createTextOutput(JSON.stringify(o))
    .setMimeType(ContentService.MimeType.JSON);
}

function _specchio(tool, table) {
  if (!table || !table.intestazione || !table.intestazione.length) return;
  let nome = String(table.nome || tool).substring(0, 90);
  if (RISERVATE.indexOf(nome) !== -1) nome = nome + '_vista';
  const ss = _ss();
  let sh = ss.getSheetByName(nome);
  if (!sh) sh = ss.insertSheet(nome);
  const nCol = table.intestazione.length;
  const righe = (table.righe || []).map(function(r) {
    const out = [];
    for (let i = 0; i < nCol; i++) {
      const v = r[i];
      out.push(v === null || v === undefined ? '' : v);
    }
    return out;
  });
  sh.clear();
  const dati = [table.intestazione].concat(righe);
  sh.getRange(1, 1, dati.length, nCol).setValues(dati);
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, nCol).setFontWeight('bold');
  sh.autoResizeColumns(1, Math.min(nCol, 10));
}

// ══════════════════════════════════════════════════════════════════
// ENDPOINT PRINCIPALE
// ══════════════════════════════════════════════════════════════════

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    if (req.token !== TOKEN) return _ok({ ok: false, error: 'token' });

    const tool = String(req.tool || 'default');
    const key  = String(req.key  || 'main');

    // ── set ──────────────────────────────────────────────────────
    if (req.action === 'set') {
      _kvSet(tool, key, req.value);

      let avviso = null;
      try {
        if (req.tables && req.tables.length) req.tables.forEach(t => _specchio(tool, t));
        else if (req.table) _specchio(tool, req.table);
      } catch(err) { avviso = String(err); }

      return _ok({ ok: true, updated: new Date().toISOString(), avviso: avviso });
    }

    // ── get ──────────────────────────────────────────────────────
    if (req.action === 'get') {
      const value = _kvGet(tool, key);
      if (value === null) return _ok({ ok: false, error: 'not found' });
      return _ok({ ok: true, value: value });
    }

    // ── getAll: i tre chunk in una sola chiamata ─────────────────
    // Il client ne faceva tre in sequenza (main, _D, _T): sommando la latenza
    // di Apps Script e di Drive si superava il timeout del caricamento iniziale.
    if (req.action === 'getAll') {
      const main = _kvGet(tool, key);
      if (main === null) return _ok({ ok: false, error: 'not found' });
      return _ok({ ok: true,
        main:  main,
        dati:  _kvGet(tool, key + '_D'),
        testi: _kvGet(tool, key + '_T') });
    }

    // ── list ─────────────────────────────────────────────────────
    if (req.action === 'list') {
      return _ok({ ok: true, keys: _kvList(tool) });
    }

    // ── delete ───────────────────────────────────────────────────
    if (req.action === 'delete') {
      _kvDelete(tool, key);
      return _ok({ ok: true });
    }

    // ── uploadFile ───────────────────────────────────────────────
    if (req.action === 'uploadFile') {
      var bytes  = Utilities.base64Decode(req.image);
      var blob   = Utilities.newBlob(bytes, req.mimeType || 'application/octet-stream', req.nomeFile || 'documento');
      var folder = _getOrCreateFolder(req.nome || 'paziente');
      var file   = folder.createFile(blob);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      return _ok({ ok: true, driveUrl: file.getUrl(), fileId: file.getId() });
    }

    // ── Lavori asincroni ─────────────────────────────────────────
    // Un browser NON riesce a ricevere una risposta di Apps Script che arriva
    // dopo ~18 secondi: il redirect verso googleusercontent risponde 404
    // (verificato con XHR e con fetch; curl invece regge). Le chiamate a Gemini
    // superano quella soglia, quindi si eseguono in un trigger e il client
    // interroga l'esito con richieste brevi.
    /* Deve essere VELOCE: l'XHR del browser scade a 45s. Niente Drive, niente
       enumerazioni, niente pulizie — quelle le fa il trigger a lavoro finito.
       Solo: scrivi in cache, accoda, crea il trigger. */
    if (req.action === 'avviaLavoro') {
      const id = Utilities.getUuid().replace(/-/g, '').slice(0, 10);
      _lavoroSet(id, {
        stato: 'in_corso',
        richiesta: req.lavoro || {},
        avviato: new Date().toISOString()
      });
      _codaAggiungi(id);
      try {
        ScriptApp.newTrigger('_eseguiLavoro').timeBased().after(1000).create();
      } catch (ex) {
        _codaPrendi();   /* togli dalla coda il lavoro che non partirà */
        const msg = String(ex);
        if (/script\.scriptapp|autorizzazioni|permission|not sufficient/i.test(msg))
          return _ok({ ok: false, error:
            'Autorizzazione mancante per i trigger. Apri l\'editor Apps Script, ' +
            'esegui la funzione autorizza() una volta e accetta le richieste, ' +
            'poi crea una nuova versione del deployment.' });
        return _ok({ ok: false, error: 'Impossibile avviare il lavoro: ' + msg });
      }
      return _ok({ ok: true, lavoroId: id });
    }

    if (req.action === 'statoLavoro') {
      const l = _lavoroGet(String(req.lavoroId || ''));
      if (!l) return _ok({ ok: false, error: 'lavoro non trovato' });
      return _ok({ ok: true, stato: l.stato,
        risultato: l.risultato || null, errore: l.errore || null });
    }

    // ── Gemini in linea (restano per curl e per i test dall'editor) ───
    if (req.action === 'extract')            return _ok(_geminiExtract(req));
    if (req.action === 'analyze')            return _ok(_geminiAnalyze(req));
    if (req.action === 'summarize')          return _ok(_geminiSummarize(req));
    if (req.action === 'analizzaParametri')  return _ok(_geminiParametri(req));
    if (req.action === 'analizzaPercorsi')   return _ok(_geminiPercorsi(req));

    return _ok({ ok: false, error: 'azione sconosciuta' });
  } catch(err) {
    return _ok({ ok: false, error: String(err) });
  }
}

function doGet() {
  return _ok({ ok: true, service: 'CLI storage (generico) attivo' });
}

// ══════════════════════════════════════════════════════════════════
// ESECUTORE DEI LAVORI ASINCRONI
// ══════════════════════════════════════════════════════════════════

/* Chiamato dal trigger creato da `avviaLavoro`. Esegue l'azione Gemini e
   scrive l'esito accanto alla richiesta, dove il client lo andrà a leggere. */
/* Coda dei lavori da eseguire. NON si usa e.triggerUid per ritrovare il lavoro:
   quel valore non sempre corrisponde a trigger.getUniqueId(), e quando non
   corrisponde il lavoro resterebbe "in_corso" per sempre (il client va in
   timeout). Si tiene invece una coda di id e si prende il più vecchio. */
const _CODA_PROP = 'LAVORI_CODA';

/* I record dei lavori sono effimeri e vanno letti/scritti in fretta: su Drive
   ogni operazione costa secondi, e `avviaLavoro` deve rispondere subito o
   l'XHR del browser scade a 45s. Si usa quindi la cache di script (condivisa
   fra web app e trigger). Su Drive ci va solo il risultato finale, scritto dal
   trigger che non è sul percorso della richiesta: serve alla diagnostica e a
   sopravvivere a un'eventuale evizione dalla cache. */
const _LAV_TTL = 21600;   /* 6 ore, il massimo consentito */

function _lavoroSet(id, obj, ancheSuDrive) {
  const txt = JSON.stringify(obj);
  try {
    if (txt.length <= _KV_CACHE_MAX)
      CacheService.getScriptCache().put('LAVORO_' + id, txt, _LAV_TTL);
    else ancheSuDrive = true;   /* troppo grande per la cache */
  } catch(e) { ancheSuDrive = true; }
  if (ancheSuDrive) _kvSet('lavoro', id, obj);
}

function _lavoroGet(id) {
  try {
    const hit = CacheService.getScriptCache().get('LAVORO_' + id);
    if (hit) return JSON.parse(hit);
  } catch(e) {}
  return _kvGet('lavoro', id);
}

function _codaAggiungi(id) {
  const lock = LockService.getScriptLock();
  try { lock.waitLock(10000); } catch(e) {}
  try {
    const props = PropertiesService.getScriptProperties();
    let coda = [];
    try { coda = JSON.parse(props.getProperty(_CODA_PROP) || '[]'); } catch(e) {}
    coda.push(id);
    props.setProperty(_CODA_PROP, JSON.stringify(coda.slice(-30)));
  } finally { try { lock.releaseLock(); } catch(e) {} }
}

function _codaPrendi() {
  const lock = LockService.getScriptLock();
  try { lock.waitLock(10000); } catch(e) {}
  try {
    const props = PropertiesService.getScriptProperties();
    let coda = [];
    try { coda = JSON.parse(props.getProperty(_CODA_PROP) || '[]'); } catch(e) {}
    const id = coda.shift() || null;
    props.setProperty(_CODA_PROP, JSON.stringify(coda));
    return id;
  } finally { try { lock.releaseLock(); } catch(e) {} }
}

function _eseguiLavoro(e) {
  /* il trigger è una-tantum: va rimosso sempre, perché Apps Script ne
     consente un numero limitato per progetto */
  _rimuoviTrigger(e && e.triggerUid ? String(e.triggerUid) : null);

  const id = _codaPrendi();
  if (!id) { Logger.log('_eseguiLavoro: coda vuota'); return; }

  const l = _lavoroGet(id);
  if (!l) { Logger.log('_eseguiLavoro: lavoro ' + id + ' non trovato'); return; }
  Logger.log('_eseguiLavoro: eseguo ' + id + ' (' + ((l.richiesta||{}).action) + ')');

  let esito;
  try {
    const r = l.richiesta || {};
    if (r.action === 'analizzaParametri')  esito = _geminiParametri(r);
    else if (r.action === 'analizzaPercorsi') esito = _geminiPercorsi(r);
    else if (r.action === 'summarize')     esito = _geminiSummarize(r);
    else if (r.action === 'analyze')       esito = _geminiAnalyze(r);
    else if (r.action === 'extract')       esito = _geminiExtract(r);
    else esito = { ok: false, error: 'azione "' + r.action + '" non eseguibile in background' };
  } catch (ex) {
    esito = { ok: false, error: String(ex) };
  }

  const riuscito = !!(esito && esito.ok);
  /* anche su Drive: qui siamo fuori dal percorso della richiesta, quindi il
     costo non pesa, e il risultato sopravvive a un'evizione dalla cache */
  _lavoroSet(id, {
    stato: riuscito ? 'fatto' : 'errore',
    richiesta: { action: (l.richiesta || {}).action },   /* non si riscrive il payload */
    avviato: l.avviato,
    finito: new Date().toISOString(),
    risultato: riuscito ? esito : null,
    errore: riuscito ? null : ((esito && esito.error) || 'errore sconosciuto')
  }, true);
  Logger.log('_eseguiLavoro: ' + id + ' → ' + (riuscito ? 'fatto' : 'errore'));
  /* pulizia qui e non in avviaLavoro: enumerare Drive costa secondi */
  _purgaLavori();
}

/* Si cerca il trigger nell'elenco invece di passare l'oggetto restituito da
   create(): quest'ultimo a volte provoca "Unexpected error ... deleteTrigger". */
function _rimuoviTrigger(uid) {
  if (!uid) return;
  try {
    ScriptApp.getProjectTriggers().forEach(function(t) {
      if (t.getUniqueId() === uid) { try { ScriptApp.deleteTrigger(t); } catch(e) {
        Logger.log('deleteTrigger fallita per ' + uid + ': ' + e);
      } }
    });
  } catch(e) { Logger.log('_rimuoviTrigger: ' + e); }
}

/* Igiene: Apps Script consente ~20 trigger per progetto. Se un lavoro non parte
   o va in errore prima di ripulirsi, il trigger resta e col tempo saturano.
   Qui si rimuovono i trigger di _eseguiLavoro senza lavoro associato e i
   record dei lavori più vecchi di un giorno. */
function _purgaLavori() {
  /* non deve mai far fallire l'azione chiamante: se manca lo scope dei trigger
     l'errore utile arriva da chi li crea, non da questa pulizia.
     Si tengono al massimo 8 trigger di lavoro: oltre, i più vecchi sono
     residui di esecuzioni che non si sono ripulite. */
  try {
    const t = ScriptApp.getProjectTriggers()
      .filter(function(x) { return x.getHandlerFunction() === '_eseguiLavoro'; });
    if (t.length > 8) t.slice(0, t.length - 8).forEach(function(x) {
      try { ScriptApp.deleteTrigger(x); } catch(e) {}
    });
  } catch(e) { Logger.log('_purgaLavori (trigger): ' + e); }
  try {
    const limite = Date.now() - 24 * 3600 * 1000;
    _kvList('lavoro').forEach(function(k) {
      if (new Date(k.updated).getTime() < limite) _kvDelete('lavoro', k.key);
    });
  } catch(e) { Logger.log('_purgaLavori (record): ' + e); }
}

// ══════════════════════════════════════════════════════════════════
// GEMINI
// ══════════════════════════════════════════════════════════════════

function _geminiExtract(req) {
  const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_KEY');
  if (!apiKey) return { ok: false, error: 'Chiave Gemini non configurata' };
  if (!req.image) return { ok: false, error: 'Nessuna immagine ricevuta' };
  const prompt =
    'Sei un assistente medico specializzato nell\'analisi di referti italiani. ' +
    'Analizza questo documento ed estrai TUTTI i valori di laboratorio o clinici presenti. ' +
    'Rispondi SOLO con un array JSON valido, senza testo aggiuntivo, in questo formato: ' +
    '[{"analita":"Nome parametro in italiano","valore":123.4,"testo":"","unita":"mg/dL","min":70,"max":99}]. ' +
    'Regole: ' +
    '1. Usa i nomi italiani standard. ' +
    '2. Per valori categorici o testuali metti il testo in "testo" e null in "valore". ' +
    '3. Se min/max non sono indicati nel referto metti null. ' +
    '4. Includi tutti i parametri, anche quelli normali. ' +
    '5. Non aggiungere testo prima o dopo il JSON.';
  try {
    const result = _geminiChiama(apiKey, { contents: [{ parts: [
          { text: prompt },
          { inlineData: { mimeType: req.mimeType || 'image/jpeg', data: req.image } }
        ]}], generationConfig: { temperature: 0.1, topP: 0.8, maxOutputTokens: 8192 } });
    if (result.error) return { ok: false, error: 'Gemini: ' + result.error.message };
    if (!result.candidates || !result.candidates[0]) return { ok: false, error: 'Gemini non ha restituito risultati' };
    const text = result.candidates[0].content.parts[0].text;
    const match = text.match(/\[[\s\S]*\]/);
    if (!match) return { ok: false, error: 'Nessun valore trovato nel documento.' };
    return { ok: true, valori: JSON.parse(match[0]) };
  } catch(err) { return { ok: false, error: String(err) }; }
}

function _geminiSummarize(req) {
  const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_KEY');
  if (!apiKey) return { ok: false, error: 'Chiave Gemini non configurata' };
  const nome = req.nome || 'la persona';
  const prompt =
    'Sei un assistente che aiuta la famiglia a capire la situazione clinica di una persona cara. ' +
    'Scrivi una sintesi chiara, umana e comprensibile della situazione clinica di ' + nome + '. ' +
    'Usa un linguaggio semplice, senza tecnicismi, come se parlassi con un figlio che vuole capire come sta il genitore. ' +
    'Scrivi esattamente 3-4 frasi in italiano. Non elencare i dati — racconta la situazione nel suo insieme. ' +
    'Non iniziare con il nome della persona. ' +
    'Dati disponibili: ' + JSON.stringify(req.dati || {});
  try {
    const result = _geminiChiama(apiKey, { contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.75, topP: 0.9, maxOutputTokens: 400 } });
    if (result.error) return { ok: false, error: 'Gemini: ' + result.error.message };
    if (!result.candidates || !result.candidates[0]) return { ok: false, error: 'Gemini non ha restituito risultati' };
    return { ok: true, sintesi: result.candidates[0].content.parts[0].text.trim() };
  } catch(err) { return { ok: false, error: String(err) }; }
}

function _geminiAnalyze(req) {
  const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_KEY');
  if (!apiKey) return { ok: false, error: 'Chiave Gemini non configurata' };

  /* Il documento può arrivare in due modi:
     - `image`: base64 diretto (chiamata sincrona, es. da curl o dall'editor)
     - `fileId`: già caricato su Drive. È la via usata dal client, perché
       infilare megabyte di base64 nel record del lavoro significherebbe
       scrivere e rileggere un JSON enorme su Drive. */
  let giaSuDrive = null;
  if (!req.image && req.fileId) {
    try {
      giaSuDrive = DriveApp.getFileById(req.fileId);
      const blob = giaSuDrive.getBlob();
      req = Object.assign({}, req, {
        image: Utilities.base64Encode(blob.getBytes()),
        mimeType: req.mimeType || blob.getContentType(),
        nomeFile: req.nomeFile || giaSuDrive.getName()
      });
    } catch (ex) {
      return { ok: false, error: 'Documento non leggibile da Drive: ' + ex };
    }
  }
  if (!req.image) return { ok: false, error: 'Nessun documento ricevuto' };

  const mimeType = req.mimeType || 'image/jpeg';
  const isWord = mimeType.includes('msword') || mimeType.includes('wordprocessingml');

  let parts;
  if (isWord) {
    try {
      const token = ScriptApp.getOAuthToken();
      const boundary = 'bound_' + Math.random().toString(36).slice(2);
      const meta = JSON.stringify({ name: req.nomeFile || 'temp.docx',
        mimeType: 'application/vnd.google-apps.document' });
      const uploadBody = '--' + boundary + '\r\n' +
        'Content-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n' +
        '--' + boundary + '\r\n' +
        'Content-Type: ' + req.mimeType + '\r\n' +
        'Content-Transfer-Encoding: base64\r\n\r\n' +
        req.image + '\r\n--' + boundary + '--';
      const upResp = UrlFetchApp.fetch(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
        { method: 'post', headers: { 'Authorization': 'Bearer ' + token,
            'Content-Type': 'multipart/related; boundary=' + boundary },
          payload: uploadBody, muteHttpExceptions: true });
      const fileId = JSON.parse(upResp.getContentText()).id;
      if (!fileId) return { ok: false, error: 'Upload DOCX fallito: ' + upResp.getContentText().slice(0, 200) };
      const exportResp = UrlFetchApp.fetch(
        'https://www.googleapis.com/drive/v3/files/' + fileId + '/export?mimeType=application/pdf',
        { headers: { 'Authorization': 'Bearer ' + token }, muteHttpExceptions: true });
      const pdfBase64 = Utilities.base64Encode(exportResp.getContent());
      UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + fileId,
        { method: 'delete', headers: { 'Authorization': 'Bearer ' + token }, muteHttpExceptions: true });
      parts = [{ inlineData: { mimeType: 'application/pdf', data: pdfBase64 } }];
    } catch(ex) { return { ok: false, error: 'Errore lettura DOCX: ' + ex }; }
  } else {
    parts = [{ inlineData: { mimeType: mimeType, data: req.image } }];
  }

  let contestoStr = '', parametriStr = '';
  if (req.contesto) {
    const c = req.contesto;
    const righe = [];
    if (c.allergie && !/nessun/i.test(c.allergie)) righe.push('⚠ Allergie note: ' + c.allergie);
    if (c.problemi && c.problemi.length) righe.push('Problemi seguiti: ' + c.problemi.join(' | '));
    if (c.farmaci && c.farmaci.length) righe.push('Terapia attuale: ' + c.farmaci.join(' | '));
    if (c.ultimi_valori && Object.keys(c.ultimi_valori).length)
      righe.push('Ultimi valori noti: ' + Object.keys(c.ultimi_valori).map(k => k + ' = ' + c.ultimi_valori[k]).join(', '));
    if (righe.length)
      contestoStr = '\n\nCONTESTO CLINICO (anonimizzato):\n' + righe.join('\n') +
        '\n\nIstruzioni: segnala farmaci già in terapia, confronta valori noti, segnala possibili interazioni e allergie in contrasto.';
    if (c.parametri_noti && c.parametri_noti.length)
      parametriStr = '\n\nPARAMETRI GIÀ IN ARCHIVIO (usa il nome ESATTO se corrisponde):\n' +
        c.parametri_noti.map(p => '  - ' + p).join('\n');
  }

  const prompt =
    'Sei un assistente medico specializzato in documenti clinici italiani. ' +
    'Analizza questo documento e restituisci SOLO un oggetto JSON valido con questa struttura, senza testo aggiuntivo:\n' +
    '{\n' +
    '  "tipo": "analisi_sangue|visita_medica|ricetta|imaging|dimissione|referto_specialista|documento_generico",\n' +
    '  "data_documento": "YYYY-MM-DD o null",\n' +
    '  "medico": "nome o null",\n' +
    '  "struttura": "reparto/laboratorio/ospedale o null",\n' +
    '  "nota_conclusiva": "conclusione diagnostica in max 2 frasi o null",\n' +
    '  "valori": [{"analita":"Nome","valore":123.4,"testo":"","unita":"mg/dL","min":70,"max":99}],\n' +
    '  "problemi": [{"n":"Diagnosi","nota":""}],\n' +
    '  "farmaci": [{"n":"Farmaco","dose":"5mg","freq":"1/die","perche":"indicazione"}],\n' +
    '  "appuntamenti": [{"tit":"Controllo","tipo":"visita|esame|imaging|terapia","data":"YYYY-MM-DD solo se il documento indica un appuntamento gia fissato, altrimenti null","tra_mesi":"numero di mesi indicato dal documento (per \'tra circa 6-8 mesi\' usa 6) o null","nota":"il motivo o la dicitura del controllo","porta":"solo documenti o esami da portare, altrimenti stringa vuota"}]\n' +
    '}\n' +
    'Regole: includi tutti i valori (anche normali); per valori testuali valore=null; sezioni vuote=[]; rispondi SOLO con il JSON.\n' +
    'Per gli appuntamenti distingui bene: "data" va valorizzata SOLO se il documento riporta una data di appuntamento gia presa; se dice "da ripetere tra N mesi" lascia data=null e valorizza "tra_mesi". In "porta" metti SOLO documenti o esami da portare, mai il motivo del controllo, che va in "nota".' +
    parametriStr + contestoStr;

  try {
    const result = _geminiChiama(apiKey, { contents: [{ parts: [{ text: prompt }].concat(parts) }],
          generationConfig: { temperature: 0.1, topP: 0.8, maxOutputTokens: 8192 } });
    if (result.error) return { ok: false, error: 'Gemini: ' + result.error.message };
    if (!result.candidates || !result.candidates[0]) return { ok: false, error: 'Nessuna risposta da Gemini' };
    const text = result.candidates[0].content.parts[0].text.trim();
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return { ok: false, error: 'Formato risposta non valido. Riprova.' };
    const parsed = JSON.parse(match[0]);

    let driveUrl = '', driveError = '';
    if (giaSuDrive) {
      /* il file è già su Drive: non va duplicato */
      try { driveUrl = giaSuDrive.getUrl(); } catch(ex) { driveError = String(ex); }
    } else {
      try {
        const file = _getOrCreateFolder(req.nome || 'Paziente')
          .createFile(Utilities.newBlob(Utilities.base64Decode(req.image), req.mimeType || 'image/jpeg', req.nomeFile || 'documento'));
        file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        driveUrl = file.getUrl();
      } catch(ex) { driveError = String(ex); }
    }

    return { ok: true, risultato: parsed, driveUrl: driveUrl, driveError: driveError };
  } catch(ex) { return { ok: false, error: String(ex) }; }
}

/* ---------- Gemini: revisione dell'anagrafica parametri (v3) ----------
   Riceve l'inventario dei parametri (solo metadati clinici, nessun dato
   anagrafico) e propone fusioni, correzioni di unità, intervalli di
   riferimento e nomi canonici. Il client mostra le proposte una per una:
   niente viene applicato automaticamente. */
function _geminiParametri(req) {
  const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_KEY');
  if (!apiKey) return { ok: false, error: 'Chiave Gemini non configurata' };
  const par = req.parametri || [];
  if (!par.length) return { ok: false, error: 'Nessun parametro ricevuto' };

  const prompt =
    'Sei un medico di laboratorio che revisiona l\'anagrafica parametri di una cartella clinica italiana. ' +
    'Ti passo l\'elenco dei parametri con questi campi: n (nome), tipo, um (unità di misura), area, ' +
    'disciplina, min/max (intervallo di riferimento), misure (quante misurazioni esistono in archivio), ' +
    'um_storico (presente SOLO se lo storico di quel parametro contiene unità diverse fra loro).\n\n' +
    'Restituisci SOLO un oggetto JSON valido, senza markdown e senza testo prima o dopo, ' +
    'con questa struttura esatta:\n' +
    '{\n' +
    '  "sintesi": "2-3 frasi sullo stato complessivo dell\'archivio",\n' +
    '  "fusioni": [{"master":"nome da mantenere","duplicato":"nome da eliminare","confidenza":"alta|media|bassa","motivo":"perché sono lo stesso analita"}],\n' +
    '  "unita": [{"parametro":"nome","unita":"unità corretta","motivo":"..."}],\n' +
    '  "intervalli": [{"parametro":"nome","min":0,"max":0,"unita":"...","motivo":"..."}],\n' +
    '  "rinomina": [{"da":"nome attuale","a":"nome canonico","motivo":"..."}]\n' +
    '}\n\n' +
    'REGOLE VINCOLANTI:\n' +
    '1. Usa SOLO nomi presenti nell\'elenco, riportati carattere per carattere. Non inventare ' +
    'parametri: le proposte che citano nomi inesistenti vengono scartate dal client.\n' +
    '2. "fusioni" solo per parametri che sono davvero lo stesso analita con nomi diversi ' +
    '(es. "Sideremia"/"Ferro sierico", "HbA1c"/"Emoglobina glicata", "Hb"/"Emoglobina"). ' +
    'Come master scegli quello con più misure; a pari misure il nome clinicamente più corretto.\n' +
    '3. NON proporre fusioni fra parametri che misurano cose diverse pur avendo nomi simili: ' +
    '"Colesterolo LDL" e "Colesterolo HDL" sono distinti, così come destro/sinistro (OD/OS), ' +
    'le diverse frequenze di un audiogramma, e la percentuale rispetto al valore assoluto ' +
    'della stessa popolazione cellulare.\n' +
    '4. Se un parametro ha "um_storico" con più unità NON fonderlo con altri: inseriscilo in ' +
    '"unita" indicando quale unità adottare come canonica e perché (di norma quella che porta ' +
    'l\'intervallo di riferimento, perché è l\'unica con cui si può giudicare il valore).\n' +
    '5. "confidenza": usa "alta" solo se sei certo che si tratti del medesimo analita. ' +
    'Nel dubbio "media" o "bassa": il client pre-seleziona solo quelle ad alta confidenza.\n' +
    '6. "intervalli": proponili solo dove sono standard e non controversi per un adulto. ' +
    'Se dipendono da sesso, età, metodica o laboratorio, ometti quel parametro invece di ' +
    'inventare un valore. Meglio nessuna proposta che una proposta sbagliata.\n' +
    '7. "rinomina" solo per nomi chiaramente scorretti: unità di misura dentro il nome, ' +
    'sigle non sciolte, errori di battitura. Non riformulare nomi già corretti.\n' +
    '8. Se una sezione non ha proposte restituisci un array vuoto [].\n\n' +
    'PARAMETRI (' + par.length + '):\n' + JSON.stringify(par);

  try {
    const result = _geminiChiama(apiKey, {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.1, topP: 0.8, maxOutputTokens: 8192 }
        });
    if (result.error) return { ok: false, error: 'Gemini: ' + result.error.message };
    if (!result.candidates || !result.candidates[0]) return { ok: false, error: 'Nessuna risposta da Gemini' };
    const text = result.candidates[0].content.parts[0].text.trim();
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return { ok: false, error: 'Formato risposta non valido. Riprova.' };
    return { ok: true, risultato: JSON.parse(match[0]) };
  } catch(err) {
    return { ok: false, error: String(err) };
  }
}

/* ---------- Gemini: deduzione dei collegamenti fra eventi (v3) ----------
   Ricostruisce il percorso di cura sul pregresso: quale visita ha prescritto
   quale esame, da quale referto nasce quale controllo. Il nesso è spesso
   scritto nelle conclusioni del referto. Il client valida ogni proposta
   (esistenza, anteriorità, assenza di cicli) e chiede conferma. */
function _geminiPercorsi(req) {
  const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_KEY');
  if (!apiKey) return { ok: false, error: 'Chiave Gemini non configurata' };
  const evs = req.eventi || [];
  const scs = req.scadenze || [];
  if (!evs.length) return { ok: false, error: 'Nessun evento ricevuto' };

  const prompt =
    'Sei un medico che riordina una cartella clinica. Devi ricostruire il ' +
    '"percorso di cura": quale visita ha prescritto quale esame, da quale ' +
    'referto nasce quale controllo successivo.\n\n' +
    'Ti passo due elenchi in ordine cronologico.\n' +
    'EVENTI già avvenuti: id, data, tipo, tit (titolo), dove, chi (medico), ' +
    'testo (le conclusioni del referto), origineId_attuale se già collegato.\n' +
    'IMPEGNI futuri o da fissare: id, tit, data, dove, nota.\n\n' +
    'Il nesso è spesso scritto nelle conclusioni: una visita che dice ' +
    '"si consigliano rivalutazione neuropsicologica, esami ematochimici ed ' +
    'EchoDoppler TSA" è l\'origine di quei tre impegni.\n\n' +
    'Restituisci SOLO un oggetto JSON valido, senza markdown:\n' +
    '{\n' +
    '  "sintesi": "2-3 frasi su quali percorsi hai riconosciuto",\n' +
    '  "collegamenti": [{"tipo":"evento|scadenza","id":"id dell\'elemento da collegare",' +
    '"origineId":"id dell\'evento che lo ha causato","confidenza":"alta|media|bassa",' +
    '"motivo":"su cosa ti basi, citando il testo se possibile"}]\n' +
    '}\n\n' +
    'REGOLE VINCOLANTI:\n' +
    '1. Usa SOLO id presenti negli elenchi. Gli id inventati vengono scartati dal client.\n' +
    '2. CAUSALITÀ: `origineId` deve essere un evento con data ANTERIORE o uguale ' +
    'a quella dell\'elemento collegato. Un esame non può essere prescritto da una ' +
    'visita successiva. Questo controllo è applicato anche dal client.\n' +
    '3. Un elemento ha UNA sola origine: la più diretta. Se una visita del 2023 e ' +
    'una del 2026 potrebbero entrambe giustificare un esame del 2026, scegli quella ' +
    'del 2026.\n' +
    '4. "alta" solo quando il nesso è esplicito nel testo o evidentissimo ' +
    '(es. un esame eseguito il giorno dopo la visita che lo raccomanda). ' +
    'Vicinanza temporale da sola NON basta: usa "media" o "bassa".\n' +
    '5. NON collegare fra loro eventi che sono semplicemente dello stesso tipo o ' +
    'della stessa area: serve un rapporto di causa, non una somiglianza.\n' +
    '6. Non proporre collegamenti già presenti (`origineId_attuale` uguale).\n' +
    '7. Se non riconosci nessun nesso affidabile restituisci "collegamenti": [].\n\n' +
    'EVENTI (' + evs.length + '):\n' + JSON.stringify(evs) +
    '\n\nIMPEGNI (' + scs.length + '):\n' + JSON.stringify(scs);

  try {
    const result = _geminiChiama(apiKey, {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.1, topP: 0.8, maxOutputTokens: 8192 }
        });
    if (result.error) return { ok: false, error: 'Gemini: ' + result.error.message };
    if (!result.candidates || !result.candidates[0]) return { ok: false, error: 'Nessuna risposta da Gemini' };
    const text = result.candidates[0].content.parts[0].text.trim();
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return { ok: false, error: 'Formato risposta non valido. Riprova.' };
    return { ok: true, risultato: JSON.parse(match[0]) };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

// ══════════════════════════════════════════════════════════════════
// DRIVE — cartella documenti paziente
// ══════════════════════════════════════════════════════════════════

function _getOrCreateFolder(nomePaziente) {
  const roots = DriveApp.getFoldersByName(DRIVE_ROOT_FOLDER);
  const root = roots.hasNext() ? roots.next() : DriveApp.createFolder(DRIVE_ROOT_FOLDER);
  const subs = root.getFoldersByName(nomePaziente);
  return subs.hasNext() ? subs.next() : root.createFolder(nomePaziente);
}

// ══════════════════════════════════════════════════════════════════
// TEST
// ══════════════════════════════════════════════════════════════════

function testKv() {
  _kvSet('test', 'ping', { ok: true, ts: new Date().toISOString() });
  Logger.log(JSON.stringify(_kvGet('test', 'ping')));
  _kvDelete('test', 'ping');
  Logger.log('KV Drive OK');
}

function testDrive() { Logger.log(DriveApp.getRootFolder().getName()); }

/* ESEGUIRE UNA VOLTA DALL'EDITOR dopo aver aggiornato il codice.
   Tocca ogni servizio usato dallo script, così la schermata di consenso chiede
   tutti i permessi in un solo passaggio. Serve perché i permessi vengono
   concessi in base al codice presente al momento dell'autorizzazione: quando si
   aggiunge un servizio nuovo (qui i trigger) va ridata. Non modifica dati. */
function autorizza() {
  const esiti = [];
  try { esiti.push('Drive: ' + DriveApp.getRootFolder().getName()); }
  catch(e) { esiti.push('Drive NON autorizzato: ' + e); }

  try { esiti.push('Fogli: ' + _ss().getName()); }
  catch(e) { esiti.push('Fogli NON autorizzato: ' + e); }

  /* solo lettura: basta a far chiedere lo scope script.scriptapp, senza creare
     nulla. La prova completa di creazione/cancellazione sta in testTrigger(). */
  try { esiti.push('Trigger (lettura): ok, ' + ScriptApp.getProjectTriggers().length + ' presenti'); }
  catch(e) { esiti.push('Trigger NON autorizzati: ' + e); }

  try {
    const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models?key=' +
      (PropertiesService.getScriptProperties().getProperty('GEMINI_KEY') || 'assente'),
      { muteHttpExceptions: true });
    esiti.push('Chiamate esterne: HTTP ' + r.getResponseCode());
  } catch(e) { esiti.push('Chiamate esterne NON autorizzate: ' + e); }

  try {
    PropertiesService.getScriptProperties().getProperty('KV_FOLDER_ID');
    CacheService.getScriptCache().get('x');
    esiti.push('Proprietà e cache: ok');
  } catch(e) { esiti.push('Proprietà/cache NON disponibili: ' + e); }

  Logger.log(esiti.join('\n'));
  Logger.log('\nSe tutte le righe dicono ok, esegui testTrigger() e poi crea una nuova versione del deployment.');
}

/* Prova il ciclo completo di un trigger, un passo per volta, così si vede
   esattamente quale operazione fallisce. Ripulisce sempre quel che ha creato. */
function testTrigger() {
  const out = [];
  let creato = null;

  try {
    out.push('1. elenco iniziale: ' + ScriptApp.getProjectTriggers().length + ' trigger');
  } catch(e) { out.push('1. elenco FALLITO: ' + e); Logger.log(out.join('\n')); return; }

  try {
    creato = ScriptApp.newTrigger('_eseguiLavoro').timeBased().after(60000).create();
    out.push('2. creazione: ok, uid ' + creato.getUniqueId());
  } catch(e) { out.push('2. creazione FALLITA: ' + e); Logger.log(out.join('\n')); return; }

  /* cancellazione ricercando il trigger nell'elenco: passare direttamente
     l'oggetto restituito da create() a volte dà "Unexpected error" */
  try {
    const uid = creato.getUniqueId();
    let rimosso = false;
    ScriptApp.getProjectTriggers().forEach(function(t) {
      if (t.getUniqueId() === uid) { ScriptApp.deleteTrigger(t); rimosso = true; }
    });
    out.push('3. cancellazione: ' + (rimosso ? 'ok' : 'trigger non ritrovato nell\'elenco'));
  } catch(e) {
    out.push('3. cancellazione FALLITA: ' + e);
    out.push('   → i trigger si accumulano: esegui rimuoviTriggerLavoro() quando serve');
  }

  try { out.push('4. elenco finale: ' + ScriptApp.getProjectTriggers().length + ' trigger'); }
  catch(e) { out.push('4. elenco FALLITO: ' + e); }

  Logger.log(out.join('\n'));
}

/* Collauda il ciclo dei lavori senza passare dal client.
   Mette in coda un `summarize` finto, crea il trigger, e dice cosa controllare.
   Rieseguire dopo ~1 minuto per vedere l'esito. */
function testLavoro() {
  const id = Utilities.getUuid().replace(/-/g, '').slice(0, 10);
  _kvSet('lavoro', id, { stato: 'in_corso',
    richiesta: { action: 'summarize', nome: 'prova', dati: { nota: 'collaudo' } },
    avviato: new Date().toISOString() });
  _codaAggiungi(id);
  try {
    ScriptApp.newTrigger('_eseguiLavoro').timeBased().after(1000).create();
    Logger.log('Lavoro ' + id + ' in coda, trigger creato.\n' +
      'Attendi ~1 minuto, poi esegui testLavoroEsito(\'' + id + '\').');
  } catch (e) {
    Logger.log('Creazione trigger FALLITA: ' + e + '\nEsegui autorizza().');
  }
}

/* Senza argomento prende il lavoro più recente: l'editor Apps Script può
   eseguire solo funzioni senza parametri, quindi dev'essere richiamabile
   direttamente dal menu a tendina. */
function testLavoroEsito(id) {
  if (!id) {
    const tutti = _kvList('lavoro')
      .sort(function(a, b) { return String(b.updated).localeCompare(String(a.updated)); });
    Logger.log('Coda: ' + (PropertiesService.getScriptProperties().getProperty(_CODA_PROP) || '[]'));
    Logger.log('Lavori in archivio: ' + tutti.length);
    if (!tutti.length) { Logger.log('Nessun lavoro registrato: esegui prima testLavoro().'); return; }
    id = tutti[0].key;
    Logger.log('Ultimo lavoro: ' + id + '\n─────────────');
  }
  const l = _kvGet('lavoro', id);
  if (!l) { Logger.log('Lavoro ' + id + ' non trovato.'); return; }
  Logger.log('stato: ' + l.stato);
  if (l.errore) Logger.log('errore: ' + l.errore);
  if (l.risultato) Logger.log('risultato: ' + JSON.stringify(l.risultato).slice(0, 600));
  if (l.stato === 'in_corso')
    Logger.log('Ancora in corso: il trigger non è partito oppure non ha trovato il lavoro.\n' +
      'Trigger attivi: ' + ScriptApp.getProjectTriggers()
        .filter(function(t){return t.getHandlerFunction()==='_eseguiLavoro';}).length);
}

/* Esegue subito il primo lavoro in coda, senza attendere il trigger.
   Utile per sbloccare a mano e per capire se il problema è il trigger
   oppure l'esecuzione. */
function eseguiCodaAdesso() {
  const prima = PropertiesService.getScriptProperties().getProperty(_CODA_PROP) || '[]';
  Logger.log('Coda prima: ' + prima);
  _eseguiLavoro(null);
  Logger.log('Coda dopo: ' + (PropertiesService.getScriptProperties().getProperty(_CODA_PROP) || '[]'));
}

/* Rimuove tutti i trigger di _eseguiLavoro. Da usare se si accumulano
   (Apps Script ne consente circa 20 per progetto). */
function rimuoviTriggerLavoro() {
  let n = 0, err = 0;
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() !== '_eseguiLavoro') return;
    try { ScriptApp.deleteTrigger(t); n++; } catch(e) { err++; }
  });
  const props = PropertiesService.getScriptProperties();
  /* LAV_* erano le associazioni trigger→lavoro della versione precedente,
     sostituite dalla coda: si ripuliscono se rimaste in giro */
  Object.keys(props.getProperties()).forEach(function(k) {
    if (k.indexOf('LAV_') === 0) props.deleteProperty(k);
  });
  props.deleteProperty(_CODA_PROP);
  Logger.log('Rimossi ' + n + ' trigger' + (err ? ', ' + err + ' non rimovibili' : '') +
    ' e svuotata la coda. Restano ' + ScriptApp.getProjectTriggers().length + ' trigger in totale.');
}

/* Svuota cache e id memorizzati. Da eseguire se sposti o ricrei i file in Drive
   e lo script continua a leggere quelli vecchi. Non tocca i dati. */
function svuotaCache() {
  const props = PropertiesService.getScriptProperties();
  const all = props.getProperties();
  let n = 0;
  Object.keys(all).forEach(function(k) {
    if (k.indexOf('KVID_') === 0) { props.deleteProperty(k); n++; }
  });
  props.deleteProperty('KV_FOLDER_ID');
  Logger.log('Rimossi ' + n + ' id file + id cartella. La cache scade da sola entro un\'ora.');
}

/* Misura quanto costa una lettura completa, a freddo e a caldo. */
function testVelocita() {
  const keys = _kvList('clinic').map(function(k) { return k.key; })
    .filter(function(k) { return k.slice(-2) !== '_D' && k.slice(-2) !== '_T'; });
  if (!keys.length) { Logger.log('Nessun profilo in archivio.'); return; }
  const key = keys[0];
  let t = Date.now();
  _kvGet('clinic', key); _kvGet('clinic', key + '_D'); _kvGet('clinic', key + '_T');
  Logger.log('1° giro (Drive) su "' + key + '": ' + (Date.now() - t) + ' ms');
  t = Date.now();
  _kvGet('clinic', key); _kvGet('clinic', key + '_D'); _kvGet('clinic', key + '_T');
  Logger.log('2° giro (cache): ' + (Date.now() - t) + ' ms');
}

/* Verifica la nuova azione senza passare dal client: deve proporre la fusione
   di "Ferro sierico" in "Sideremia" e segnalare l'unità dei linfociti. */
function testParametri() {
  const r = _geminiParametri({ parametri: [
    { n: 'Sideremia', tipo: 'numero', um: 'µg/dL', area: 'sangue', misure: 4, min: 60, max: 170 },
    { n: 'Ferro sierico', tipo: 'numero', um: 'mcg/dl', area: 'sangue', misure: 1 },
    { n: 'Colesterolo LDL', tipo: 'numero', um: 'mg/dL', area: 'cardio', misure: 6, min: 0, max: 100 },
    { n: 'Colesterolo HDL', tipo: 'numero', um: 'mg/dL', area: 'cardio', misure: 6, min: 40, max: 100 },
    { n: 'Linfociti', tipo: 'numero', um: '%', area: 'sangue', misure: 2, um_storico: ['%', '10^9/L'] }
  ]});
  Logger.log(JSON.stringify(r, null, 2));
}
