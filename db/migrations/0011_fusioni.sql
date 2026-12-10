-- =============================================================================
-- Quadro — unioni di parametri annullabili (migrazione 0011)
-- =============================================================================
-- Unire due parametri toglie il secondo e sposta le sue misure nel primo. Per
-- 30 giorni l'unione si puo' annullare: qui si tiene cosa e' stato spostato,
-- cosi' «separa di nuovo» rimette ogni cosa al suo posto (stesso id del
-- parametro tolto, sue misure, sinonimi, aree, pannelli, collegamento al catalogo).
-- `origine_id`: id del parametro tolto (non e' un riferimento: quella riga non c'e' piu').
-- `origine`: JSON con i suoi campi e gli id di cio' che si e' spostato (in Postgres: jsonb).
-- Nessun valore clinico: solo nomi e riferimenti.
CREATE TABLE fusioni (
  id         TEXT PRIMARY KEY,
  persona_id TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  verso_id   TEXT NOT NULL REFERENCES analiti(id) ON DELETE CASCADE,
  origine_id TEXT NOT NULL CHECK (origine_id <> verso_id),
  origine    TEXT NOT NULL CHECK (origine LIKE '{%}'),
  creato     TEXT NOT NULL CHECK (creato GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*'),
  annullata  TEXT CHECK (annullata IS NULL OR annullata >= creato)
);
CREATE INDEX fusioni_verso ON fusioni(verso_id);
