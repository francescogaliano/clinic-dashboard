-- Una scheda può stare in più famiglie (17/12/2026, doc 31): la famiglia è un'etichetta, quindi le etichette stanno in una tabella loro.
-- Cambia solo dove la scheda compare: chi la vede (membri) non si tocca.
CREATE TABLE spazi_famiglie (
  spazio_id   TEXT NOT NULL REFERENCES spazi(id) ON DELETE CASCADE,
  famiglia_id TEXT NOT NULL REFERENCES famiglie(id) ON DELETE CASCADE,
  PRIMARY KEY (spazio_id, famiglia_id)
);
CREATE INDEX spazi_famiglie_famiglia ON spazi_famiglie(famiglia_id);
INSERT INTO spazi_famiglie (spazio_id, famiglia_id) SELECT id, famiglia_id FROM spazi WHERE famiglia_id IS NOT NULL;
ALTER TABLE spazi DROP COLUMN famiglia_id;
-- Un invito senza famiglia (inviti.famiglia_id vuoto, spazio_id = la prima scheda che apre) dà accesso alle sole schede scelte.
