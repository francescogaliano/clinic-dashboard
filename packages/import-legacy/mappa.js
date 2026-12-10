/*
 * Traduzione fra l'oggetto DB dell'app (quadro-clinico, schema v17) e le
 * righe delle tabelle (db/migrations/0001_schema.sql).
 *
 *   inRighe(db, personaId, ctx)  -> { tabella: [righe] }   (ctx.spazioId obbligatorio)
 *   daRighe(righe)               -> db
 *
 * Perche' esiste: l'app ragiona su un unico oggetto DB in memoria, e non va
 * riscritta (231 funzioni, regole del progetto). Il database invece e'
 * relazionale. Questo modulo e' l'unico punto che conosce entrambe le forme:
 * lo usano l'import iniziale, la lettura e il salvataggio dell'API.
 *
 * Regola di questo file: andata e ritorno non perdono NIENTE. Lo verifica
 * scripts/prova-andata-ritorno.mjs sui dati veri. Un campo dell'app che non ha
 * colonna finisce in un errore esplicito, non in silenzio.
 */

const vuoto = (v) => v === undefined || v === null ? '' : v;
const nul = (v) => v === undefined || v === null || v === '' ? null : v;
const num = (v) => v === undefined || v === null || v === '' ? null : Number(v);
const bool = (v) => (v ? 1 : 0);

/* id stabile e leggibile per i parametri, che nell'app non ne hanno uno:
   lo stesso nome sulla stessa persona da' sempre lo stesso id, cosi' import
   ripetuti e salvataggi successivi non creano doppioni. */
export function idAnalita(personaId, nome) {
  let h = 2166136261;
  const s = personaId + '|' + nome;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return 'an_' + (h >>> 0).toString(36);
}

/* estensione dal nome file, per la chiave nello storage */
function estensione(nome) {
  const m = /\.([a-z0-9]{1,8})$/i.exec(nome || '');
  return m ? m[1].toLowerCase() : 'bin';
}
export function chiaveAllegato(personaId, allegatoId, nomeFile) {
  return 'persone/' + personaId + '/allegati/' + allegatoId + '.' + estensione(nomeFile);
}

/* campi che l'app scrive e che sappiamo gestire, per entita'.
   Se compare un campo non elencato, inRighe si ferma: meglio un errore oggi
   che un dato perso in silenzio domani. */
