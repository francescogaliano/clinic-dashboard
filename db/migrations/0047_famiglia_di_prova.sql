-- La famiglia inventata per provare l'app (17/12/2026): persone che non esistono, su richiesta di chi entra.
-- Il segno sta sul gruppo, così vale per tutte le sue persone: niente inviti, niente file, niente persone vere dentro,
-- e si toglie da sola dopo 14 giorni (lavori programmati). Per chi la prova: una sola alla volta.
ALTER TABLE spazi ADD COLUMN prova INTEGER NOT NULL DEFAULT 0 CHECK (prova IN (0, 1));
CREATE UNIQUE INDEX spazi_prova_una ON spazi(creato_da) WHERE prova = 1;
