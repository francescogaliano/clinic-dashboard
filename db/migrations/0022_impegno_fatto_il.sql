-- =============================================================================
-- Quadro — il giorno in cui un impegno è stato fatto (0022)
-- =============================================================================
-- «data» è il giorno dell'appuntamento (prenotato); il giorno in cui è stato fatto davvero
-- può essere un altro, e per un vaccino o un certificato è il dato principale. Prima finiva
-- solo sull'evento (che promemoria, vaccini e medicine non hanno) o sovrascriveva «data»,
-- così tornando indietro l'appuntamento vero si perdeva.
--   fatto_il   il giorno in cui è stato fatto (NULL finché è da fare)
ALTER TABLE scadenze ADD COLUMN fatto_il TEXT CHECK (fatto_il IS NULL OR fatto_il GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]');
UPDATE scadenze SET fatto_il = COALESCE((SELECT e.data FROM eventi e WHERE e.id = scadenze.evento_id), data, entro) WHERE fatto = 1;
