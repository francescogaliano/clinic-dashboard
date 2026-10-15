-- =============================================================================
-- Quadro clinico — schema del database, versione 1
-- =============================================================================
-- Principi (vedi docs/03-DECISIONI-E-PERCHE.md):
--
-- 1. PORTABILITA'. SQL standard, compatibile con SQLite (Cloudflare D1) e con
--    Postgres. Niente funzioni proprietarie. Date come testo ISO 'AAAA-MM-GG',
--    booleani come 0/1, liste piccole (orari, scala) come JSON in TEXT.
--    Migrare = esportare le righe e reimportarle, senza riprogettare nulla.
--
-- 2. I FILE NON SI PUNTANO MAI CON UN URL DEL FORNITORE. Un allegato ha una
--    chiave logica (es. persone/<id>/allegati/<id>.pdf) e un'impronta SHA-256.
--    L'indirizzo vero lo costruisce l'API al momento. Spostare i file su un
--    altro storage = copiarli con le stesse chiavi; il database non cambia.
--
-- 3. LE REGOLE STANNO QUI, NON SOLO NEL BROWSER. Ogni errore di modello che
--    ci e' gia' costato dati diventa un vincolo che il database rifiuta da solo.
--
-- 4. GLI ID ESISTENTI SI CONSERVANO. Le stringhe generate da uid() nell'app
--    restano le chiavi: nessuna rinumerazione, i collegamenti restano validi.
--
-- 5. TUTTO E' DI UNA PERSONA SEGUITA. Ogni tabella ha persona_id: e' cio' che
--    permette piu' pazienti, e domani piu' famiglie, senza cambiare struttura.
-- =============================================================================

-- Le chiavi esterne sono attive di default su D1; in Postgres sempre.
-- I timestamp li scrive l'API (ISO 8601 UTC): niente default dipendenti dal dialetto.

