-- 0044 · Medici di riferimento e contatti d'emergenza (16/12/2026).
-- Il medico di base era un testo a parte nel profilo (persone.mdb_*), scollegato dalla rubrica: niente orari, email, note.
-- Ora è un medico della rubrica segnato `di_base` (uno solo per persona); `preferito` sono gli altri che la seguono e si vogliono a portata di mano.
-- Le colonne mdb_* restano solo per una scheda in bozza, che non ha ancora la rubrica.
ALTER TABLE medici ADD COLUMN di_base INTEGER NOT NULL DEFAULT 0 CHECK (di_base IN (0, 1));
ALTER TABLE medici ADD COLUMN preferito INTEGER NOT NULL DEFAULT 0 CHECK (preferito IN (0, 1));

-- un contatto può avere due numeri, e si dice chi è per la persona («figlia», «vicino»): le parole di packages/shared/src/relazioni.ts
ALTER TABLE contatti_emergenza ADD COLUMN tel2 TEXT NOT NULL DEFAULT '';
ALTER TABLE contatti_emergenza ADD COLUMN legame TEXT NOT NULL DEFAULT '' CHECK (legame IN ('',
  'moglie', 'marito', 'compagna', 'compagno', 'figlia', 'figlio', 'madre', 'padre', 'sorella', 'fratello', 'nipote', 'nuora', 'genero',
  'nonna', 'nonno', 'zia', 'zio', 'cugina', 'cugino', 'suocera', 'suocero', 'cognata', 'cognato',
  'amica', 'amico', 'vicina', 'vicino', 'assistente familiare', 'infermiera', 'infermiere', 'medica', 'medico', 'tutrice', 'tutore', 'altro'));

-- Ciò che era scritto nel profilo passa in rubrica. Se quel medico c'è già (stesso nome) è lui; se no entra adesso.
UPDATE medici SET di_base = 1 WHERE id IN (
  SELECT MIN(m.id) FROM medici m JOIN persone p ON p.id = m.persona_id
  WHERE trim(p.mdb_nome) <> '' AND lower(trim(m.nome)) = lower(trim(p.mdb_nome)) GROUP BY m.persona_id);
-- si riempiono solo i campi vuoti; un numero o un indirizzo diverso non si perde: va nelle note
UPDATE medici SET
  tel = CASE WHEN medici.tel = '' THEN p.mdb_telefono ELSE medici.tel END,
  cell = CASE WHEN medici.cell = '' THEN p.mdb_cellulare ELSE medici.cell END,
  indirizzo = CASE WHEN medici.indirizzo = '' THEN p.mdb_indirizzo ELSE medici.indirizzo END,
  note = ltrim(medici.note
    || CASE WHEN p.mdb_telefono <> '' AND medici.tel <> '' AND replace(medici.tel, ' ', '') <> replace(p.mdb_telefono, ' ', '') THEN ' · Altro telefono: ' || p.mdb_telefono ELSE '' END
    || CASE WHEN p.mdb_cellulare <> '' AND medici.cell <> '' AND replace(medici.cell, ' ', '') <> replace(p.mdb_cellulare, ' ', '') THEN ' · Altro cellulare: ' || p.mdb_cellulare ELSE '' END
    || CASE WHEN p.mdb_indirizzo <> '' AND medici.indirizzo <> '' AND lower(medici.indirizzo) <> lower(p.mdb_indirizzo) THEN ' · Altro indirizzo: ' || p.mdb_indirizzo ELSE '' END, ' ·')
  FROM persone p WHERE p.id = medici.persona_id AND medici.di_base = 1;
INSERT INTO medici (id, persona_id, nome, specialita, tel, cell, indirizzo, di_base)
  SELECT 'med_base_' || p.id, p.id, trim(p.mdb_nome), 'Medico di base', p.mdb_telefono, p.mdb_cellulare, p.mdb_indirizzo, 1 FROM persone p
  WHERE trim(p.mdb_nome) <> '' AND p.stato <> 'bozza' AND NOT EXISTS (SELECT 1 FROM medici m WHERE m.persona_id = p.id AND m.di_base = 1);
UPDATE persone SET mdb_nome = '', mdb_telefono = '', mdb_cellulare = '', mdb_indirizzo = ''
  WHERE EXISTS (SELECT 1 FROM medici m WHERE m.persona_id = persone.id AND m.di_base = 1);

CREATE UNIQUE INDEX medici_di_base ON medici(persona_id) WHERE di_base = 1;
