-- 0042 · Il percorso guidato della visita (canvas PV0–PV17, 16/12/2026).
-- Tutto ciò che il percorso chiede ha un posto dove stare: prima, per una visita fatta, chi accompagnava, pubblico o
-- privato, indirizzo, telefono e codice si chiedevano e non si salvavano.

-- ---------------------------------------------------------------- eventi
-- «Non ricordo il giorno»: il mese, scritto come primo del mese (data_precisa lo dice: mai mostrarlo come un giorno vero)
ALTER TABLE eventi ADD COLUMN data_precisa TEXT NOT NULL DEFAULT 'giorno'
  CHECK (data_precisa = 'giorno' OR (data_precisa = 'mese' AND substr(data, 9, 2) = '01'));
-- un ricovero: dal… al…
ALTER TABLE eventi ADD COLUMN data_fine TEXT
  CHECK (data_fine IS NULL OR (data_fine GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND data_fine >= data AND data_precisa = 'giorno'));
-- «solo mattina o pomeriggio»: o l'ora o il momento, mai tutti e due
ALTER TABLE eventi ADD COLUMN momento TEXT NOT NULL DEFAULT ''
  CHECK (momento IN ('', 'mattina', 'pomeriggio', 'sera') AND (momento = '' OR ora = ''));
-- che genere di passo è, quando non è una visita in ambulatorio
ALTER TABLE eventi ADD COLUMN genere TEXT NOT NULL DEFAULT ''
  CHECK (genere IN ('', 'pronto_soccorso', 'ricovero', 'intervento', 'fisioterapia', 'vaccino', 'certificato', 'altro'));
ALTER TABLE eventi ADD COLUMN accompagna TEXT NOT NULL DEFAULT '' CHECK (length(accompagna) <= 200);
ALTER TABLE eventi ADD COLUMN canale     TEXT NOT NULL DEFAULT '' CHECK (canale IN ('', 'pubblico', 'privato'));
ALTER TABLE eventi ADD COLUMN indirizzo  TEXT NOT NULL DEFAULT '' CHECK (length(indirizzo) <= 200);
ALTER TABLE eventi ADD COLUMN telefono   TEXT NOT NULL DEFAULT '' CHECK (length(telefono) <= 40);
ALTER TABLE eventi ADD COLUMN codice     TEXT NOT NULL DEFAULT '' CHECK (length(codice) <= 60);
-- le domande lasciate per dopo da chi scrive («Basta così», «Non lo so»): chiavi separate da spazi, mai dedotte dall'app
ALTER TABLE eventi ADD COLUMN da_completare TEXT NOT NULL DEFAULT '' CHECK (length(da_completare) <= 200);
-- Il percorso di solito si ricava da «nasce da». Due eccezioni, decise da chi scrive:
--   percorso_suo = 1   nasce da un passo ma apre un percorso suo (la visita nefrologica chiesta dal cardiologo)
--   percorso_id        nasce da un altro percorso ma sta in questo (il passo da cui il percorso parte)
ALTER TABLE eventi ADD COLUMN percorso_id TEXT REFERENCES eventi(id) ON DELETE SET NULL CHECK (percorso_id IS NULL OR percorso_id <> id);
ALTER TABLE eventi ADD COLUMN percorso_suo INTEGER NOT NULL DEFAULT 0 CHECK (percorso_suo IN (0, 1) AND (percorso_suo = 0 OR percorso_id IS NULL));

-- gli altri medici presenti (il primo resta in eventi.medico_id)
CREATE TABLE eventi_medici (
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  evento_id   TEXT NOT NULL REFERENCES eventi(id) ON DELETE CASCADE,
  medico_id   TEXT NOT NULL REFERENCES medici(id) ON DELETE CASCADE,
  ordine      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (evento_id, medico_id)
);
CREATE INDEX eventi_medici_persona ON eventi_medici(persona_id);
CREATE INDEX eventi_medici_medico ON eventi_medici(medico_id);

-- ---------------------------------------------------------------- agenda
ALTER TABLE scadenze ADD COLUMN genere TEXT NOT NULL DEFAULT ''
  CHECK (genere IN ('', 'pronto_soccorso', 'ricovero', 'intervento', 'fisioterapia', 'vaccino', 'certificato', 'altro'));
