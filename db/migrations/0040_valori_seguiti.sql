-- 0040 · Valori «da seguire» (mockup Val5, 15/12/2026): li sceglie chi segue la persona, mai l'app.
ALTER TABLE analiti ADD COLUMN seguito INTEGER NOT NULL DEFAULT 0 CHECK (seguito IN (0, 1));
