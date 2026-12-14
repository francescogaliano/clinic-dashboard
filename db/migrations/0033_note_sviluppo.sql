-- Note di sviluppo: Francesco scrive dal pannello in cui si trova cosa non va o cosa cambiare.
-- Le rotte rispondono solo fuori da produzione (in prod la tabella resta vuota). Niente dati clinici:
-- il contesto e' solo dove si trova (vista, pannello, foglio, misure dello schermo).
CREATE TABLE note_sviluppo (
  id TEXT PRIMARY KEY,
  utente_id TEXT NOT NULL REFERENCES utenti(id),
  dove TEXT NOT NULL CHECK (length(dove) BETWEEN 1 AND 200),
  testo TEXT NOT NULL CHECK (length(trim(testo)) BETWEEN 1 AND 4000),
  contesto TEXT NOT NULL DEFAULT '{}' CHECK (contesto LIKE '{%}' AND length(contesto) <= 4000),
  immagine TEXT NOT NULL DEFAULT '' CHECK (immagine = '' OR immagine LIKE 'sviluppo/%.jpg'),
  stato TEXT NOT NULL DEFAULT 'aperta' CHECK (stato IN ('aperta', 'in_lavoro', 'fatta')),
  commit_fatta TEXT NOT NULL DEFAULT '' CHECK (stato = 'fatta' OR commit_fatta = ''),
  creata TEXT NOT NULL,
  aggiornata TEXT NOT NULL
);
CREATE INDEX note_sviluppo_dove ON note_sviluppo (dove, stato);
