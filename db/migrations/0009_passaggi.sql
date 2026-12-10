-- Quadro — passaggi burocratici degli impegni (migrazione 0009)
-- Un impegno (visita, esame) attraversa passaggi: impegnativa, prenotazione, fatto, referto...
-- Il modello dipende dal canale (servizio pubblico o privato); ogni passaggio si fa, si salta o si aggiunge.
-- I tempi della priorita' (U/B/D/P) sono scritti sull'impegnativa: informazione amministrativa, non clinica.

ALTER TABLE scadenze ADD COLUMN canale   TEXT NOT NULL DEFAULT '' CHECK (canale IN ('', 'pubblico', 'privato'));
ALTER TABLE scadenze ADD COLUMN priorita TEXT NOT NULL DEFAULT '' CHECK (priorita IN ('', 'U', 'B', 'D', 'P'));
-- quando e' stato scritto l'impegno: serve a trovare «l'ultima volta» (abitudini) senza dipendere dal motore
ALTER TABLE scadenze ADD COLUMN creato   TEXT NOT NULL DEFAULT '';

CREATE TABLE passaggi (
  id           TEXT PRIMARY KEY,
  persona_id   TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  scadenza_id  TEXT NOT NULL REFERENCES scadenze(id) ON DELETE CASCADE,
  ordine       INTEGER NOT NULL DEFAULT 0,
  chiave       TEXT NOT NULL CHECK (chiave IN ('impegnativa', 'prenotazione', 'ticket', 'fatto', 'referto', 'riportato', 'fattura', 'altro')),
  etichetta    TEXT NOT NULL DEFAULT '',          -- obbligatoria per «altro»: il passaggio scritto dall'utente
  stato        TEXT NOT NULL DEFAULT 'da_fare' CHECK (stato IN ('da_fare', 'fatto', 'saltato')),
  fatto_il     TEXT CHECK (fatto_il IS NULL OR fatto_il GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  allegato_id  TEXT REFERENCES allegati(id) ON DELETE SET NULL,   -- il documento che lo prova (impegnativa, referto)
  aggiunto     INTEGER NOT NULL DEFAULT 0 CHECK (aggiunto IN (0, 1)), -- 1 = aggiunto dall'utente, non dal modello
  CHECK (chiave <> 'altro' OR etichetta <> ''),
  CHECK (stato = 'fatto' OR fatto_il IS NULL)       -- una data solo per cio' che e' fatto
);
-- un passaggio di ogni tipo per impegno (gli «altro» possono essere tanti)
CREATE UNIQUE INDEX passaggi_unici ON passaggi(scadenza_id, chiave) WHERE chiave <> 'altro';
CREATE INDEX passaggi_persona ON passaggi(persona_id, scadenza_id, ordine);