ALTER TABLE scadenze ADD COLUMN da_completare TEXT NOT NULL DEFAULT '' CHECK (length(da_completare) <= 200);
-- con più medici nella stessa visita: chi l'ha chiesto (medico_id resta il medico DA CUI andare)
ALTER TABLE scadenze ADD COLUMN deciso_da TEXT REFERENCES medici(id) ON DELETE SET NULL;
ALTER TABLE scadenze ADD COLUMN percorso_id TEXT REFERENCES eventi(id) ON DELETE SET NULL;
-- il nome del percorso nuovo che aprirà quando sarà fatto
ALTER TABLE scadenze ADD COLUMN percorso_nome TEXT NOT NULL DEFAULT '' CHECK (length(percorso_nome) <= 80 AND (percorso_nome = '' OR percorso_id IS NULL));
-- esami sulla stessa ricetta: stessa chiave. Restano impegni separati, perché si possono fare in giorni diversi
ALTER TABLE scadenze ADD COLUMN ricetta_gruppo TEXT NOT NULL DEFAULT '' CHECK (length(ricetta_gruppo) <= 60);
CREATE INDEX scadenze_ricetta ON scadenze(persona_id, ricetta_gruppo) WHERE ricetta_gruppo <> '';

-- ---------------------------------------------------------------- medicine
ALTER TABLE farmaci ADD COLUMN da_completare TEXT NOT NULL DEFAULT '' CHECK (length(da_completare) <= 200);
ALTER TABLE farmaci ADD COLUMN deciso_da TEXT REFERENCES medici(id) ON DELETE SET NULL;
ALTER TABLE farmaci_fasi ADD COLUMN deciso_da TEXT REFERENCES medici(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------- diagnosi
-- «da escludere», accanto a certa e sospetta. Il vincolo di una colonna non si allarga: si passa da una colonna nuova,
-- senza ricostruire la tabella (toglierla cancellerebbe a cascata referti collegati e volte).
ALTER TABLE problemi ADD COLUMN certezza_0042 TEXT NOT NULL DEFAULT '' CHECK (certezza_0042 IN ('', 'certo', 'da_confermare', 'da_escludere'));
UPDATE problemi SET certezza_0042 = certezza;
ALTER TABLE problemi DROP COLUMN certezza;
ALTER TABLE problemi RENAME COLUMN certezza_0042 TO certezza;
ALTER TABLE problemi ADD COLUMN deciso_da TEXT REFERENCES medici(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------- domande per il medico, con la risposta
-- Prima della visita le domande si scrivono sull'impegno (scadenze.domande); raccontando la visita ognuna diventa una riga
-- qui: con la risposta, o ancora aperta se non se n'è parlato.
CREATE TABLE domande (
  id           TEXT PRIMARY KEY,
  persona_id   TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  testo        TEXT NOT NULL CHECK (trim(testo) <> '' AND length(testo) <= 500),
  stato        TEXT NOT NULL DEFAULT 'aperta' CHECK (stato IN ('aperta', 'risposta', 'chiusa')),
  risposta     TEXT NOT NULL DEFAULT '' CHECK (length(risposta) <= 2000),
  scadenza_id  TEXT REFERENCES scadenze(id) ON DELETE SET NULL,   -- l'impegno per cui era stata scritta
  risposta_in  TEXT REFERENCES eventi(id) ON DELETE SET NULL,     -- la visita in cui ha avuto risposta
  creata       TEXT NOT NULL CHECK (creata GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*'),
  CHECK (stato = 'risposta' OR (risposta = '' AND risposta_in IS NULL))
);
CREATE INDEX domande_persona ON domande(persona_id, stato);
CREATE INDEX domande_risposta ON domande(risposta_in);

-- ---------------------------------------------------------------- salvataggi ripetibili
-- Una visita e tutto ciò che ne nasce si salvano insieme, con una chiave scelta dal telefono: se la risposta si perde e si
-- preme di nuovo Salva, la chiave dice che c'è già e non nasce un doppione. Solo un'impronta del contenuto, non il contenuto.
CREATE TABLE salvataggi (
  chiave      TEXT PRIMARY KEY CHECK (length(chiave) BETWEEN 16 AND 60),
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  evento_id   TEXT NOT NULL REFERENCES eventi(id) ON DELETE CASCADE,
  impronta    TEXT NOT NULL CHECK (length(impronta) = 64),
  creato      TEXT NOT NULL CHECK (creato GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*')
);
CREATE INDEX salvataggi_persona ON salvataggi(persona_id);
CREATE INDEX salvataggi_evento ON salvataggi(evento_id);
