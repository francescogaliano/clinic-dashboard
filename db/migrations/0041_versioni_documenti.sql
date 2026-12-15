-- 0041 · Versioni dei documenti (mockup Ver0-Ver4, 15/12/2026).
-- Quando arriva il rinnovo (esenzione, piano terapeutico, invalidità) la versione nuova prende il posto della vecchia:
-- la vecchia resta, con il suo file e la sua scadenza, e punta alla nuova con sostituito_da.
-- In uso = sostituito_da NULL. Togliendo la nuova, la vecchia torna in uso da sola (ON DELETE SET NULL).
ALTER TABLE allegati ADD COLUMN sostituito_da TEXT REFERENCES allegati(id) ON DELETE SET NULL
  CHECK (sostituito_da IS NULL OR sostituito_da <> id);
ALTER TABLE allegati ADD COLUMN versione INTEGER NOT NULL DEFAULT 1 CHECK (versione >= 1);
-- una versione ne sostituisce una sola: la storia è una fila, mai un albero
CREATE UNIQUE INDEX allegati_sostituito ON allegati(sostituito_da) WHERE sostituito_da IS NOT NULL;
