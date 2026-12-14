-- 0036 · Cancellare senza sbagli e senza colpi di mano (doc 19, blocco 2 bis; mockup Del0–Del12, 14/12/2026).
--
-- Ciò che distrugge dati che seguono anche altri non si fa più in un colpo: diventa una «richiesta».
--   - elimina_persona: eliminare una scheda;
--   - ruolo:           declassare o togliere un responsabile (togliere sé stessi resta immediato);
--   - sposta_persona:  portare una scheda fuori da un gruppo con altri responsabili;
--   - account:         cancellare il proprio account (7 giorni per ripensarci).
-- Se ci sono altri responsabili, ne serve uno che confermi (mai chi ha chiesto); poi 7 giorni in cui ogni
-- responsabile può fermarla. La persona assistita che lo chiede col suo codice non passa da qui: è immediato.
-- Le righe restano anche dopo (chiuse): sono la traccia di chi ha deciso cosa. Niente dati sanitari.

CREATE TABLE richieste_gestione (
  id              TEXT PRIMARY KEY,
  tipo            TEXT NOT NULL CHECK (tipo IN ('elimina_persona','ruolo','sposta_persona','account')),
  -- spazio e persona senza vincolo di riferimento: la riga deve sopravvivere alla loro cancellazione (prova)
  spazio_id       TEXT,
  persona_id      TEXT,
  bersaglio_id    TEXT REFERENCES utenti(id),
  dati            TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(dati) AND json_type(dati) = 'object'),
  richiesto_da    TEXT NOT NULL REFERENCES utenti(id),
  creato          TEXT NOT NULL CHECK (creato GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*'),
  serve_conferma  INTEGER NOT NULL CHECK (serve_conferma IN (0,1)),
  confermato_da   TEXT REFERENCES utenti(id),
  confermato      TEXT,
  -- da quando si può eseguire (fine dei 7 giorni): c'è solo dopo la conferma, o subito se non serve
  esegui_dopo     TEXT,
  -- senza conferma entro questa data la richiesta scade, senza fare niente
  scade           TEXT NOT NULL,
  stato           TEXT NOT NULL CHECK (stato IN ('attesa_conferma','in_attesa','fermata','annullata','scaduta','eseguita')),
  chiuso_da       TEXT REFERENCES utenti(id),
  chiuso          TEXT,
  -- chi chiede non conferma da sé
  CHECK (confermato_da IS NULL OR confermato_da <> richiesto_da),
  CHECK ((confermato_da IS NULL) = (confermato IS NULL)),
  -- nei 7 giorni (o dopo) c'è sempre la data di esecuzione, e la conferma se serviva
  CHECK (stato NOT IN ('in_attesa','eseguita') OR esegui_dopo IS NOT NULL),
  CHECK (stato NOT IN ('in_attesa','eseguita') OR serve_conferma = 0 OR confermato_da IS NOT NULL),
  CHECK (stato <> 'attesa_conferma' OR (esegui_dopo IS NULL AND serve_conferma = 1)),
  -- fermata o annullata dice da chi; una richiesta aperta non è chiusa
  CHECK (stato NOT IN ('fermata','annullata') OR chiuso_da IS NOT NULL),
  CHECK ((stato IN ('attesa_conferma','in_attesa')) = (chiuso IS NULL)),
  -- a chi si riferisce
  CHECK (tipo <> 'elimina_persona' OR (persona_id IS NOT NULL AND spazio_id IS NOT NULL)),
  CHECK (tipo <> 'sposta_persona' OR (persona_id IS NOT NULL AND spazio_id IS NOT NULL AND json_extract(dati, '$.verso') IS NOT NULL)),
  CHECK (tipo <> 'ruolo' OR (spazio_id IS NOT NULL AND bersaglio_id IS NOT NULL AND bersaglio_id <> richiesto_da
                            AND json_extract(dati, '$.ruolo') IN ('caregiver','lettore','fuori'))),
  CHECK (tipo <> 'account' OR (bersaglio_id = richiesto_da AND serve_conferma = 0))
);
-- una sola richiesta aperta per persona, per membro e per account
CREATE UNIQUE INDEX richieste_aperte_persona ON richieste_gestione(persona_id)
  WHERE persona_id IS NOT NULL AND stato IN ('attesa_conferma','in_attesa');
CREATE UNIQUE INDEX richieste_aperte_membro ON richieste_gestione(spazio_id, bersaglio_id)
  WHERE tipo = 'ruolo' AND stato IN ('attesa_conferma','in_attesa');
CREATE UNIQUE INDEX richieste_aperte_account ON richieste_gestione(richiesto_da)
  WHERE tipo = 'account' AND stato IN ('attesa_conferma','in_attesa');
CREATE INDEX richieste_spazio ON richieste_gestione(spazio_id, stato);
CREATE INDEX richieste_da_eseguire ON richieste_gestione(stato, esegui_dopo);

-- Da quando un membro è responsabile: chi lo è da meno di 7 giorni non può confermare.
ALTER TABLE membri ADD COLUMN titolare_dal TEXT;
UPDATE membri SET titolare_dal = aggiunto WHERE ruolo = 'titolare';

-- Il cestino: ciò che si toglie da una scheda resta 30 giorni e si rimette. Le righe tolte (con quelle che si
-- portavano dietro a cascata) sono copiate qui così com'erano; i file restano in R2 fino alla scadenza.
CREATE TABLE cestino (
  id              TEXT PRIMARY KEY,
  persona_id      TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  tabella         TEXT NOT NULL CHECK (tabella IN ('eventi','allegati','farmaci','scadenze','misure','problemi')),
  riga_id         TEXT NOT NULL,
  titolo          TEXT NOT NULL DEFAULT '',
  righe           TEXT NOT NULL CHECK (json_valid(righe) AND json_type(righe) = 'array'),
  file            TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(file) AND json_type(file) = 'array'),
  tolto_da        TEXT NOT NULL REFERENCES utenti(id),
  tolto           TEXT NOT NULL CHECK (tolto GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*'),
  scade           TEXT NOT NULL CHECK (scade > tolto),
  rimesso         TEXT,
  rimesso_da      TEXT REFERENCES utenti(id),
  CHECK ((rimesso IS NULL) = (rimesso_da IS NULL))
);
CREATE INDEX cestino_persona ON cestino(persona_id, tolto);
CREATE INDEX cestino_scade ON cestino(scade) WHERE rimesso IS NULL;
-- l'avviso «molte cose tolte» parte una volta al giorno per scheda
CREATE TABLE avvisi_cestino (
  persona_id      TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  giorno          TEXT NOT NULL CHECK (giorno GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  PRIMARY KEY (persona_id, giorno)
);
