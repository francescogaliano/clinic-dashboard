-- =============================================================================
-- Quadro — ingresso da un dispositivo nuovo (0062, 22/12/2026)
-- =============================================================================
-- Chi ha una passkey non entra più con il solo codice via email: chi legge la sua posta non deve poter leggere le schede.
-- Il codice giusto apre un ingresso «in attesa»; diventa una sessione solo se lo conferma una passkey dell'account (da un
-- altro dispositivo), oppure, per chi ha perso tutto, dopo 3 giorni di avvisi senza che nessuno lo blocchi.
CREATE TABLE ingressi (
  id           TEXT PRIMARY KEY,
  utente_id    TEXT NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  gettone_hash TEXT NOT NULL UNIQUE,           -- impronta del segreto tenuto dal browser che aspetta; mai il segreto
  dispositivo  TEXT NOT NULL CHECK (length(dispositivo) BETWEEN 1 AND 40),   -- «Windows», «iPhone»: da mostrare a chi conferma
  creato       TEXT NOT NULL,
  scade        TEXT NOT NULL,
  stato        TEXT NOT NULL DEFAULT 'attesa' CHECK (stato IN ('attesa', 'approvato', 'bloccato', 'usato')),
  deciso       TEXT,
  entra_dal    TEXT,                           -- solo per chi non ha più i suoi dispositivi: da quando basta un codice nuovo
  avvisato     TEXT,                           -- ultimo promemoria mandato mentre aspetta
  CHECK (scade > creato),
  CHECK ((stato = 'attesa') = (deciso IS NULL)),
  CHECK (entra_dal IS NULL OR (entra_dal > creato AND scade > entra_dal) OR stato <> 'attesa')
);
CREATE INDEX ingressi_utente ON ingressi(utente_id, stato, creato);
-- una sola attesa lunga per persona: chiederla di nuovo non la accorcia e non la raddoppia
CREATE UNIQUE INDEX ingressi_una_attesa ON ingressi(utente_id) WHERE stato = 'attesa' AND entra_dal IS NOT NULL;
-- un ingresso bloccato o usato non torna indietro, e l'attesa non si accorcia (regola 4)
CREATE TRIGGER ingressi_solo_avanti BEFORE UPDATE ON ingressi
  WHEN (OLD.stato IN ('bloccato', 'usato') AND NEW.stato <> OLD.stato) OR (OLD.stato = 'approvato' AND NEW.stato = 'attesa')
    OR (OLD.entra_dal IS NOT NULL AND (NEW.entra_dal IS NULL OR NEW.entra_dal < OLD.entra_dal))
  BEGIN SELECT RAISE(ABORT, 'constraint failed: un ingresso non torna indietro'); END;
