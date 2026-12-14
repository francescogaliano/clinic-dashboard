-- 0038 · Conservazione automatica e registro sigillato (doc 19, blocco 5; registro a catena deciso il 14/12/2026).
--
-- Account fermi da 24 mesi: un'email di avviso; 60 giorni dopo, senza un nuovo accesso, la cancellazione.
ALTER TABLE utenti ADD COLUMN avvisato_inattivo TEXT;

-- Il registro si sigilla un giorno alla volta: l'impronta SHA-256 delle righe del giorno, in ordine, più l'impronta
-- del giorno prima. Una riga cambiata o tolta dopo il sigillo cambia l'impronta: la verifica lo vede.
CREATE TABLE registro_sigilli (
  giorno          TEXT PRIMARY KEY CHECK (giorno GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  righe           INTEGER NOT NULL CHECK (righe >= 0),
  impronta        TEXT NOT NULL CHECK (length(impronta) = 64),
  precedente      TEXT NOT NULL CHECK (precedente = '' OR length(precedente) = 64),
  sigillato       TEXT NOT NULL
);
CREATE INDEX registro_quando ON registro_accessi(quando);
CREATE INDEX registro_persona ON registro_accessi(persona_id, quando);
