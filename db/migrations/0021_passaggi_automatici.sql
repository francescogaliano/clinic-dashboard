-- =============================================================================
-- Quadro — passaggi chiusi da soli (0021)
-- =============================================================================
-- Segnare fatto un impegno chiude anche ricetta, prenotazione e ticket ancora da fare
-- («se è stato fatto, c'erano»). Se poi l'impegno torna da fare (non era stato fatto, o era
-- collegato alla visita sbagliata) quei passaggi devono tornare com'erano, e solo quelli:
-- una prenotazione spuntata a mano resta spuntata.
--   automatico   1 = chiuso dall'app insieme al «fatto», 0 = deciso dall'utente
ALTER TABLE passaggi ADD COLUMN automatico INTEGER NOT NULL DEFAULT 0 CHECK (automatico IN (0, 1));