const NOTI = {
  /* _demo: marcatore del profilo dimostrativo dell'app, non e' un dato */
  aree: ['id', 'n', 'colore', 'gruppo'],
  analiti: ['n', 'comune', 'spiega', 'area', 'disciplina', 'tipo', 'um', 'min', 'max', 'cut', 'dir', 'scala', 'maxScala', 'norma', 'lato_richiesto', 'id'],
  pannelli: ['id', 'n', 'umano', 'area', 'disciplina', 'righe'],
  medici: ['id', 'nome', 'specialita', 'tel', 'cell', 'email', 'sito', 'indirizzo', 'struttura', 'strutturaIndirizzo', 'strutturaTel', 'orari', 'note'],
  eventi: ['id', 'data', 'ora', 'tipo', 'tit', 'dove', 'chi', 'medicoId', 'testo', 'aree', 'disciplina', 'sottocategoria', 'categoria', 'tipoPrestazione', 'allegati', 'file', 'driveUrl', 'origineId', 'linkIds'],
  misure: ['id', 'eventoId', 'data', 'analita', 'spec', 'valore', 'testo', 'um', 'min', 'max', 'lab'],
  scadenze: ['id', 'tit', 'tipo', 'aree', 'disciplina', 'data', 'entro', 'ora', 'dove', 'chi', 'medicoId', 'note', 'porta', 'domande', 'allegati', 'fatto', 'eventoId', 'origineId', 'perId'],
  farmaci: ['id', 'n', 'pa', 'perche', 'dose', 'freq', 'orari', 'sett', 'nota', 'dal', 'fine', 'trattamento', 'aree', 'fontId', 'conteggio', 'unita', 'sospeso', 'fasi'],
  fasi: ['id', 'dal', 'dose', 'freq', 'fontId', 'nota', 'sospesa', 'causa'],
  problemi: ['id', 'n', 'area', 'disciplina', 'sottocategoria', 'dal', 'stato', 'tipoEsito', 'note', 'fontId'],
  presidi: ['id', 'n', 'tipo', 'lato', 'dal', 'garanzia', 'fornitore', 'note', 'aree'],
  monitoraggi: ['id', 'analita', 'spec', 'operatore', 'soglia', 'descrizione', 'attivo'],
  allegati: ['id', 'label', 'nomeFile', 'driveUrl', 'validoFino', 'chiave', 'mime', 'byte', 'sha256', 'caricato'],
  profilo: ['nome', 'cognome', 'nato', 'gruppo', 'allergie', 'contatti', 'riassunto', 'riassuntoPaziente', 'codiceFiscale', 'medicoDiBase', 'emergenza', 'indirizzo', 'telefono', 'medicoInfo'],
  radice: ['_demo', 'v', 'lastModified', 'profilo', 'aree', 'analiti', 'pannelli', 'misure', 'eventi', 'scadenze', 'farmaci', 'problemi', 'presidi', 'medici', 'monitoraggi', 'log', 'alias', 'discipline'],
};
/* per chi importa: controllare tutto il file prima e dire tutti i campi sconosciuti in una volta */
export const CAMPI_NOTI = NOTI;
function controllaCampi(tipo, obj, dove) {
  for (const k of Object.keys(obj || {})) {
    if (!NOTI[tipo].includes(k)) throw new Error('Campo non previsto «' + k + '» in ' + dove + ': aggiungerlo allo schema prima di salvare');
  }
}

