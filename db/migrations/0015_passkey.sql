-- =============================================================================
-- Quadro — entrare con Face ID o l'impronta: passkey (migrazione 0015)
-- =============================================================================
-- La tabella passkey c'e' dalla 0001. Qui: cio' che serve per mostrarle e
-- usarle bene, e le sfide monouso.
--
-- Nel database c'e' solo la chiave PUBBLICA (non serve a entrare al posto di
-- qualcuno). Volto e impronta non arrivano mai: restano nel telefono.

-- come il dispositivo raggiunge la chiave (internal, hybrid, usb…): aiuta il browser a proporla
ALTER TABLE passkey ADD COLUMN trasporti TEXT NOT NULL DEFAULT '';
-- 1 = sincronizzata fra i dispositivi dell'utente (Portachiavi iCloud, gestore password di Google)
ALTER TABLE passkey ADD COLUMN sincronizzata INTEGER NOT NULL DEFAULT 0 CHECK (sincronizzata IN (0, 1));
CREATE UNIQUE INDEX passkey_nome_utente ON passkey(utente_id, nome) WHERE nome <> '';

-- Sfide: un numero casuale che il dispositivo firma. Valgono pochi minuti e una
-- volta sola. Si salva solo la loro impronta, come per i codici.
CREATE TABLE sfide_passkey (
  id          TEXT PRIMARY KEY,
  scopo       TEXT NOT NULL CHECK (scopo IN ('registrazione', 'accesso')),
  utente_id   TEXT REFERENCES utenti(id) ON DELETE CASCADE,       -- solo per la registrazione
  sfida_hash  TEXT NOT NULL,
  creata      TEXT NOT NULL CHECK (creata GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*'),
  scade       TEXT NOT NULL CHECK (scade > creata),
  usata       INTEGER NOT NULL DEFAULT 0 CHECK (usata IN (0, 1)),
  ip_hash     TEXT NOT NULL DEFAULT '',
  -- registrare una passkey richiede di sapere per chi; accedere no (la passkey lo dice)
  CHECK ((scopo = 'registrazione') = (utente_id IS NOT NULL))
);
CREATE INDEX sfide_passkey_ip ON sfide_passkey(ip_hash, creata);
