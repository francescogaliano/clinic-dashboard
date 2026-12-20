-- =============================================================================
-- Quadro — assistenza su richiesta (0055, 20/12/2026; mockup AS1–AS4)
-- =============================================================================
-- Chi segue una scheda (con diritto di scrittura) apre all'assistenza UNA parte della scheda (un elemento,
-- un percorso o tutta la scheda), per un tempo (24 ore o 7 giorni), solo per vedere o anche per correggere.
-- Senza un'assistenza aperta l'amministratore non vede la scheda, nemmeno che esiste. Ogni lettura e ogni
-- correzione va nel registro; ogni correzione si può annullare da chi segue la scheda.
CREATE TABLE assistenze (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  aperta_da   TEXT REFERENCES utenti(id) ON DELETE SET NULL,
  ambito      TEXT NOT NULL CHECK (ambito IN ('elemento', 'percorso', 'scheda')),
  oggetto_id  TEXT REFERENCES eventi(id) ON DELETE CASCADE,   -- l'elemento, o il passo da cui parte il percorso
  correggere  INTEGER NOT NULL DEFAULT 0 CHECK (correggere IN (0, 1)),
  motivo      TEXT NOT NULL CHECK (length(motivo) BETWEEN 3 AND 500),
  creata      TEXT NOT NULL,
  scade       TEXT NOT NULL,
  chiusa      TEXT,
  chiusa_da   TEXT CHECK (chiusa_da IN ('utente', 'assistenza', 'scadenza')),
  nota        TEXT CHECK (nota IS NULL OR length(nota) <= 500),   -- la riga dell'assistenza alla chiusura
  CHECK ((ambito = 'scheda') = (oggetto_id IS NULL)),
  CHECK (scade > creata),
  CHECK ((chiusa IS NULL) = (chiusa_da IS NULL))
);
-- una sola assistenza aperta per scheda
CREATE UNIQUE INDEX assistenze_una_aperta ON assistenze(persona_id) WHERE chiusa IS NULL;

-- Le correzioni dell'assistenza, con il prima e il dopo dei soli campi cambiati, per poterle annullare.
CREATE TABLE assistenza_modifiche (
  id             TEXT PRIMARY KEY,
  assistenza_id  TEXT NOT NULL REFERENCES assistenze(id) ON DELETE CASCADE,
  persona_id     TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  evento_id      TEXT NOT NULL REFERENCES eventi(id) ON DELETE CASCADE,
  prima          TEXT NOT NULL CHECK (json_valid(prima)),
  dopo           TEXT NOT NULL CHECK (json_valid(dopo)),
  fatta          TEXT NOT NULL,
  annullata      TEXT,
  annullata_da   TEXT REFERENCES utenti(id) ON DELETE SET NULL,
  CHECK (annullata_da IS NULL OR annullata IS NOT NULL)
);
CREATE INDEX assistenza_modifiche_persona ON assistenza_modifiche(persona_id, fatta);
