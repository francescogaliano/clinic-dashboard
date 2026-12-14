-- Quanto si prende a ogni orario, nell'unita' della medicina: {"08:00": 20, "20:00": 30}.
-- Vuoto = la dose scritta vale per tutti gli orari (come prima). Nei cambi di dose sta dentro `come` (0032).
ALTER TABLE farmaci ADD COLUMN quantita TEXT NOT NULL DEFAULT '{}' CHECK (quantita LIKE '{%}' AND length(quantita) <= 2000);
