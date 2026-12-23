-- 0066 · Quante demo si aprono (23/12/2026). Solo totali: giorno, etichetta del link e passo. Mai chi, mai da dove, mai cosa scrive.
CREATE TABLE demo_conteggi (
  giorno TEXT NOT NULL CHECK (length(giorno) = 10),
  da     TEXT NOT NULL CHECK (length(da) BETWEEN 1 AND 24),
  passo  TEXT NOT NULL CHECK (passo IN ('aperta', 'registrati', 'account')),
  n      INTEGER NOT NULL DEFAULT 1 CHECK (n > 0),
  PRIMARY KEY (giorno, da, passo)
);
