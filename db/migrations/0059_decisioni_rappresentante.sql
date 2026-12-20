-- =============================================================================
-- Quadro — il rappresentante decide anche senza account (0059, 21/12/2026; doc 39, mockup CP5)
-- =============================================================================
-- Un delegato che non è il rappresentante legale propone di far entrare qualcuno. La richiesta arriva per email
-- a ogni rappresentante, con un link (il token resta dopo il #, qui solo la sua impronta). Dal link il
-- rappresentante dice sì o no senza entrare in Quadro: vede chi chiede, chi entrerebbe e cosa potrebbe fare,
-- mai dati della scheda. Con il sì: chi è già in Quadro entra subito; a un indirizzo nuovo parte l'invito.
CREATE TABLE decisioni_rappresentante (
  id                TEXT PRIMARY KEY,
  persona_id        TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  rappresentante_id TEXT NOT NULL REFERENCES rappresentanti(id) ON DELETE CASCADE,
  chiesto_da        TEXT REFERENCES utenti(id) ON DELETE SET NULL,
  utente_id         TEXT REFERENCES utenti(id) ON DELETE CASCADE,       -- chi entrerebbe, se ha già un account
  email             TEXT NOT NULL DEFAULT '' CHECK (email = '' OR (email = lower(email) AND email LIKE '%_@_%.__%')),
  livello           TEXT NOT NULL CHECK (livello IN ('caregiver', 'lettore', 'emergenze')),
  token_hash        TEXT NOT NULL UNIQUE,
  creato            TEXT NOT NULL,
  scade             TEXT NOT NULL,
  deciso            TEXT,
  esito             TEXT CHECK (esito IN ('si', 'no')),
  invito_id         TEXT REFERENCES inviti(id) ON DELETE SET NULL,      -- l'invito partito con il sì
  CHECK ((utente_id IS NULL) <> (email = '')),                           -- o un account, o un indirizzo
  CHECK ((deciso IS NULL) = (esito IS NULL)),
  CHECK (scade > creato),
  CHECK (invito_id IS NULL OR esito = 'si')
);
CREATE INDEX decisioni_rappresentante_persona ON decisioni_rappresentante(persona_id) WHERE deciso IS NULL;
