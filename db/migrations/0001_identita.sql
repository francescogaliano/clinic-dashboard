-- =============================================================================
-- Quadro — identita', spazi, consensi, registri (migrazione 0001)
-- =============================================================================
-- Il modello di accesso, dall'alto:
--
--   utente  --membro di-->  spazio (una famiglia)  --contiene-->  persone seguite
--
-- Un utente puo' stare in piu' spazi (segue il padre in uno, la madre in un
-- altro); uno spazio ha piu' membri con ruoli diversi. I permessi si decidono
-- sullo spazio. Ogni dato clinico appartiene a una persona, quindi a uno spazio.
--
-- Stesse regole di portabilita' di 0002: SQL standard, timestamp ISO scritti
-- dall'API, booleani 0/1, id testuali generati dall'applicazione.
--
-- Segreti: nel database non si salva MAI un token, un codice o una password in
-- chiaro, solo la loro impronta (SHA-256). Chi legge un dump non puo' usarli.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Utenti e autenticazione
-- -----------------------------------------------------------------------------
CREATE TABLE utenti (
  id              TEXT PRIMARY KEY,
  email           TEXT NOT NULL UNIQUE CHECK (email = lower(email) AND email LIKE '%_@_%'),
  nome            TEXT NOT NULL DEFAULT '',
  stato           TEXT NOT NULL DEFAULT 'attivo' CHECK (stato IN ('attivo','sospeso','cancellato')),
  creato          TEXT NOT NULL,
  ultimo_accesso  TEXT
);

-- Sessioni di login. id = impronta del token del cookie, mai il token.
CREATE TABLE sessioni (
  id              TEXT PRIMARY KEY,
  utente_id       TEXT NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  creata          TEXT NOT NULL,
  scade           TEXT NOT NULL,
  ultimo_uso      TEXT NOT NULL,
  dispositivo     TEXT NOT NULL DEFAULT '',     -- descrizione leggibile, per «esci da questo dispositivo»
  revocata        INTEGER NOT NULL DEFAULT 0 CHECK (revocata IN (0,1))
);
CREATE INDEX sessioni_utente ON sessioni(utente_id);

