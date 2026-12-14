-- 0031 · Una medicina «insieme» a un'altra, non solo «il giorno dopo» (Francesco, 14/12/2026).
-- Per il modo «dopo»: quanti giorni dopo l'altra medicina. 0 = lo stesso giorno (insieme), 1 = il giorno dopo (come prima,
-- ed è il valore di tutte le medicine che ci sono già), fino a 7.
ALTER TABLE farmaci ADD COLUMN dopo_giorni INTEGER NOT NULL DEFAULT 1 CHECK (dopo_giorni BETWEEN 0 AND 7);
