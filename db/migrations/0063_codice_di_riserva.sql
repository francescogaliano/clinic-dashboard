-- =============================================================================
-- Quadro — codice di riserva (0063, 22/12/2026)
-- =============================================================================
-- Chi ha un telefono solo e lo perde rientra subito con email + codice di riserva, senza i 3 giorni di attesa (0062).
-- Nel database c'è solo l'impronta (HMAC con il segreto del Worker): il codice non si può rileggere né rimandare. Se si perde,
-- se ne crea uno nuovo confermando con la passkey, e quello di prima non vale più.
CREATE TABLE codici_riserva (
  id         TEXT PRIMARY KEY,
  utente_id  TEXT NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  impronta   TEXT NOT NULL CHECK (length(impronta) = 64),
  creato     TEXT NOT NULL,
  finito     TEXT,                                   -- usato o sostituito
  perche     TEXT CHECK (perche IN ('usato', 'sostituito')),
  CHECK ((finito IS NULL) = (perche IS NULL))
);
-- ne vale uno solo per volta
CREATE UNIQUE INDEX codici_riserva_uno ON codici_riserva(utente_id) WHERE finito IS NULL;
CREATE TRIGGER codici_riserva_solo_avanti BEFORE UPDATE ON codici_riserva WHEN OLD.finito IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'constraint failed: un codice di riserva finito non torna valido'); END;

-- quante volte si è provato il codice di riserva su questo ingresso: contato prima del confronto, come per i codici di 6 cifre
ALTER TABLE ingressi ADD COLUMN tentativi INTEGER NOT NULL DEFAULT 0 CHECK (tentativi BETWEEN 0 AND 5);
