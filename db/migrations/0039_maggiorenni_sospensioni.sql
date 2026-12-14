-- 0039 · Maggiorenni all'ingresso e schede sospese (promesse dei termini, 14/12/2026).
--
-- Chi crea un account dichiara di avere almeno 18 anni: si salva solo quando, mai età, data di nascita o documento.
ALTER TABLE utenti ADD COLUMN maggiorenne_dal TEXT;

-- Una scheda sospesa dall'amministratore dopo una segnalazione sul consenso: nessuno della famiglia la apre finché
-- non è chiarita. Una sola sospensione aperta per persona; chiusa con «riattivata» o «cancellata».
CREATE TABLE sospensioni (
  id              TEXT PRIMARY KEY,
  persona_id      TEXT NOT NULL,              -- niente FK: la riga resta come prova anche dopo la cancellazione
  motivo          TEXT NOT NULL CHECK (motivo IN ('consenso_negato','conflitto','rappresentante')),
  riferimento     TEXT NOT NULL CHECK (length(trim(riferimento)) BETWEEN 3 AND 200),
  da              TEXT NOT NULL,              -- l'amministratore (email: è nel secret AMMINISTRATORI)
  dal             TEXT NOT NULL,
  chiusa          TEXT,
  esito           TEXT CHECK (esito IN ('riattivata','cancellata')),
  riferimento_chiusura TEXT,
  CHECK ((chiusa IS NULL) = (esito IS NULL)),
  CHECK (esito IS NOT 'cancellata' OR length(trim(coalesce(riferimento_chiusura,''))) >= 3)
);
CREATE UNIQUE INDEX sospensioni_una_aperta ON sospensioni(persona_id) WHERE chiusa IS NULL;
