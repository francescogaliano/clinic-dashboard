-- =============================================================================
-- Quadro — il sintomo diventa dati, con il suo decorso (0056, 20/12/2026; doc 38, mockup SI1–SI3)
-- =============================================================================
-- Prima: durata, medicine usate e rimedio di un sintomo finivano scritti nel testo («Durata: …», «Usato: …»,
-- «Rimedio: …») e la modifica li rileggeva dal testo. Il link alle immagini di un esame strumentale finiva in
-- fondo al testo («Immagini: …»). Adesso sono campi veri, e il sintomo ha un decorso: punti nel tempo.

-- Quanto è durato. «in_corso» non ha data di fine; «giorni» può averla (data_fine, come i ricoveri).
ALTER TABLE eventi ADD COLUMN durata TEXT NOT NULL DEFAULT ''
  CHECK (durata IN ('', 'meno_ora', 'ore', 'giorno', 'giorni', 'in_corso'));
ALTER TABLE eventi ADD COLUMN rimedio TEXT NOT NULL DEFAULT '' CHECK (length(rimedio) <= 300);
ALTER TABLE eventi ADD COLUMN link_immagini TEXT NOT NULL DEFAULT '' CHECK (length(link_immagini) <= 500);

-- Le medicine prese per un sintomo: ognuna con la SUA dose e il SUO periodo, che possono essere diversi da quelli
-- della cura in lista. La medicina sta sempre nella lista delle cure (farmaco_id): se non c'era, la si crea.
CREATE TABLE sintomo_medicine (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  evento_id   TEXT NOT NULL REFERENCES eventi(id) ON DELETE CASCADE,
  farmaco_id  TEXT NOT NULL REFERENCES farmaci(id) ON DELETE CASCADE,
  dose        TEXT NOT NULL DEFAULT '' CHECK (length(dose) <= 100),     -- «1 compressa da 1000 mg», com'è stata presa
  quanto      TEXT NOT NULL DEFAULT '' CHECK (length(quanto) <= 100),   -- «al bisogno, massimo 3 al giorno»
  dal         TEXT NOT NULL CHECK (dal GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  al          TEXT CHECK (al IS NULL OR al GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  creato      TEXT NOT NULL,
  CHECK (al IS NULL OR al >= dal)
);
CREATE UNIQUE INDEX sintomo_medicine_una ON sintomo_medicine(evento_id, farmaco_id);
CREATE INDEX sintomo_medicine_farmaco ON sintomo_medicine(farmaco_id);

-- Come va: un punto nel tempo. Il fastidio è come lo racconta chi scrive (0–10), mai giudicato (regola 5).
CREATE TABLE decorso (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  evento_id   TEXT NOT NULL REFERENCES eventi(id) ON DELETE CASCADE,
  quando      TEXT NOT NULL CHECK (quando GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*'),  -- giorno, e l'ora se c'è
  andamento   TEXT NOT NULL CHECK (andamento IN ('inizio', 'meglio', 'uguale', 'peggio', 'finito')),
  fastidio    INTEGER CHECK (fastidio IS NULL OR fastidio BETWEEN 0 AND 10),
  rimedio     TEXT NOT NULL DEFAULT '' CHECK (length(rimedio) <= 300),
  nota        TEXT NOT NULL DEFAULT '' CHECK (length(nota) <= 1000),
  creato      TEXT NOT NULL,
  da_utente   TEXT REFERENCES utenti(id) ON DELETE SET NULL
);
CREATE INDEX decorso_evento ON decorso(evento_id, quando);
-- un solo «è finito» per sintomo
CREATE UNIQUE INDEX decorso_un_finito ON decorso(evento_id) WHERE andamento = 'finito';

-- Le medicine prese in quel punto del decorso (una presa in più).
CREATE TABLE decorso_prese (
  decorso_id  TEXT NOT NULL REFERENCES decorso(id) ON DELETE CASCADE,
  uso_id      TEXT NOT NULL REFERENCES sintomo_medicine(id) ON DELETE CASCADE,
  PRIMARY KEY (decorso_id, uso_id)
);

-- -----------------------------------------------------------------------------
-- I sintomi già scritti: dalle righe fisse del testo ai campi (stesso formato di Guidato.tsx al 19/12/2026).
-- Ogni riga si toglie dal testo solo se si è letta tutta; quello che non si riconosce resta nel testo.
-- -----------------------------------------------------------------------------
-- Durata (prima riga)
UPDATE eventi SET
  durata = CASE lower(substr(testo, 9, instr(testo || char(10), char(10)) - 10))
    WHEN 'meno di un’ora' THEN 'meno_ora' WHEN 'qualche ora' THEN 'ore' WHEN 'tutto il giorno' THEN 'giorno'
    WHEN 'più giorni' THEN 'giorni' WHEN 'è ancora in corso' THEN 'in_corso' END,
  testo = substr(testo, instr(testo || char(10), char(10)) + 1)
WHERE tipo = 'nota' AND testo LIKE 'Durata: %'
  AND lower(substr(testo, 9, instr(testo || char(10), char(10)) - 10)) IN ('meno di un’ora', 'qualche ora', 'tutto il giorno', 'più giorni', 'è ancora in corso');

-- Medicine usate (riga «Usato: a, b.»): si collegano alle cure con lo stesso nome della stessa persona
CREATE TABLE _usato (evento_id TEXT PRIMARY KEY, persona_id TEXT, data TEXT, riga TEXT);
INSERT INTO _usato SELECT id, persona_id, data, substr(testo, 8, instr(testo || char(10), char(10)) - 9) FROM eventi WHERE tipo = 'nota' AND testo LIKE 'Usato: %';
INSERT OR IGNORE INTO sintomo_medicine (id, persona_id, evento_id, farmaco_id, dal, creato)
  SELECT 'sm_' || lower(hex(randomblob(8))), u.persona_id, u.evento_id, f.id, u.data, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  FROM _usato u JOIN farmaci f ON f.persona_id = u.persona_id AND instr(', ' || u.riga || ',', ', ' || f.nome || ',') > 0;
-- la riga si toglie solo se ogni nome è diventato un collegamento
UPDATE eventi SET testo = substr(testo, instr(testo || char(10), char(10)) + 1)
WHERE id IN (SELECT u.evento_id FROM _usato u
  WHERE (length(u.riga) - length(replace(u.riga, ',', '')) + 1) = (SELECT count(*) FROM sintomo_medicine s WHERE s.evento_id = u.evento_id));
DROP TABLE _usato;

-- Rimedio
UPDATE eventi SET rimedio = substr(testo, 10, instr(testo || char(10), char(10)) - 11),
  testo = substr(testo, instr(testo || char(10), char(10)) + 1)
WHERE tipo = 'nota' AND testo LIKE 'Rimedio: %' AND instr(testo || char(10), char(10)) - 11 BETWEEN 1 AND 300;

-- Un sintomo «ancora in corso» comincia il suo decorso dal giorno in cui è stato scritto
INSERT INTO decorso (id, persona_id, evento_id, quando, andamento, creato)
  SELECT 'dc_' || lower(hex(randomblob(8))), persona_id, id, data, 'inizio', strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM eventi WHERE durata <> '';

-- Il link alle immagini (ultima riga «Immagini: …» di un esame strumentale)
UPDATE eventi SET
  link_immagini = substr(testo, instr(testo, 'Immagini: ') + 10),
  testo = rtrim(substr(testo, 1, instr(testo, 'Immagini: ') - 1), char(10))
WHERE tipo = 'imaging' AND instr(testo, 'Immagini: ') > 0
  AND instr(substr(testo, instr(testo, 'Immagini: ')), char(10)) = 0
  AND length(substr(testo, instr(testo, 'Immagini: ') + 10)) BETWEEN 1 AND 500;
