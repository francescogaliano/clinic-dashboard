-- Il pannello dell'amministratore (19/12/2026, canvas AD0-AD5). Si apre con la passkey a ogni ingresso e si chiude
-- dopo 30 minuti senza usarlo. Se la passkey si perde: i codici di recupero (10, una volta sola ciascuno, stampati) o,
-- in ultima istanza, la chiave d'emergenza che il titolare mette a mano fra i segreti del Worker (CHIAVE_EMERGENZA_PANNELLO).

CREATE TABLE pannello_aperture (
  sessione_id TEXT PRIMARY KEY REFERENCES sessioni(id) ON DELETE CASCADE,
  utente_id   TEXT NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  modo        TEXT NOT NULL CHECK (modo IN ('passkey', 'recupero', 'emergenza')),
  aperto      TEXT NOT NULL,
  ultimo      TEXT NOT NULL
);

CREATE TABLE codici_recupero (
  id        TEXT PRIMARY KEY,
  utente_id TEXT NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  impronta  TEXT NOT NULL UNIQUE CHECK (length(impronta) = 64),
  creato    TEXT NOT NULL,
  usato     TEXT
);
CREATE INDEX codici_recupero_utente ON codici_recupero(utente_id);
