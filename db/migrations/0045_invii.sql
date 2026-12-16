-- 0045 · Niente doppioni quando la rete cade (16/12/2026).
-- Il telefono manda una cosa nuova, il server la salva, la risposta si perde: riprovando entrava due volte. Ogni invio porta una
-- chiave sua (intestazione X-Invio), la stessa se è un nuovo tentativo: se è già entrata si risponde con l'id di allora.
-- Nessun contenuto: solo l'impronta di utente + indirizzo + chiave, e l'id creato. Le righe si cancellano dopo un giorno.
CREATE TABLE invii (
  chiave     TEXT PRIMARY KEY CHECK (length(chiave) = 64),
  utente_id  TEXT NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  stato      TEXT NOT NULL DEFAULT 'in_corso' CHECK (stato IN ('in_corso', 'fatto')),
  esito_id   TEXT NOT NULL DEFAULT '',
  creato     TEXT NOT NULL CHECK (creato GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*'),
  CHECK (stato = 'fatto' OR esito_id = '')
);
CREATE INDEX invii_creato ON invii(creato);
