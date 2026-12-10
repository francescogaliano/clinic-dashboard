-- Quadro — anagrafica completa della persona seguita (migrazione 0008)
-- «indirizzo» resta la residenza; il domicilio si scrive solo se diverso.
-- Colonne con predefinito: compatibile SQLite e Postgres, nessuna riga da riscrivere.
ALTER TABLE persone ADD COLUMN luogo_nascita TEXT NOT NULL DEFAULT '';
ALTER TABLE persone ADD COLUMN domicilio TEXT NOT NULL DEFAULT '';
