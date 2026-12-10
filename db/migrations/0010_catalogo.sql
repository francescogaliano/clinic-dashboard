-- =============================================================================
-- Quadro — catalogo dei parametri (migrazione 0010)
-- =============================================================================
-- catalogo: id della voce del catalogo di riferimento (packages/shared/src/
-- catalogo.ts) a cui l'utente ha collegato il parametro. Da' al parametro
-- un'identita' comune fra laboratori (nome + grandezza), il codice LOINC e
-- l'unita' in cui mostrare le misure convertibili.
-- Una voce, un solo parametro per persona: due parametri sulla stessa voce
-- sono un doppione da fondere (decide l'utente), e il database lo impedisce.
ALTER TABLE analiti ADD COLUMN catalogo TEXT
  CHECK (catalogo IS NULL OR (catalogo <> '' AND catalogo NOT GLOB '*[^a-z0-9_]*'));
CREATE UNIQUE INDEX analiti_catalogo ON analiti(persona_id, catalogo) WHERE catalogo IS NOT NULL;
