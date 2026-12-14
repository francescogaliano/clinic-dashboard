-- 0032 · Il ritmo di una medicina («come si prende») fa parte di ogni cambio di dose (Francesco, 14/12/2026).
-- Prima il ritmo stava solo sulla medicina: cambiarlo «dal 15/12» lo cambiava subito, anche per i giorni prima.
-- come = '' : il cambio non tocca il ritmo (vale quello di prima); altrimenti l'oggetto JSON del ritmo
-- (modo, giorni, giorno_mese, ogni, ciclo_si, ciclo_no, dopo_id, dopo_giorni, bisogno_*, orari), validato dall'API.
-- Due cambi nello stesso giorno li rifiuta già il database (UNIQUE farmaco_id, dal dalla 0002).
ALTER TABLE farmaci_fasi ADD COLUMN come TEXT NOT NULL DEFAULT '' CHECK (come = '' OR (come LIKE '{%}' AND length(come) <= 4000));
