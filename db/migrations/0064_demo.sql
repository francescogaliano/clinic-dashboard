-- 0064 · La demo prima di registrarsi (23/12/2026). Chi non ha un account guarda l'app con la famiglia inventata.
-- Un ospite è un utente senza email vera, che vede solo la sua famiglia inventata e dura 24 ore.
ALTER TABLE utenti ADD COLUMN ospite INTEGER NOT NULL DEFAULT 0 CHECK (ospite IN (0,1));

-- Le demo aperte: servono ai limiti (per indirizzo, in tutto, e quante cose si possono scrivere). L'indirizzo è un'impronta.
-- Le righe si cancellano dopo 24 ore.
CREATE TABLE demo_aperte (
  utente_id  TEXT PRIMARY KEY,
  ip_hash    TEXT NOT NULL,
  creata     TEXT NOT NULL,
  scritture  INTEGER NOT NULL DEFAULT 0 CHECK (scritture >= 0),
  chiusa     TEXT
);
CREATE INDEX demo_aperte_ip ON demo_aperte(ip_hash, creata);
CREATE INDEX utenti_ospiti ON utenti(creato) WHERE ospite = 1;

-- Un ospite non entra mai in una scheda vera, e non diventa mai un account (né il contrario).
CREATE TRIGGER ospite_solo_prova BEFORE INSERT ON membri
WHEN (SELECT ospite FROM utenti WHERE id = NEW.utente_id) = 1 AND (SELECT prova FROM spazi WHERE id = NEW.spazio_id) <> 1
BEGIN SELECT RAISE(ABORT, 'constraint failed: un ospite vede solo la famiglia inventata'); END;
CREATE TRIGGER ospite_per_sempre BEFORE UPDATE OF ospite ON utenti WHEN NEW.ospite <> OLD.ospite
BEGIN SELECT RAISE(ABORT, 'constraint failed: un ospite non diventa un account'); END;
CREATE TRIGGER ospite_senza_email BEFORE UPDATE OF email ON utenti WHEN NEW.ospite = 1 AND NEW.email NOT LIKE '%.invalid'
BEGIN SELECT RAISE(ABORT, 'constraint failed: un ospite non ha un indirizzo email'); END;
CREATE TRIGGER ospite_nasce_senza_email BEFORE INSERT ON utenti WHEN NEW.ospite = 1 AND NEW.email NOT LIKE '%.invalid'
BEGIN SELECT RAISE(ABORT, 'constraint failed: un ospite non ha un indirizzo email'); END;
CREATE TRIGGER ospite_senza_consensi BEFORE INSERT ON consensi WHEN (SELECT ospite FROM utenti WHERE id = NEW.utente_id) = 1
BEGIN SELECT RAISE(ABORT, 'constraint failed: un ospite non dà consensi'); END;