-- Codici monouso inviati per email per entrare (o per confermare un'azione).
CREATE TABLE codici_accesso (
  id              TEXT PRIMARY KEY,
  email           TEXT NOT NULL,
  codice_hash     TEXT NOT NULL,
  scopo           TEXT NOT NULL DEFAULT 'accesso' CHECK (scopo IN ('accesso','conferma')),
  creato          TEXT NOT NULL,
  scade           TEXT NOT NULL,
  tentativi       INTEGER NOT NULL DEFAULT 0,
  usato           INTEGER NOT NULL DEFAULT 0 CHECK (usato IN (0,1))
);
CREATE INDEX codici_email ON codici_accesso(email, creato);

-- Passkey (WebAuthn): il modo principale di entrare, senza password.
CREATE TABLE passkey (
  id              TEXT PRIMARY KEY,             -- credential id
  utente_id       TEXT NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  chiave_pubblica TEXT NOT NULL,                -- base64url
  contatore       INTEGER NOT NULL DEFAULT 0,
  nome            TEXT NOT NULL DEFAULT '',     -- «iPhone di Francesco»
  creata          TEXT NOT NULL,
  ultimo_uso      TEXT
);
CREATE INDEX passkey_utente ON passkey(utente_id);

-- -----------------------------------------------------------------------------
-- Spazi (famiglie) e membri
-- -----------------------------------------------------------------------------
CREATE TABLE spazi (
  id              TEXT PRIMARY KEY,
  nome            TEXT NOT NULL,
  creato          TEXT NOT NULL,
  creato_da       TEXT NOT NULL REFERENCES utenti(id)
);

-- titolare: gestisce membri, consensi ed export; caregiver: legge e scrive;
-- lettore: solo lettura (per esempio un medico o un familiare).
CREATE TABLE membri (
  spazio_id       TEXT NOT NULL REFERENCES spazi(id) ON DELETE CASCADE,
  utente_id       TEXT NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  ruolo           TEXT NOT NULL CHECK (ruolo IN ('titolare','caregiver','lettore')),
  aggiunto        TEXT NOT NULL,
  aggiunto_da     TEXT REFERENCES utenti(id),
  PRIMARY KEY (spazio_id, utente_id)
);
CREATE INDEX membri_utente ON membri(utente_id);

CREATE TABLE inviti (
  id              TEXT PRIMARY KEY,
  spazio_id       TEXT NOT NULL REFERENCES spazi(id) ON DELETE CASCADE,
  email           TEXT NOT NULL CHECK (email = lower(email)),
  ruolo           TEXT NOT NULL CHECK (ruolo IN ('caregiver','lettore')),   -- un titolare non si invita: si trasferisce
  token_hash      TEXT NOT NULL UNIQUE,
  creato          TEXT NOT NULL,
  creato_da       TEXT NOT NULL REFERENCES utenti(id),
  scade           TEXT NOT NULL,
  accettato       TEXT,
  revocato        TEXT,
  CHECK (accettato IS NULL OR revocato IS NULL)
);

-- -----------------------------------------------------------------------------
-- Consensi: solo aggiunte, mai modifiche
-- -----------------------------------------------------------------------------
-- Ogni consenso e' legato alla versione esatta del documento accettato. Una
-- revoca non cancella la riga: la marca, cosi' resta la prova di cosa valeva
-- e quando. persona_id serve per i consensi dati PER CONTO di qualcuno.
CREATE TABLE consensi (
  id                  TEXT PRIMARY KEY,
  utente_id           TEXT NOT NULL REFERENCES utenti(id),
  spazio_id           TEXT REFERENCES spazi(id),
  persona_id          TEXT,                    -- FK verso persone (creata in 0002): vincolo applicato dall'API
  tipo                TEXT NOT NULL CHECK (tipo IN ('termini','privacy','dati_salute','ai_estrazione','rappresentanza')),
  versione_documento  TEXT NOT NULL,           -- es. 'privacy-2026-12-01'
  dato                TEXT NOT NULL,           -- quando e' stato dato
  revocato            TEXT,                    -- quando e' stato revocato (NULL = valido)
  metodo              TEXT NOT NULL DEFAULT 'web' CHECK (metodo IN ('web','app','importazione')),
  note                TEXT NOT NULL DEFAULT '' -- es. estremi del provvedimento di nomina dell'amministratore di sostegno
);
CREATE INDEX consensi_utente ON consensi(utente_id, tipo);

-- -----------------------------------------------------------------------------
-- Registri: chi ha fatto cosa
-- -----------------------------------------------------------------------------
-- Registra anche le LETTURE, non solo le modifiche: per dati sanitari bisogna
-- poter dire chi ha visto cosa. Mai contenuti clinici qui dentro, solo
-- riferimenti (tabella e id).
CREATE TABLE registro_accessi (
  id              TEXT PRIMARY KEY,
  quando          TEXT NOT NULL,
  utente_id       TEXT REFERENCES utenti(id),  -- NULL per azioni di sistema
  spazio_id       TEXT,
  persona_id      TEXT,
  azione          TEXT NOT NULL CHECK (azione IN ('lettura','creazione','modifica','eliminazione','esportazione','accesso','uscita','invito','consenso')),
  risorsa         TEXT NOT NULL DEFAULT '',    -- es. 'eventi/ev_123'
  esito           TEXT NOT NULL DEFAULT 'ok' CHECK (esito IN ('ok','negato','errore')),
  dettaglio       TEXT NOT NULL DEFAULT ''     -- JSON senza dati clinici
);
CREATE INDEX registro_spazio ON registro_accessi(spazio_id, quando);
CREATE INDEX registro_utente ON registro_accessi(utente_id, quando);

-- Ogni chiamata a un modello AI: cosa e' uscito dal sistema, verso chi, perche'.
-- Mai il contenuto inviato o ricevuto, solo i metadati. L'utente la vede.
CREATE TABLE chiamate_ai (
  id                TEXT PRIMARY KEY,
  quando            TEXT NOT NULL,
  utente_id         TEXT NOT NULL REFERENCES utenti(id),
  spazio_id         TEXT NOT NULL REFERENCES spazi(id),
  persona_id        TEXT,
  consenso_id       TEXT NOT NULL REFERENCES consensi(id),   -- senza consenso ai_estrazione, niente chiamata
  fornitore         TEXT NOT NULL,                           -- es. 'vertex-eu', 'mistral'
  modello           TEXT NOT NULL,
  scopo             TEXT NOT NULL CHECK (scopo IN ('estrazione_referto')),   -- mai interpretazione
  byte_inviati      INTEGER NOT NULL,
  pseudonimizzato   INTEGER NOT NULL CHECK (pseudonimizzato IN (0,1)),
  esito             TEXT NOT NULL CHECK (esito IN ('ok','errore','rifiutato'))
);
