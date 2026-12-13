-- =============================================================================
-- Quadro — come si prende una medicina (0027)
-- =============================================================================
-- Fino a qui c'erano solo gli orari di ogni giorno (o nessun orario = al bisogno) e un giorno della
-- settimana scritto a parole. Mancavano le forme vere delle prescrizioni (13/12/2026, Francesco):
-- alcuni giorni, una volta al mese, ogni N giorni, a cicli, il giorno dopo un'altra medicina,
-- una volta sola, al bisogno «se…» con un massimo e una distanza. Il programma a scalare usa gli
-- scalini che c'erano già (farmaci_fasi) e la fine programmata.
--   modo          '' = ogni giorno agli orari (o al bisogno se non ci sono orari, come prima)
--                 giorni | mese | ogni | ciclo | dopo | una_volta | bisogno
--   giorni        «lun,mer,ven» (per modo giorni: anche uno solo = una volta a settimana)
--   giorno_mese   1–31 (per modo mese)
--   ogni          ogni quanti giorni (per modo ogni), dal giorno «dal»
--   ciclo_si/no   giorni sì e giorni no (per modo ciclo), dal giorno «dal»
--   dopo_id       l'altra medicina (per modo dopo: il giorno dopo la sua); della STESSA persona (API)
--   bisogno_*     se…, massimo per giorno o settimana, ore di distanza (per modo bisogno)
-- Nessun giudizio clinico (regola 5): sono le regole scritte dal medico, ricopiate.
ALTER TABLE farmaci ADD COLUMN giorni TEXT NOT NULL DEFAULT ''
  CHECK (giorni = '' OR (giorni NOT GLOB '*[^a-z,]*' AND giorni NOT GLOB '*,,*' AND giorni NOT GLOB ',*' AND giorni NOT GLOB '*,'));
ALTER TABLE farmaci ADD COLUMN giorno_mese INTEGER CHECK (giorno_mese IS NULL OR giorno_mese BETWEEN 1 AND 31);
ALTER TABLE farmaci ADD COLUMN ogni INTEGER CHECK (ogni IS NULL OR ogni BETWEEN 2 AND 366);
ALTER TABLE farmaci ADD COLUMN ciclo_si INTEGER CHECK (ciclo_si IS NULL OR ciclo_si BETWEEN 1 AND 366);
ALTER TABLE farmaci ADD COLUMN ciclo_no INTEGER CHECK (ciclo_no IS NULL OR ciclo_no BETWEEN 1 AND 366);
ALTER TABLE farmaci ADD COLUMN dopo_id TEXT REFERENCES farmaci(id) ON DELETE SET NULL CHECK (dopo_id IS NULL OR dopo_id <> id);
ALTER TABLE farmaci ADD COLUMN bisogno_se TEXT NOT NULL DEFAULT '' CHECK (length(bisogno_se) <= 300);
ALTER TABLE farmaci ADD COLUMN bisogno_max INTEGER CHECK (bisogno_max IS NULL OR bisogno_max BETWEEN 1 AND 24);
ALTER TABLE farmaci ADD COLUMN bisogno_per TEXT NOT NULL DEFAULT '' CHECK (bisogno_per IN ('', 'giorno', 'settimana'));
ALTER TABLE farmaci ADD COLUMN bisogno_ore INTEGER CHECK (bisogno_ore IS NULL OR bisogno_ore BETWEEN 1 AND 72);
-- il modo per ultimo: ogni modo vuole i suoi dati (il «dopo» no: se l'altra medicina si elimina resta da riscegliere)
ALTER TABLE farmaci ADD COLUMN modo TEXT NOT NULL DEFAULT ''
  CHECK (modo IN ('', 'giorni', 'mese', 'ogni', 'ciclo', 'dopo', 'una_volta', 'bisogno')
    AND (modo <> 'giorni' OR giorni <> '')
    AND (modo <> 'mese' OR giorno_mese IS NOT NULL)
    AND (modo <> 'ogni' OR ogni IS NOT NULL)
    AND (modo <> 'ciclo' OR (ciclo_si IS NOT NULL AND ciclo_no IS NOT NULL))
    AND (modo <> 'una_volta' OR (dal <> '' AND (fine = '' OR fine = dal)))
    AND (bisogno_max IS NULL OR bisogno_per <> ''));
