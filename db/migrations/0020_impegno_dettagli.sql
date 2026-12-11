-- =============================================================================
-- Quadro — cio' che serve sapere di un appuntamento (0020)
-- =============================================================================
-- Dalla mappatura dei pannelli (doc 10): un impegno (visita o esame da fare) deve dire, a chi non
-- sa niente, dove andare, cosa fare prima, chi accompagna e quanto costa. Campi tutti facoltativi.
--   preparazione   digiuno, farmaci da sospendere… (prima finiva in «note», che e' il MOTIVO)
--   indirizzo      via e citta' (per la mappa); «dove» resta il nome del posto
--   telefono       della struttura (quello del medico sta in medici)
--   codice         codice della prenotazione (CUP o del centro)
--   nre, nre_scade numero della ricetta elettronica (impegnativa) e fino a quando vale
--   accompagna     chi accompagna e come («Marco, passa alle 7:45»)
--   costo_cent     ticket o fattura, in centesimi
ALTER TABLE scadenze ADD COLUMN preparazione TEXT NOT NULL DEFAULT '' CHECK (length(preparazione) <= 1000);
ALTER TABLE scadenze ADD COLUMN indirizzo    TEXT NOT NULL DEFAULT '' CHECK (length(indirizzo) <= 200);
ALTER TABLE scadenze ADD COLUMN telefono     TEXT NOT NULL DEFAULT '' CHECK (length(telefono) <= 40);
ALTER TABLE scadenze ADD COLUMN codice       TEXT NOT NULL DEFAULT '' CHECK (length(codice) <= 60);
ALTER TABLE scadenze ADD COLUMN nre          TEXT NOT NULL DEFAULT '' CHECK (length(nre) <= 40);
ALTER TABLE scadenze ADD COLUMN nre_scade    TEXT CHECK (nre_scade IS NULL OR nre_scade GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]');
ALTER TABLE scadenze ADD COLUMN accompagna   TEXT NOT NULL DEFAULT '' CHECK (length(accompagna) <= 200);
ALTER TABLE scadenze ADD COLUMN costo_cent   INTEGER CHECK (costo_cent IS NULL OR (costo_cent >= 0 AND costo_cent <= 10000000));
