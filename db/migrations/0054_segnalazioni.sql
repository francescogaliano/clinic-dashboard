-- Service desk (19/12/2026, canvas AD4): le segnalazioni da «Segnala un problema» nell'app e quelle annotate dalle
-- email al supporto. Il testo lo scrive l'utente (l'app chiede di non mettere dati sanitari); la schermata arriva
-- ripulita (senza identificativi). Le richieste sui diritti hanno la scadenza dei 30 giorni (art. 12 GDPR).
-- Si tengono 24 mesi dalla chiusura, come i messaggi al supporto (informativa).
CREATE TABLE segnalazioni (
  id          TEXT PRIMARY KEY,
  creato      TEXT NOT NULL,
  utente_id   TEXT REFERENCES utenti(id) ON DELETE SET NULL,
  email       TEXT NOT NULL CHECK (email = lower(email) AND length(email) <= 200),
  fonte       TEXT NOT NULL CHECK (fonte IN ('app', 'email')),
  tipo        TEXT NOT NULL CHECK (tipo IN ('problema', 'idea', 'domanda', 'diritti')),
  testo       TEXT NOT NULL CHECK (length(testo) BETWEEN 1 AND 2000),
  dove        TEXT NOT NULL DEFAULT '' CHECK (length(dove) <= 80),
  dispositivo TEXT NOT NULL DEFAULT '' CHECK (length(dispositivo) <= 80),
  stato       TEXT NOT NULL DEFAULT 'nuova' CHECK (stato IN ('nuova', 'in_corso', 'in_attesa', 'chiusa')),
  scadenza    TEXT,
  risposta    TEXT NOT NULL DEFAULT '' CHECK (length(risposta) <= 4000),
  risposto    TEXT,
  chiusa      TEXT,
  CHECK ((tipo = 'diritti') = (scadenza IS NOT NULL)),
  CHECK ((stato = 'chiusa') = (chiusa IS NOT NULL))
);
CREATE INDEX segnalazioni_stato ON segnalazioni(stato, creato);