export function inRighe(db, personaId, ctx = {}) {
  const ora = ctx.ora || new Date().toISOString();
  if (!ctx.spazioId) throw new Error('inRighe: serve ctx.spazioId (lo spazio in cui importare la persona)');
  controllaCampi('radice', db, 'DB');
  const R = {
    persone: [], contatti_emergenza: [], aree: [], discipline_extra: [], medici: [], analiti: [], analiti_aree: [],
    alias_analiti: [], pannelli: [], pannelli_righe: [], eventi: [], eventi_aree: [], eventi_collegati: [],
    misure: [], scadenze: [], scadenze_aree: [], allegati: [], farmaci: [], farmaci_aree: [],
    farmaci_fasi: [], dosi_prese: [], problemi: [], presidi: [], monitoraggi: [],
  };
  const P = db.profilo || {};
  controllaCampi('profilo', P, 'profilo');
  const mi = P.medicoInfo || {};
  R.persone.push({
    id: personaId, spazio_id: ctx.spazioId, base_giuridica: ctx.baseGiuridica || null, consenso_id: ctx.consensoId || null,
    nome: vuoto(P.nome), cognome: vuoto(P.cognome), nato: nul(P.nato),
    codice_fiscale: vuoto(P.codiceFiscale), gruppo_sanguigno: vuoto(P.gruppo), allergie: vuoto(P.allergie),
    indirizzo: vuoto(P.indirizzo), telefono: vuoto(P.telefono), contatti: vuoto(P.contatti),
    riassunto: vuoto(P.riassunto), riassunto_paziente: vuoto(P.riassuntoPaziente),
    mdb_nome: vuoto(mi.nome || P.medicoDiBase), mdb_indirizzo: vuoto(mi.indirizzo),
    mdb_telefono: vuoto(mi.telefono), mdb_cellulare: vuoto(mi.cellulare),
    schema_app: db.v || 17, creato: ctx.creato || ora,
    modificato: db.lastModified ? new Date(db.lastModified).toISOString() : ora,
  });
  (P.emergenza || []).forEach((c, i) => R.contatti_emergenza.push({
    id: personaId + '_em' + i, persona_id: personaId, ordine: i, nome: vuoto(c.n), tel: vuoto(c.tel),
  }));

  (db.aree || []).forEach((a, i) => {
    controllaCampi('aree', a, 'area ' + a.id);
    R.aree.push({ persona_id: personaId, id: a.id, nome: a.n, colore: a.colore || '#64748b', gruppo: a.gruppo || 'corpo', ordine: i });
  });
  Object.entries(db.discipline || {}).forEach(([area, lista]) =>
    (lista || []).forEach((nome) => R.discipline_extra.push({ persona_id: personaId, area_id: area, nome })));

  (db.medici || []).forEach((m) => {
    controllaCampi('medici', m, 'medico ' + m.id);
    R.medici.push({
      id: m.id, persona_id: personaId, nome: vuoto(m.nome), specialita: vuoto(m.specialita), tel: vuoto(m.tel),
      cell: vuoto(m.cell), email: vuoto(m.email), sito: vuoto(m.sito), indirizzo: vuoto(m.indirizzo),
      struttura: vuoto(m.struttura), struttura_indirizzo: vuoto(m.strutturaIndirizzo),
      struttura_tel: vuoto(m.strutturaTel), orari: vuoto(m.orari), note: vuoto(m.note),
    });
  });

  /* parametri: il nome resta la chiave per l'app, l'id quella per il database.
     Se due parametri arrivano con lo stesso id (clonazione), il secondo ne
     riceve uno nuovo invece di sovrascrivere il primo. */
  const idDi = {};
  const usati = new Set();
  (db.analiti || []).forEach((a) => {
    controllaCampi('analiti', a, 'parametro ' + a.n);
    if (idDi[a.n]) throw new Error('Nome di parametro duplicato: ' + a.n);
    let id = a.id || idAnalita(personaId, a.n);
    if (usati.has(id)) id = idAnalita(personaId, a.n + '|' + ora);
    usati.add(id); idDi[a.n] = id;
    R.analiti.push({
      id, persona_id: personaId, nome: a.n, comune: vuoto(a.comune), spiega: vuoto(a.spiega), area_id: a.area,
      disciplina: vuoto(a.disciplina), tipo: a.tipo, um: vuoto(a.um), min: num(a.min), max: num(a.max),
      cut: num(a.cut), dir: nul(a.dir), scala_json: a.scala ? JSON.stringify(a.scala) : null,
      max_scala: num(a.maxScala), norma: a.norma === undefined ? null : a.norma, lato_richiesto: bool(a.lato_richiesto),
    });
    /* la vecchia app aveva un'area sola per parametro: diventa la prima (e unica) di analiti_aree */
    R.analiti_aree.push({ analita_id: id, persona_id: personaId, area_id: a.area, ordine: 0 });
  });
  const analitaId = (nome, dove) => {
    if (!idDi[nome]) throw new Error(dove + ' punta a un parametro inesistente: ' + nome);
    return idDi[nome];
  };
  Object.entries(db.alias || {}).forEach(([alias, nome]) =>
    R.alias_analiti.push({ persona_id: personaId, alias, analita_id: analitaId(nome, 'alias ' + alias) }));

  (db.pannelli || []).forEach((p) => {
    controllaCampi('pannelli', p, 'pannello ' + p.n);
    R.pannelli.push({ id: p.id, persona_id: personaId, nome: p.n, umano: vuoto(p.umano), area_id: p.area, disciplina: vuoto(p.disciplina) });
    (p.righe || []).forEach((r, i) => R.pannelli_righe.push({
      pannello_id: p.id, ordine: i, analita_id: analitaId(r.analita, 'pannello ' + p.n), spec: vuoto(r.spec),
    }));
  });

  const allegati = (lista, chiave, padreId) => (lista || []).forEach((a, i) => {
    controllaCampi('allegati', a, 'allegato ' + a.id);
    R.allegati.push({
      id: a.id, persona_id: personaId, evento_id: chiave === 'e' ? padreId : null, scadenza_id: chiave === 's' ? padreId : null,
      ordine: i, etichetta: vuoto(a.label), nome_file: vuoto(a.nomeFile), chiave: nul(a.chiave), mime: vuoto(a.mime),
      byte: num(a.byte), sha256: nul(a.sha256), valido_fino: nul(a.validoFino), drive_url: vuoto(a.driveUrl), caricato: nul(a.caricato),
    });
  });

  const coppie = new Set();
  (db.eventi || []).forEach((e) => {
    controllaCampi('eventi', e, 'evento ' + e.id);
    R.eventi.push({
      id: e.id, persona_id: personaId, data: e.data, ora: vuoto(e.ora), tipo: e.tipo, tit: vuoto(e.tit),
      dove: vuoto(e.dove), chi: vuoto(e.chi), medico_id: nul(e.medicoId), testo: vuoto(e.testo),
      /* sottocategoria e' il nome storico di disciplina: si tiene il primo non vuoto */
      disciplina: vuoto(e.disciplina || e.sottocategoria), categoria: vuoto(e.categoria),
      tipo_prestazione: vuoto(e.tipoPrestazione), origine_id: nul(e.origineId),
    });
    (e.aree || []).forEach((a, i) => R.eventi_aree.push({ evento_id: e.id, persona_id: personaId, area_id: a, ordine: i }));
    (e.linkIds || []).forEach((x) => {
      const [a, b] = e.id < x ? [e.id, x] : [x, e.id];
      if (a !== b && !coppie.has(a + '|' + b)) { coppie.add(a + '|' + b); R.eventi_collegati.push({ a, b }); }
    });
    /* formato vecchio: un solo file in e.file/e.driveUrl, senza lista allegati.
       Senza questa conversione il riferimento al referto andrebbe perso. */
    const lista = (e.allegati && e.allegati.length) ? e.allegati
      : (e.file || e.driveUrl) ? [{ id: e.id + '_a0', label: '', nomeFile: vuoto(e.file), driveUrl: vuoto(e.driveUrl) }]
      : [];
    allegati(lista, 'e', e.id);
  });

  (db.misure || []).forEach((m) => {
    controllaCampi('misure', m, 'misura ' + m.id);
    R.misure.push({
      id: m.id, persona_id: personaId, evento_id: nul(m.eventoId), data: m.data, analita_id: analitaId(m.analita, 'misura ' + m.id),
      spec: vuoto(m.spec), valore: num(m.valore), testo: vuoto(m.testo), um: vuoto(m.um), min: num(m.min), max: num(m.max), lab: vuoto(m.lab),
    });
  });

  (db.scadenze || []).forEach((s) => {
    controllaCampi('scadenze', s, 'impegno ' + s.id);
    R.scadenze.push({
      id: s.id, persona_id: personaId, tit: vuoto(s.tit), tipo: vuoto(s.tipo) || 'visita', disciplina: vuoto(s.disciplina),
      data: nul(s.data), entro: nul(s.entro), ora: vuoto(s.ora), dove: vuoto(s.dove), chi: vuoto(s.chi),
      medico_id: nul(s.medicoId), note: vuoto(s.note), porta: vuoto(s.porta), domande: vuoto(s.domande),
      fatto: bool(s.fatto), evento_id: nul(s.eventoId), origine_id: nul(s.origineId), per_id: nul(s.perId),
    });
    (s.aree || []).forEach((a, i) => R.scadenze_aree.push({ scadenza_id: s.id, persona_id: personaId, area_id: a, ordine: i }));
    allegati(s.allegati, 's', s.id);
  });

  const farmacoPerNome = {};
  (db.farmaci || []).forEach((f) => {
    controllaCampi('farmaci', f, 'medicina ' + f.n);
    farmacoPerNome[f.n] = f.id;
    R.farmaci.push({
      id: f.id, persona_id: personaId, nome: f.n, principio: vuoto(f.pa), perche: vuoto(f.perche), dose: vuoto(f.dose),
      freq: vuoto(f.freq), orari_json: JSON.stringify(f.orari || []), sett: vuoto(f.sett), nota: vuoto(f.nota),
      dal: vuoto(f.dal), fine: vuoto(f.fine), trattamento: vuoto(f.trattamento), unita: vuoto(f.unita), font_id: nul(f.fontId),
      conteggio_q: f.conteggio ? num(f.conteggio.q) : null, conteggio_data: f.conteggio ? nul(f.conteggio.data) : null,
      sospeso_data: f.sospeso ? nul(f.sospeso.data) : null, sospeso_motivo: f.sospeso ? vuoto(f.sospeso.motivo) : '',
    });
    (f.aree || []).forEach((a, i) => R.farmaci_aree.push({ farmaco_id: f.id, persona_id: personaId, area_id: a, ordine: i }));
    (f.fasi || []).forEach((fa, i) => {
      controllaCampi('fasi', fa, 'fase di ' + f.n);
      R.farmaci_fasi.push({
        id: fa.id || f.id + '_f' + i, farmaco_id: f.id, dal: fa.dal, dose: vuoto(fa.dose), freq: vuoto(fa.freq),
        nota: vuoto(fa.nota), font_id: nul(fa.fontId), sospesa: bool(fa.sospesa), causa: vuoto(fa.causa),
      });
    });
  });

  /* il registro dosi oggi e' indicizzato per NOME del farmaco: lo si aggancia
     all'id. Una voce che punta a un farmaco non piu' esistente si segnala. */
  Object.entries(db.log || {}).forEach(([k, v]) => {
    const [giorno, nome, ...resto] = k.split('|');
    const fid = farmacoPerNome[nome];
    if (!fid) throw new Error('Dose registrata per una medicina che non esiste piu: ' + k);
    R.dosi_prese.push({ farmaco_id: fid, giorno, slot: resto.join('|'), ts: v && v.ts ? v.ts : ora, chi: v && v.chi ? v.chi : '' });
  });

  (db.problemi || []).forEach((p) => {
    controllaCampi('problemi', p, 'condizione ' + p.n);
    R.problemi.push({
      id: p.id, persona_id: personaId, nome: p.n, area_id: p.area, disciplina: vuoto(p.disciplina || p.sottocategoria),
      dal: vuoto(p.dal), stato: vuoto(p.stato) || 'attivo', tipo_esito: vuoto(p.tipoEsito), note: vuoto(p.note), font_id: nul(p.fontId),
    });
  });
  (db.presidi || []).forEach((p) => {
    controllaCampi('presidi', p, 'presidio ' + p.n);
    R.presidi.push({
      id: p.id, persona_id: personaId, nome: p.n, tipo: vuoto(p.tipo), lato: vuoto(p.lato), dal: vuoto(p.dal),
      garanzia: vuoto(p.garanzia), fornitore: vuoto(p.fornitore), note: vuoto(p.note), area_id: nul((p.aree || [])[0]),
    });
  });
  (db.monitoraggi || []).forEach((m) => {
    controllaCampi('monitoraggi', m, 'monitoraggio ' + m.id);
    R.monitoraggi.push({
      id: m.id, persona_id: personaId, analita_id: analitaId(m.analita, 'monitoraggio ' + m.id), spec: vuoto(m.spec),
      operatore: m.operatore || '>', soglia: num(m.soglia), descrizione: vuoto(m.descrizione), attivo: bool(m.attivo !== false),
    });
  });
  return R;
}