-- -----------------------------------------------------------------------------
-- Persone seguite e chi puo' accedervi
-- -----------------------------------------------------------------------------
CREATE TABLE persone (
  id                  TEXT PRIMARY KEY,
  nome                TEXT NOT NULL,
  cognome             TEXT NOT NULL DEFAULT '',
  nato                TEXT CHECK (nato IS NULL OR nato GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  codice_fiscale      TEXT NOT NULL DEFAULT '',
  gruppo_sanguigno    TEXT NOT NULL DEFAULT '',
  allergie            TEXT NOT NULL DEFAULT '',
  indirizzo           TEXT NOT NULL DEFAULT '',
  telefono            TEXT NOT NULL DEFAULT '',
  contatti            TEXT NOT NULL DEFAULT '',
  riassunto           TEXT NOT NULL DEFAULT '',
  riassunto_paziente  TEXT NOT NULL DEFAULT '',
  -- medico di base: testo libero, come oggi nel profilo
  mdb_nome            TEXT NOT NULL DEFAULT '',
  mdb_indirizzo       TEXT NOT NULL DEFAULT '',
  mdb_telefono        TEXT NOT NULL DEFAULT '',
  mdb_cellulare       TEXT NOT NULL DEFAULT '',
  schema_app          INTEGER NOT NULL DEFAULT 17,   -- versione del modello dell'app (DB.v)
  creato              TEXT NOT NULL,
  modificato          TEXT NOT NULL
);

-- Chi puo' vedere/modificare una persona. L'email e' l'identita' che arriva
-- dal sistema di login (oggi Cloudflare Access, domani qualunque altro).
CREATE TABLE accessi (
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  email       TEXT NOT NULL,
  ruolo       TEXT NOT NULL DEFAULT 'scrive' CHECK (ruolo IN ('legge','scrive','admin')),
  PRIMARY KEY (persona_id, email)
);

CREATE TABLE contatti_emergenza (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  ordine      INTEGER NOT NULL DEFAULT 0,
  nome        TEXT NOT NULL DEFAULT '',
  tel         TEXT NOT NULL DEFAULT ''
);

-- -----------------------------------------------------------------------------
-- Tassonomia
-- -----------------------------------------------------------------------------
-- gruppo separa i distretti del corpo dagli scopi trasversali (certificati,
-- prevenzione) SOLO negli elenchi: non e' un livello di gerarchia.
CREATE TABLE aree (
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  id          TEXT NOT NULL,
  nome        TEXT NOT NULL,
  colore      TEXT NOT NULL DEFAULT '#64748b',
  gruppo      TEXT NOT NULL DEFAULT 'corpo' CHECK (gruppo IN ('corpo','trasversale')),
  ordine      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (persona_id, id)
);

-- Discipline aggiunte a mano (DB.discipline). Quelle di base stanno nel codice.
CREATE TABLE discipline_extra (
  persona_id  TEXT NOT NULL,
  area_id     TEXT NOT NULL,
  nome        TEXT NOT NULL,
  PRIMARY KEY (persona_id, area_id, nome),
  FOREIGN KEY (persona_id, area_id) REFERENCES aree(persona_id, id) ON DELETE CASCADE
);

-- -----------------------------------------------------------------------------
-- Professionisti
-- -----------------------------------------------------------------------------
CREATE TABLE medici (
  id                    TEXT PRIMARY KEY,
  persona_id            TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  nome                  TEXT NOT NULL,
  specialita            TEXT NOT NULL DEFAULT '',
  tel                   TEXT NOT NULL DEFAULT '',
  cell                  TEXT NOT NULL DEFAULT '',
  email                 TEXT NOT NULL DEFAULT '',
  sito                  TEXT NOT NULL DEFAULT '',
  indirizzo             TEXT NOT NULL DEFAULT '',
  struttura             TEXT NOT NULL DEFAULT '',
  struttura_indirizzo   TEXT NOT NULL DEFAULT '',
  struttura_tel         TEXT NOT NULL DEFAULT '',
  orari                 TEXT NOT NULL DEFAULT '',
  note                  TEXT NOT NULL DEFAULT ''
);

-- -----------------------------------------------------------------------------
-- Parametri (analiti)
-- -----------------------------------------------------------------------------
-- Oggi un parametro e' identificato dal NOME, e misure/pannelli/monitoraggi lo
-- puntano per stringa: rinominare voleva dire propagare ovunque. Qui ha un id;
-- il nome resta unico per persona, ma rinominare tocca una riga sola.
CREATE TABLE analiti (
  id              TEXT PRIMARY KEY,
  persona_id      TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  nome            TEXT NOT NULL,
  comune          TEXT NOT NULL DEFAULT '',
  spiega          TEXT NOT NULL DEFAULT '',
  area_id         TEXT NOT NULL,
  disciplina      TEXT NOT NULL DEFAULT '',
  tipo            TEXT NOT NULL CHECK (tipo IN ('numero','punteggio','categoria','testo')),
  um              TEXT NOT NULL DEFAULT '',
  min             REAL,
  max             REAL,
  cut             REAL,                      -- soglia, solo per 'punteggio'
  dir             TEXT CHECK (dir IS NULL OR dir IN ('dentro','alto','basso')),
  scala_json      TEXT,                      -- ["nessuna","lieve",...], solo per 'categoria'
  max_scala       REAL,
  norma           INTEGER,                   -- indice di normalita' nella scala
  lato_richiesto  INTEGER NOT NULL DEFAULT 0 CHECK (lato_richiesto IN (0,1)),
  UNIQUE (persona_id, nome),
  FOREIGN KEY (persona_id, area_id) REFERENCES aree(persona_id, id)
);

-- Sinonimi imparati dall'uso (DB.alias)
CREATE TABLE alias_analiti (
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  alias       TEXT NOT NULL,
  analita_id  TEXT NOT NULL REFERENCES analiti(id) ON DELETE CASCADE,
  PRIMARY KEY (persona_id, alias)
);

CREATE TABLE pannelli (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  nome        TEXT NOT NULL,
  umano       TEXT NOT NULL DEFAULT '',
  area_id     TEXT NOT NULL,
  disciplina  TEXT NOT NULL DEFAULT '',
  FOREIGN KEY (persona_id, area_id) REFERENCES aree(persona_id, id)
);

CREATE TABLE pannelli_righe (
  pannello_id  TEXT NOT NULL REFERENCES pannelli(id) ON DELETE CASCADE,
  ordine       INTEGER NOT NULL,
  analita_id   TEXT NOT NULL REFERENCES analiti(id) ON DELETE CASCADE,
  spec         TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (pannello_id, ordine)
);

-- -----------------------------------------------------------------------------
-- Eventi: referti, visite, esami, imaging, terapie, note
-- -----------------------------------------------------------------------------
CREATE TABLE eventi (
  id                TEXT PRIMARY KEY,
  persona_id        TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  data              TEXT NOT NULL CHECK (data GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  ora               TEXT NOT NULL DEFAULT '',
  tipo              TEXT NOT NULL CHECK (tipo IN ('visita','esame','imaging','terapia','nota')),
  tit               TEXT NOT NULL DEFAULT '',
  dove              TEXT NOT NULL DEFAULT '',
  chi               TEXT NOT NULL DEFAULT '',
  medico_id         TEXT REFERENCES medici(id) ON DELETE SET NULL,
  testo             TEXT NOT NULL DEFAULT '',     -- mai troncato: TEXT non ha limite pratico
  disciplina        TEXT NOT NULL DEFAULT '',
  categoria         TEXT NOT NULL DEFAULT '',
  tipo_prestazione  TEXT NOT NULL DEFAULT '',
  origine_id        TEXT REFERENCES eventi(id) ON DELETE SET NULL   -- l'evento che lo ha causato
);
CREATE INDEX eventi_persona_data ON eventi(persona_id, data);

CREATE TABLE eventi_aree (
  evento_id   TEXT NOT NULL REFERENCES eventi(id) ON DELETE CASCADE,
  persona_id  TEXT NOT NULL,
  area_id     TEXT NOT NULL,
  ordine      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (evento_id, area_id),
  FOREIGN KEY (persona_id, area_id) REFERENCES aree(persona_id, id)
);

-- Collegamenti simmetrici fatti a mano (linkIds). Una sola riga per coppia.
CREATE TABLE eventi_collegati (
  a  TEXT NOT NULL REFERENCES eventi(id) ON DELETE CASCADE,
  b  TEXT NOT NULL REFERENCES eventi(id) ON DELETE CASCADE,
  PRIMARY KEY (a, b),
  CHECK (a < b)
);

-- -----------------------------------------------------------------------------
-- Misure: i valori
-- -----------------------------------------------------------------------------
CREATE TABLE misure (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  evento_id   TEXT REFERENCES eventi(id) ON DELETE CASCADE,
  data        TEXT NOT NULL CHECK (data GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  analita_id  TEXT NOT NULL REFERENCES analiti(id),   -- niente cascata: non si perde una misura cancellando un parametro
  spec        TEXT NOT NULL DEFAULT '',
  valore      REAL,
  testo       TEXT NOT NULL DEFAULT '',               -- esito qualitativo: «Negativo», «<0.1»
  um          TEXT NOT NULL DEFAULT '',
  min         REAL,
  max         REAL,
  lab         TEXT NOT NULL DEFAULT '',
  CHECK (valore IS NOT NULL OR testo <> '')
);
CREATE INDEX misure_analita_data ON misure(analita_id, data);
CREATE INDEX misure_evento ON misure(evento_id);

-- -----------------------------------------------------------------------------
-- Agenda (scadenze / impegni)
-- -----------------------------------------------------------------------------
-- data  = appuntamento GIA' PRESO.  entro = finestra indicativa «da fare verso».
-- Erano un campo solo: l'errore di modello piu' grosso del progetto. Ora il
-- database rifiuta un impegno che li abbia entrambi.
CREATE TABLE scadenze (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  tit         TEXT NOT NULL,
  tipo        TEXT NOT NULL DEFAULT 'visita',
  disciplina  TEXT NOT NULL DEFAULT '',
  data        TEXT CHECK (data  IS NULL OR data  GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  entro       TEXT CHECK (entro IS NULL OR entro GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  ora         TEXT NOT NULL DEFAULT '',
  dove        TEXT NOT NULL DEFAULT '',
  chi         TEXT NOT NULL DEFAULT '',
  medico_id   TEXT REFERENCES medici(id) ON DELETE SET NULL,
  note        TEXT NOT NULL DEFAULT '',     -- il MOTIVO del controllo
  porta       TEXT NOT NULL DEFAULT '',     -- i DOCUMENTI da portare (mai il motivo)
  domande     TEXT NOT NULL DEFAULT '',
  fatto       INTEGER NOT NULL DEFAULT 0 CHECK (fatto IN (0,1)),
  evento_id   TEXT REFERENCES eventi(id)   ON DELETE SET NULL,  -- l'evento che l'ha soddisfatta
  origine_id  TEXT REFERENCES eventi(id)   ON DELETE SET NULL,  -- la visita che l'ha prescritta
  per_id      TEXT REFERENCES scadenze(id) ON DELETE SET NULL,  -- l'impegno che questo prepara
  CHECK (data IS NULL OR entro IS NULL),
  CHECK (per_id IS NULL OR per_id <> id)
);

CREATE TABLE scadenze_aree (
  scadenza_id  TEXT NOT NULL REFERENCES scadenze(id) ON DELETE CASCADE,
  persona_id   TEXT NOT NULL,
  area_id      TEXT NOT NULL,
  ordine       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (scadenza_id, area_id),
  FOREIGN KEY (persona_id, area_id) REFERENCES aree(persona_id, id)
);

-- -----------------------------------------------------------------------------
-- Allegati: file di referti e impegni
-- -----------------------------------------------------------------------------
-- Il file vive nello storage sotto `chiave`. L'URL NON si salva: lo genera
-- l'API. `sha256` permette di verificare che una migrazione abbia copiato ogni
-- file integro. `drive_url` conserva il vecchio puntamento solo come storia.
CREATE TABLE allegati (
  id           TEXT PRIMARY KEY,
  persona_id   TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  evento_id    TEXT REFERENCES eventi(id)   ON DELETE CASCADE,
  scadenza_id  TEXT REFERENCES scadenze(id) ON DELETE CASCADE,
  ordine       INTEGER NOT NULL DEFAULT 0,
  etichetta    TEXT NOT NULL DEFAULT '',
  nome_file    TEXT NOT NULL DEFAULT '',     -- nome originale, per il download
  chiave       TEXT UNIQUE,                  -- persone/<persona>/allegati/<id>.<ext>; NULL finche' non caricato
  mime         TEXT NOT NULL DEFAULT '',
  byte         INTEGER,
  sha256       TEXT,
  valido_fino  TEXT CHECK (valido_fino IS NULL OR valido_fino GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  drive_url    TEXT NOT NULL DEFAULT '',     -- solo storico, mai usato per servire il file
  caricato     TEXT,
  CHECK ((evento_id IS NOT NULL) + (scadenza_id IS NOT NULL) = 1)
);

-- -----------------------------------------------------------------------------
-- Medicine
-- -----------------------------------------------------------------------------
CREATE TABLE farmaci (
  id               TEXT PRIMARY KEY,
  persona_id       TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  nome             TEXT NOT NULL,
  principio        TEXT NOT NULL DEFAULT '',
  perche           TEXT NOT NULL DEFAULT '',
  dose             TEXT NOT NULL DEFAULT '',
  freq             TEXT NOT NULL DEFAULT '',
  orari_json       TEXT NOT NULL DEFAULT '[]',
  sett             TEXT NOT NULL DEFAULT '',
  nota             TEXT NOT NULL DEFAULT '',
  dal              TEXT NOT NULL DEFAULT '',
  fine             TEXT NOT NULL DEFAULT '',
  trattamento      TEXT NOT NULL DEFAULT '',
  unita            TEXT NOT NULL DEFAULT '',
  font_id          TEXT REFERENCES eventi(id) ON DELETE SET NULL,  -- la visita che l'ha prescritta
  conteggio_q      REAL,
  conteggio_data   TEXT,
  sospeso_data     TEXT,      -- chiusura DEFINITIVA della terapia
  sospeso_motivo   TEXT NOT NULL DEFAULT ''
);

CREATE TABLE farmaci_aree (
  farmaco_id  TEXT NOT NULL REFERENCES farmaci(id) ON DELETE CASCADE,
  persona_id  TEXT NOT NULL,
  area_id     TEXT NOT NULL,
  ordine      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (farmaco_id, area_id),
  FOREIGN KEY (persona_id, area_id) REFERENCES aree(persona_id, id)
);

-- Scalini di dose: ognuno vale dalla sua data fino al successivo.
-- Due scalini con la stessa data si sovrascrivevano in silenzio («tre righe
-- inserite, una sopravvissuta»): ora il database lo rifiuta.
CREATE TABLE farmaci_fasi (
  id          TEXT PRIMARY KEY,
  farmaco_id  TEXT NOT NULL REFERENCES farmaci(id) ON DELETE CASCADE,
  dal         TEXT NOT NULL CHECK (dal GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  dose        TEXT NOT NULL DEFAULT '',
  freq        TEXT NOT NULL DEFAULT '',
  nota        TEXT NOT NULL DEFAULT '',
  font_id     TEXT REFERENCES eventi(id) ON DELETE SET NULL,  -- la visita che ha cambiato la dose
  sospesa     INTEGER NOT NULL DEFAULT 0 CHECK (sospesa IN (0,1)),  -- pausa TEMPORANEA
  causa       TEXT NOT NULL DEFAULT '',
  UNIQUE (farmaco_id, dal)
);

-- Registro delle dosi prese. Oggi la chiave e' «giorno|NOME farmaco|slot»:
-- qui punta all'id, cosi' rinominare una medicina non perde lo storico.
CREATE TABLE dosi_prese (
  farmaco_id  TEXT NOT NULL REFERENCES farmaci(id) ON DELETE CASCADE,
  giorno      TEXT NOT NULL CHECK (giorno GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  slot        TEXT NOT NULL,          -- orario («08:00») o «bisogno<timestamp>»
  ts          TEXT NOT NULL,
  chi         TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (farmaco_id, giorno, slot)
);

-- -----------------------------------------------------------------------------
-- Condizioni, apparecchi, monitoraggi
-- -----------------------------------------------------------------------------
CREATE TABLE problemi (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  nome        TEXT NOT NULL,
  area_id     TEXT NOT NULL,
  disciplina  TEXT NOT NULL DEFAULT '',
  dal         TEXT NOT NULL DEFAULT '',
  stato       TEXT NOT NULL DEFAULT 'attivo',
  tipo_esito  TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  font_id     TEXT REFERENCES eventi(id) ON DELETE SET NULL,  -- il referto dove e' emerso
  FOREIGN KEY (persona_id, area_id) REFERENCES aree(persona_id, id)
);

CREATE TABLE presidi (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  nome        TEXT NOT NULL,
  tipo        TEXT NOT NULL DEFAULT '',
  lato        TEXT NOT NULL DEFAULT '',
  dal         TEXT NOT NULL DEFAULT '',
  garanzia    TEXT NOT NULL DEFAULT '',
  fornitore   TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  area_id     TEXT,
  FOREIGN KEY (persona_id, area_id) REFERENCES aree(persona_id, id)
);

CREATE TABLE monitoraggi (
  id           TEXT PRIMARY KEY,
  persona_id   TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  analita_id   TEXT NOT NULL REFERENCES analiti(id) ON DELETE CASCADE,
  spec         TEXT NOT NULL DEFAULT '',
  operatore    TEXT NOT NULL DEFAULT '>' CHECK (operatore IN ('>','>=','<','<=','=')),
  soglia       REAL NOT NULL,
  descrizione  TEXT NOT NULL DEFAULT '',
  attivo       INTEGER NOT NULL DEFAULT 1 CHECK (attivo IN (0,1))
);

-- -----------------------------------------------------------------------------
-- Registro delle modifiche: chi ha cambiato cosa e quando.
-- Serve a ricostruire, non a ripristinare (per quello ci sono i backup).
-- -----------------------------------------------------------------------------
CREATE TABLE registro (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL,
  quando      TEXT NOT NULL,
  chi         TEXT NOT NULL,
  azione      TEXT NOT NULL,          -- es. 'salva', 'fondi-eventi', 'import'
  dettaglio   TEXT NOT NULL DEFAULT ''   -- JSON: quante righe toccate per tabella
);
