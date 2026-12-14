-- 0030 · Le cose decise in visita e non ancora scritte (prova caregiver 14/12/2026).
-- Spuntando in una visita «Ha prescritto o cambiato una cura» o «Ha indicato una diagnosi», la promessa resta salvata sulla
-- visita finché non si scrivono (o si dice «non serve»): prima era solo nella memoria del telefono e si perdeva.
ALTER TABLE eventi ADD COLUMN da_scrivere TEXT NOT NULL DEFAULT ''
  CHECK (da_scrivere IN ('', 'cure', 'diagnosi', 'cure diagnosi'));
