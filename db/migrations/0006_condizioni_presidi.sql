-- 0006: le regole di condizioni e presidi passano nel database (regola 4).
--
-- In 0002 `problemi.stato` e `tipo_esito` erano testo libero e le date di
-- presidi e condizioni non avevano controllo: un errore di battitura («Attivo»,
-- «risolta») faceva sparire la condizione dalla sintesi, che filtra per stato.
-- Valori ammessi = quelli della vecchia app (legacy/, modulo «condizione»).
--
-- SQLite non aggiunge CHECK a una tabella esistente: la si ricostruisce
-- (nuova tabella, copia, rimozione, cambio nome). Sicuro perche' nessuna
-- tabella punta a problemi o presidi; stessa sintassi in Postgres.
-- Una riga gia' presente con valori fuori elenco fa fallire la migrazione
-- invece di passare in silenzio: va corretta a mano, non indovinata.

CREATE TABLE problemi_0006 (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  nome        TEXT NOT NULL CHECK (nome <> ''),
  area_id     TEXT NOT NULL,
  disciplina  TEXT NOT NULL DEFAULT '',
  dal         TEXT NOT NULL DEFAULT '' CHECK (dal = '' OR dal GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  stato       TEXT NOT NULL DEFAULT 'attivo' CHECK (stato IN ('attivo','cronico','esito','risolto')),
  tipo_esito  TEXT NOT NULL DEFAULT '' CHECK (tipo_esito IN ('','sequela','deficit funzionale','danno d''organo','cronicizzazione','disabilità','altro')),
  note        TEXT NOT NULL DEFAULT '',
  font_id     TEXT REFERENCES eventi(id) ON DELETE SET NULL,  -- il referto dove e' emerso
  FOREIGN KEY (persona_id, area_id) REFERENCES aree(persona_id, id)
);
INSERT INTO problemi_0006 (id, persona_id, nome, area_id, disciplina, dal, stato, tipo_esito, note, font_id)
  SELECT id, persona_id, nome, area_id, disciplina, dal, stato, tipo_esito, note, font_id FROM problemi;
DROP TABLE problemi;
ALTER TABLE problemi_0006 RENAME TO problemi;
CREATE INDEX problemi_persona ON problemi(persona_id);

CREATE TABLE presidi_0006 (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  nome        TEXT NOT NULL CHECK (nome <> ''),
  tipo        TEXT NOT NULL DEFAULT '',
  lato        TEXT NOT NULL DEFAULT '',
  dal         TEXT NOT NULL DEFAULT '' CHECK (dal = '' OR dal GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  garanzia    TEXT NOT NULL DEFAULT '' CHECK (garanzia = '' OR garanzia GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  fornitore   TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  area_id     TEXT,
  FOREIGN KEY (persona_id, area_id) REFERENCES aree(persona_id, id)
);
INSERT INTO presidi_0006 (id, persona_id, nome, tipo, lato, dal, garanzia, fornitore, note, area_id)
  SELECT id, persona_id, nome, tipo, lato, dal, garanzia, fornitore, note, area_id FROM presidi;
DROP TABLE presidi;
ALTER TABLE presidi_0006 RENAME TO presidi;
CREATE INDEX presidi_persona ON presidi(persona_id);

CREATE INDEX medici_persona ON medici(persona_id);
