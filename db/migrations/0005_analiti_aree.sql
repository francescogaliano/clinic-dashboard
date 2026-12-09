-- =============================================================================
-- Quadro — un parametro, piu' aree (migrazione 0005)
-- =============================================================================
-- Lo stesso parametro puo' servire a piu' specialita': la creatinina riguarda i
-- reni ma anche il cuore e il metabolismo; la glicemia il metabolismo e gli
-- occhi. Un'area sola per parametro era un errore di modello.
-- analiti.area_id resta come area PRINCIPALE (la prima); l'elenco completo e'
-- in analiti_aree. Le righe esistenti ricevono la loro area attuale.
CREATE TABLE analiti_aree (
  analita_id  TEXT NOT NULL REFERENCES analiti(id) ON DELETE CASCADE,
  persona_id  TEXT NOT NULL,
  area_id     TEXT NOT NULL,
  ordine      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (analita_id, area_id),
  FOREIGN KEY (persona_id, area_id) REFERENCES aree(persona_id, id)
);

INSERT INTO analiti_aree (analita_id, persona_id, area_id, ordine)
SELECT id, persona_id, area_id, 0 FROM analiti;

-- -----------------------------------------------------------------------------
-- Mappatura referto -> parametro
-- -----------------------------------------------------------------------------
-- nome_referto: il nome del valore ESATTAMENTE come stampato sul referto
-- (es. «LDL-COLESTEROLO (calc.)»). Traccia di partenza della mappatura, a mano
-- oggi e con l'AI domani; materiale per imparare nuovi sinonimi.
ALTER TABLE misure ADD COLUMN nome_referto TEXT NOT NULL DEFAULT '';
-- loinc: codice internazionale del parametro di laboratorio (facoltativo), quello
-- dei referti strutturati del Fascicolo Sanitario Elettronico. Rende la
-- mappatura confrontabile fra laboratori e trasportabile.
ALTER TABLE analiti ADD COLUMN loinc TEXT;
CREATE INDEX analiti_loinc ON analiti(persona_id, loinc);
