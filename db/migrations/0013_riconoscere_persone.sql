-- =============================================================================
-- Quadro — riconoscere una persona gia' seguita (migrazione 0013)
-- =============================================================================
-- Il codice fiscale riconosce una persona: nel proprio elenco non si crea un
-- doppione; se la stessa persona e' seguita da un'altra famiglia non lo si
-- dice a chi la aggiunge (sarebbe rivelare un dato personale), ma il
-- responsabile di quel quadro riceve una richiesta e decide se invitare.
CREATE INDEX persone_cf ON persone(codice_fiscale) WHERE codice_fiscale <> '';

-- Richieste inoltrate al responsabile: una per persona e richiedente ogni 30
-- giorni, per non mandare email a ripetizione.
CREATE TABLE richieste_accesso (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  utente_id   TEXT NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  creato      TEXT NOT NULL CHECK (creato GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*')
);
CREATE INDEX richieste_accesso_chi ON richieste_accesso(persona_id, utente_id, creato);
