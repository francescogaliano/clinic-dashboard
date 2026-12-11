-- =============================================================================
-- Quadro — percorsi conclusi da chi li segue, e unioni di due percorsi (0018)
-- =============================================================================
-- 1. Un percorso non si chiude piu' da solo: lo chiude chi lo segue («il percorso e'
--    concluso»). Si attacca alla radice, come il nome; una riga = concluso.
CREATE TABLE percorsi_conclusi (
  radice_id   TEXT PRIMARY KEY REFERENCES eventi(id) ON DELETE CASCADE,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  concluso    TEXT NOT NULL CHECK (concluso GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*')
);
CREATE INDEX percorsi_conclusi_persona ON percorsi_conclusi(persona_id);

-- 2. Due percorsi che sono lo stesso: la radice del piu' recente prende come origine un
--    passo dell'altro. Qui si ricorda cosa e' cambiato, per poter separare di nuovo
--    (entro 30 giorni, come le unioni dei parametri). Che i passi siano della STESSA
--    persona e che le date tornino lo controlla l'API.
CREATE TABLE unioni_percorso (
  id            TEXT PRIMARY KEY,
  persona_id    TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  tronco_id     TEXT NOT NULL REFERENCES eventi(id) ON DELETE CASCADE,  -- radice del percorso che resta
  ramo_id       TEXT NOT NULL REFERENCES eventi(id) ON DELETE CASCADE,  -- radice di quello che si unisce
  attacco_id    TEXT NOT NULL REFERENCES eventi(id) ON DELETE CASCADE,  -- il passo da cui ora nasce il ramo
  nome_tronco   TEXT,   -- i nomi di prima (NULL = senza nome), per rimetterli se si separa
  nome_ramo     TEXT,
  ramo_concluso TEXT,
  creato        TEXT NOT NULL CHECK (creato GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*'),
  separato      TEXT CHECK (separato IS NULL OR separato GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*'),
  CHECK (tronco_id <> ramo_id AND attacco_id <> ramo_id)
);
CREATE INDEX unioni_percorso_persona ON unioni_percorso(persona_id);
