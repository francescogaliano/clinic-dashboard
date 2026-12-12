-- =============================================================================
-- Quadro — il valore da seguire di una condizione (0023)
-- =============================================================================
-- Nel quadro clinico ogni condizione mostra, per difetto, l'ultimo referto della sua area.
-- Chi assiste può scegliere invece un parametro preciso da tenere sott'occhio
-- (per esempio l'LDL per il colesterolo alto): la scelta è sua, l'app non la indovina mai.
--   analita_id   il parametro scelto (NULL = l'ultimo referto dell'area)
-- Che il parametro sia della stessa persona lo controlla l'API; se il parametro viene
-- eliminato la condizione resta, e torna all'ultimo referto.
ALTER TABLE problemi ADD COLUMN analita_id TEXT REFERENCES analiti(id) ON DELETE SET NULL;
