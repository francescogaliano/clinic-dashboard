-- 0037 · Durante la prova si entra solo su invito (doc 19, blocco 9).
-- Un account NUOVO nasce solo se c'è un invito aperto in una famiglia per quella email, oppure se l'email è in
-- questa lista, che gestisce chi amministra Quadro (Worker secret AMMINISTRATORI). Chi ha già un account entra sempre.
CREATE TABLE ammessi (
  email           TEXT PRIMARY KEY CHECK (email = lower(trim(email)) AND email LIKE '%_@_%'),
  aggiunto        TEXT NOT NULL CHECK (aggiunto GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*'),
  aggiunto_da     TEXT REFERENCES utenti(id),
  -- quando ha creato l'account (null: non ancora entrato)
  usato           TEXT
);
