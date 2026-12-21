-- =============================================================================
-- Quadro — terapie a cicli che si fanno in ospedale (0060, 21/12/2026; doc 40, mockup TC1–TC7)
-- =============================================================================
-- Prima una chemioterapia era una fila di eventi scollegati: niente schema, niente «ciclo 3 di 6», e un rinvio andava
-- rifatto a mano su esami e medicine. Lo schema si ricopia dalla lettera: nessun calcolo di dose, nessun giudizio (regola 5).

CREATE TABLE terapie (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  nome        TEXT NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 120),
  genere      TEXT NOT NULL CHECK (genere IN ('chemio', 'immuno', 'radio', 'infusione', 'altro')),
  farmaci     TEXT NOT NULL DEFAULT '' CHECK (length(farmaci) <= 1000),   -- com'è scritto nella lettera
  -- ogni quanto: un giorno ogni N, più giorni dentro ogni ciclo, tutti i giorni feriali, di volta in volta
  ritmo       TEXT NOT NULL CHECK (ritmo IN ('ogni', 'giorni', 'feriali', 'volta')),
  ogni        INTEGER CHECK (ogni IS NULL OR ogni BETWEEN 2 AND 366),
  giorni      TEXT NOT NULL DEFAULT '' CHECK (giorni NOT GLOB '*[^0-9,]*'),  -- «1,8»: i giorni del ciclo in cui si fa
  cicli       INTEGER CHECK (cicli IS NULL OR cicli BETWEEN 1 AND 99),       -- NULL: non si sa quanti
  dal         TEXT CHECK (dal IS NULL OR dal GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  sedute      TEXT NOT NULL DEFAULT 'prossima' CHECK (sedute IN ('prossima', 'tutte')),
  ora         TEXT NOT NULL DEFAULT '',
  dove        TEXT NOT NULL DEFAULT '' CHECK (length(dove) <= 200),
  accompagna  TEXT NOT NULL DEFAULT '' CHECK (length(accompagna) <= 200),
  medico_id   TEXT REFERENCES medici(id) ON DELETE SET NULL,
  origine_id  TEXT REFERENCES eventi(id) ON DELETE SET NULL,                 -- la visita che l'ha decisa
  note        TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  finita      TEXT CHECK (finita IS NULL OR finita GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  finita_nota TEXT NOT NULL DEFAULT '' CHECK (length(finita_nota) <= 500 AND (finita_nota = '' OR finita IS NOT NULL)),
  creato      TEXT NOT NULL,
  CHECK (ritmo NOT IN ('ogni', 'giorni') OR ogni IS NOT NULL),
  CHECK (ritmo <> 'giorni' OR giorni <> '')
);
CREATE INDEX terapie_persona ON terapie(persona_id);

-- Ogni seduta. «data» è la previsione dello schema: quando la seduta è in agenda vale il giorno dell'impegno, quando è fatta
-- quello dell'evento. Una previsione può non avere data («non lo so ancora»).
CREATE TABLE terapia_sedute (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  terapia_id  TEXT NOT NULL REFERENCES terapie(id) ON DELETE CASCADE,
  ciclo       INTEGER NOT NULL CHECK (ciclo BETWEEN 1 AND 999),
  giorno      INTEGER NOT NULL DEFAULT 1 CHECK (giorno BETWEEN 1 AND 366),
  data        TEXT CHECK (data IS NULL OR data GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  scadenza_id TEXT REFERENCES scadenze(id) ON DELETE SET NULL,
  evento_id   TEXT REFERENCES eventi(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX terapia_sedute_una ON terapia_sedute(terapia_id, ciclo, giorno);
CREATE UNIQUE INDEX terapia_sedute_scadenza ON terapia_sedute(scadenza_id) WHERE scadenza_id IS NOT NULL;
CREATE UNIQUE INDEX terapia_sedute_evento ON terapia_sedute(evento_id) WHERE evento_id IS NOT NULL;

-- Le cose da fare prima di ogni seduta («esami del sangue, 3 giorni prima»).
CREATE TABLE terapia_prima (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  terapia_id  TEXT NOT NULL REFERENCES terapie(id) ON DELETE CASCADE,
  tit         TEXT NOT NULL CHECK (length(trim(tit)) BETWEEN 1 AND 200),
  tipo        TEXT NOT NULL DEFAULT 'esame' CHECK (tipo IN ('esame', 'altro')),
  giorni      INTEGER NOT NULL DEFAULT 0 CHECK (giorni BETWEEN 0 AND 60)
);
CREATE INDEX terapia_prima_terapia ON terapia_prima(terapia_id);

-- Le medicine di casa legate alle sedute: «dal giorno dopo, per 3 giorni». La medicina sta nella lista delle cure, qui c'è solo quando.
CREATE TABLE terapia_medicine (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  terapia_id  TEXT NOT NULL REFERENCES terapie(id) ON DELETE CASCADE,
  farmaco_id  TEXT NOT NULL REFERENCES farmaci(id) ON DELETE CASCADE,
  dopo        INTEGER NOT NULL DEFAULT 1 CHECK (dopo BETWEEN -14 AND 60),   -- 0 = lo stesso giorno, -1 = il giorno prima
  per         INTEGER NOT NULL DEFAULT 1 CHECK (per BETWEEN 1 AND 60)
);
CREATE UNIQUE INDEX terapia_medicine_una ON terapia_medicine(farmaco_id);

-- Dopo un rinvio: cosa si fa di ogni cosa legata a quella seduta. Comincia sempre «da_decidere»; finché non si decide, i
-- promemoria di una medicina stanno fermi.
CREATE TABLE terapia_scelte (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  seduta_id   TEXT NOT NULL REFERENCES terapia_sedute(id) ON DELETE CASCADE,
  cosa        TEXT NOT NULL CHECK (cosa IN ('medicina', 'impegno', 'accompagna')),
  farmaco_id  TEXT REFERENCES farmaci(id) ON DELETE CASCADE,
  scadenza_id TEXT REFERENCES scadenze(id) ON DELETE CASCADE,
  era         TEXT CHECK (era IS NULL OR era GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),   -- il giorno di prima del rinvio
  fissato     INTEGER NOT NULL DEFAULT 0 CHECK (fissato IN (0, 1)),          -- 1: «era» era un appuntamento preso
  distanza    INTEGER NOT NULL DEFAULT 0 CHECK (distanza BETWEEN -400 AND 400), -- giorni dalla seduta, prima del rinvio
  esito       TEXT NOT NULL DEFAULT 'da_decidere'
              CHECK (esito IN ('da_decidere', 'chiedere', 'resta', 'distanza', 'giorno', 'non_serve', 'vale', 'rifare')),
  dal         TEXT CHECK (dal IS NULL OR dal GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  creato      TEXT NOT NULL,
  CHECK ((cosa = 'medicina') = (farmaco_id IS NOT NULL)),
  CHECK ((cosa = 'impegno') = (scadenza_id IS NOT NULL)),
  -- una medicina decisa ha il suo primo giorno: senza, i promemoria non saprebbero quando partire
  CHECK (cosa <> 'medicina' OR esito NOT IN ('resta', 'distanza', 'giorno') OR dal IS NOT NULL),
  CHECK (cosa = 'impegno' OR esito NOT IN ('vale', 'rifare')),
  CHECK (esito IN ('resta', 'distanza', 'giorno', 'rifare') OR dal IS NULL)
);
CREATE UNIQUE INDEX terapia_scelte_medicina ON terapia_scelte(seduta_id, farmaco_id) WHERE farmaco_id IS NOT NULL;
CREATE UNIQUE INDEX terapia_scelte_impegno ON terapia_scelte(seduta_id, scadenza_id) WHERE scadenza_id IS NOT NULL;
CREATE UNIQUE INDEX terapia_scelte_accompagna ON terapia_scelte(seduta_id) WHERE cosa = 'accompagna';

-- Anche una terapia tolta va nel cestino per 30 giorni, con le sue sedute in agenda. SQLite non cambia un CHECK: la tabella si
-- rifà com'era (nessuna altra tabella la richiama).
CREATE TABLE cestino_nuovo (
  id              TEXT PRIMARY KEY,
  persona_id      TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  tabella         TEXT NOT NULL CHECK (tabella IN ('eventi','allegati','farmaci','scadenze','misure','problemi','terapie')),
  riga_id         TEXT NOT NULL,
  titolo          TEXT NOT NULL DEFAULT '',
  righe           TEXT NOT NULL CHECK (json_valid(righe) AND json_type(righe) = 'array'),
  file            TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(file) AND json_type(file) = 'array'),
  tolto_da        TEXT NOT NULL REFERENCES utenti(id),
  tolto           TEXT NOT NULL CHECK (tolto GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*'),
  scade           TEXT NOT NULL CHECK (scade > tolto),
  rimesso         TEXT,
  rimesso_da      TEXT REFERENCES utenti(id),
  CHECK ((rimesso IS NULL) = (rimesso_da IS NULL))
);
INSERT INTO cestino_nuovo (id, persona_id, tabella, riga_id, titolo, righe, file, tolto_da, tolto, scade, rimesso, rimesso_da)
  SELECT id, persona_id, tabella, riga_id, titolo, righe, file, tolto_da, tolto, scade, rimesso, rimesso_da FROM cestino;
DROP TABLE cestino;
ALTER TABLE cestino_nuovo RENAME TO cestino;
CREATE INDEX cestino_persona ON cestino(persona_id, tolto);
CREATE INDEX cestino_scade ON cestino(scade) WHERE rimesso IS NULL;