/* ------------------------------------------------------------------------- */

const per = (righe, campo) => {
  const o = {};
  for (const r of righe || []) (o[r[campo]] = o[r[campo]] || []).push(r);
  for (const k in o) o[k].sort((a, b) => (a.ordine || 0) - (b.ordine || 0));
  return o;
};
const valoreNum = (v) => (v === null || v === undefined ? null : v);

export function daRighe(R) {
  const p = R.persone[0];
  const nomeAnalita = {};
  for (const a of R.analiti || []) nomeAnalita[a.id] = a.nome;
  const areeEv = per(R.eventi_aree, 'evento_id'), areeSc = per(R.scadenze_aree, 'scadenza_id'), areeFa = per(R.farmaci_aree, 'farmaco_id');
  const allEv = per((R.allegati || []).filter((a) => a.evento_id), 'evento_id');
  const allSc = per((R.allegati || []).filter((a) => a.scadenza_id), 'scadenza_id');
  const righePan = per(R.pannelli_righe, 'pannello_id');
  const fasi = per(R.farmaci_fasi, 'farmaco_id');
  const link = {};
  for (const c of R.eventi_collegati || []) { (link[c.a] = link[c.a] || []).push(c.b); (link[c.b] = link[c.b] || []).push(c.a); }
  const allegato = (a) => {
    const o = { id: a.id, label: a.etichetta, nomeFile: a.nome_file, driveUrl: a.drive_url, validoFino: a.valido_fino || '' };
    if (a.chiave) { o.chiave = a.chiave; o.mime = a.mime; o.byte = a.byte; o.sha256 = a.sha256; o.caricato = a.caricato; }
    return o;
  };
  const nomeFarmaco = {};
  for (const f of R.farmaci || []) nomeFarmaco[f.id] = f.nome;

  const db = {
    v: p.schema_app,
    lastModified: Date.parse(p.modificato),
    profilo: {
      nome: p.nome, cognome: p.cognome, nato: p.nato || '', gruppo: p.gruppo_sanguigno, allergie: p.allergie,
      contatti: p.contatti, riassunto: p.riassunto, riassuntoPaziente: p.riassunto_paziente,
      codiceFiscale: p.codice_fiscale, medicoDiBase: p.mdb_nome,
      emergenza: (R.contatti_emergenza || []).slice().sort((a, b) => a.ordine - b.ordine).map((c) => ({ n: c.nome, tel: c.tel })),
      indirizzo: p.indirizzo, telefono: p.telefono,
      medicoInfo: { nome: p.mdb_nome, indirizzo: p.mdb_indirizzo, telefono: p.mdb_telefono, cellulare: p.mdb_cellulare },
    },
    aree: (R.aree || []).slice().sort((a, b) => a.ordine - b.ordine).map((a) => ({ id: a.id, n: a.nome, colore: a.colore, gruppo: a.gruppo })),
    analiti: (R.analiti || []).map((a) => {
      const o = {
        id: a.id, n: a.nome, comune: a.comune, spiega: a.spiega, area: a.area_id, disciplina: a.disciplina, tipo: a.tipo,
        um: a.um, min: valoreNum(a.min), max: valoreNum(a.max), dir: a.dir, lato_richiesto: !!a.lato_richiesto,
      };
      if (a.cut !== null || a.tipo === 'punteggio') o.cut = valoreNum(a.cut);
      if (a.scala_json !== null) { o.scala = JSON.parse(a.scala_json); o.norma = a.norma; }
      if (a.max_scala !== null || a.scala_json !== null) o.maxScala = valoreNum(a.max_scala);
      return o;
    }),
    pannelli: (R.pannelli || []).map((x) => ({
      id: x.id, n: x.nome, umano: x.umano, area: x.area_id, disciplina: x.disciplina,
      righe: (righePan[x.id] || []).map((r) => ({ analita: nomeAnalita[r.analita_id], spec: r.spec })),
    })),
    misure: (R.misure || []).map((m) => ({
      id: m.id, eventoId: m.evento_id || '', data: m.data, analita: nomeAnalita[m.analita_id], spec: m.spec,
      valore: valoreNum(m.valore), testo: m.testo, um: m.um, min: valoreNum(m.min), max: valoreNum(m.max), lab: m.lab,
    })),
    eventi: (R.eventi || []).map((e) => {
      const al = (allEv[e.id] || []).map(allegato);
      return {
        id: e.id, data: e.data, ora: e.ora, tipo: e.tipo, tit: e.tit, dove: e.dove, chi: e.chi, medicoId: e.medico_id || '',
        testo: e.testo, aree: (areeEv[e.id] || []).map((x) => x.area_id), disciplina: e.disciplina, sottocategoria: e.disciplina,
        categoria: e.categoria, tipoPrestazione: e.tipo_prestazione, allegati: al,
        /* retaggio: l'app legge ancora file/driveUrl come «primo allegato» */
        file: al[0] ? al[0].nomeFile : '', driveUrl: al[0] ? al[0].driveUrl : '',
        origineId: e.origine_id || '', linkIds: (link[e.id] || []).slice().sort(),
      };
    }),
    scadenze: (R.scadenze || []).map((s) => ({
      id: s.id, tit: s.tit, tipo: s.tipo, aree: (areeSc[s.id] || []).map((x) => x.area_id), disciplina: s.disciplina,
      data: s.data || '', entro: s.entro || '', ora: s.ora, dove: s.dove, chi: s.chi, medicoId: s.medico_id || '',
      note: s.note, porta: s.porta, domande: s.domande, allegati: (allSc[s.id] || []).map(allegato), fatto: !!s.fatto,
      eventoId: s.evento_id || '', origineId: s.origine_id || '', perId: s.per_id || '',
    })),
    farmaci: (R.farmaci || []).map((f) => ({
      id: f.id, n: f.nome, pa: f.principio, perche: f.perche, dose: f.dose, freq: f.freq, orari: JSON.parse(f.orari_json),
      sett: f.sett, nota: f.nota, dal: f.dal, fine: f.fine, trattamento: f.trattamento, aree: (areeFa[f.id] || []).map((x) => x.area_id),
      fontId: f.font_id || '', unita: f.unita,
      conteggio: f.conteggio_q !== null ? { q: f.conteggio_q, data: f.conteggio_data || '' } : null,
      sospeso: f.sospeso_data ? { data: f.sospeso_data, motivo: f.sospeso_motivo } : null,
      fasi: (fasi[f.id] || []).slice().sort((a, b) => a.dal.localeCompare(b.dal)).map((x) => ({
        id: x.id, dal: x.dal, dose: x.dose, freq: x.freq, fontId: x.font_id || '', nota: x.nota, sospesa: !!x.sospesa, causa: x.causa,
      })),
    })),
    problemi: (R.problemi || []).map((x) => ({
      id: x.id, n: x.nome, area: x.area_id, disciplina: x.disciplina, sottocategoria: x.disciplina, dal: x.dal,
      stato: x.stato, tipoEsito: x.tipo_esito, note: x.note, fontId: x.font_id || '',
    })),
    presidi: (R.presidi || []).map((x) => ({
      id: x.id, n: x.nome, tipo: x.tipo, lato: x.lato, dal: x.dal, garanzia: x.garanzia, fornitore: x.fornitore, note: x.note,
      aree: x.area_id ? [x.area_id] : [],
    })),
    medici: (R.medici || []).map((m) => ({
      id: m.id, nome: m.nome, specialita: m.specialita, struttura: m.struttura, tel: m.tel, email: m.email, note: m.note,
      cell: m.cell, indirizzo: m.indirizzo, strutturaIndirizzo: m.struttura_indirizzo, strutturaTel: m.struttura_tel,
      orari: m.orari, sito: m.sito,
    })),
    monitoraggi: (R.monitoraggi || []).map((m) => ({
      id: m.id, analita: nomeAnalita[m.analita_id], spec: m.spec, operatore: m.operatore, soglia: m.soglia,
      descrizione: m.descrizione, attivo: !!m.attivo,
    })),
    log: {},
    alias: {},
    discipline: {},
  };
  for (const d of R.dosi_prese || []) db.log[d.giorno + '|' + nomeFarmaco[d.farmaco_id] + '|' + d.slot] = { ts: d.ts, chi: d.chi };
  for (const a of R.alias_analiti || []) db.alias[a.alias] = nomeAnalita[a.analita_id];
  for (const d of R.discipline_extra || []) (db.discipline[d.area_id] = db.discipline[d.area_id] || []).push(d.nome);
  return db;
}
