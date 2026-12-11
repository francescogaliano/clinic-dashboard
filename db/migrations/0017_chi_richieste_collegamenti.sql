-- =============================================================================
-- Quadro — percorsi, secondo rilascio (0017)
-- =============================================================================
-- 1. «Chi» e «come» di un passaggio: la ricetta la fa il medico di base, lo
--    specialista si sente per email. Il medico e' della rubrica della persona
--    (che sia della STESSA persona lo controlla l'API).
ALTER TABLE passaggi ADD COLUMN medico_id TEXT REFERENCES medici(id) ON DELETE SET NULL;
ALTER TABLE passaggi ADD COLUMN modalita TEXT NOT NULL DEFAULT ''
  CHECK (modalita IN ('', 'presenza', 'email', 'telefono', 'messaggio', 'video'));
ALTER TABLE passaggi ADD COLUMN nota TEXT NOT NULL DEFAULT '' CHECK (length(nota) <= 200);

-- 2. Un esame chiesto da piu' medici: per ogni richiesta (un passo d'origine
--    dell'esame) quali parametri chiedeva. I valori restano uno solo, nell'esame;
--    qui si dice soltanto chi li aveva chiesti. Che da_id sia davvero un'origine
--    dell'esame, e tutto della stessa persona, lo controlla l'API.
CREATE TABLE richieste_valori (
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  evento_id   TEXT NOT NULL REFERENCES eventi(id) ON DELETE CASCADE,
  da_id       TEXT NOT NULL REFERENCES eventi(id) ON DELETE CASCADE,
  analita_id  TEXT NOT NULL REFERENCES analiti(id) ON DELETE CASCADE,
  PRIMARY KEY (evento_id, da_id, analita_id),
  CHECK (evento_id <> da_id)
);
CREATE INDEX richieste_valori_persona ON richieste_valori(persona_id);
CREATE INDEX richieste_valori_analita ON richieste_valori(analita_id);

-- 3. Collegare un passo a qualcosa di gia' registrato: un impegno (anche fatto),
--    un documento, una medicina. Non e' «nasce da»: dice solo che le cose vanno
--    insieme. Evento con evento resta in eventi_collegati.
--    Da una parte sempre un passo (evento o impegno); un impegno con un evento si
--    scrive sempre dal lato dell'evento; due impegni in ordine (da < a): cosi' ogni
--    coppia ha una riga sola.
CREATE TABLE collegamenti (
  id           TEXT PRIMARY KEY,
  persona_id   TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  da_evento    TEXT REFERENCES eventi(id) ON DELETE CASCADE,
  da_scadenza  TEXT REFERENCES scadenze(id) ON DELETE CASCADE,
  a_scadenza   TEXT REFERENCES scadenze(id) ON DELETE CASCADE,
  a_allegato   TEXT REFERENCES allegati(id) ON DELETE CASCADE,
  a_farmaco    TEXT REFERENCES farmaci(id) ON DELETE CASCADE,
  creato       TEXT NOT NULL CHECK (creato GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*'),
  CHECK ((da_evento IS NULL) <> (da_scadenza IS NULL)),
  CHECK ((CASE WHEN a_scadenza IS NULL THEN 0 ELSE 1 END) + (CASE WHEN a_allegato IS NULL THEN 0 ELSE 1 END)
         + (CASE WHEN a_farmaco IS NULL THEN 0 ELSE 1 END) = 1),
  CHECK (da_scadenza IS NULL OR a_scadenza IS NULL OR da_scadenza < a_scadenza)
);
CREATE INDEX collegamenti_persona ON collegamenti(persona_id);
CREATE UNIQUE INDEX collegamenti_es ON collegamenti(da_evento, a_scadenza) WHERE da_evento IS NOT NULL AND a_scadenza IS NOT NULL;
CREATE UNIQUE INDEX collegamenti_ea ON collegamenti(da_evento, a_allegato) WHERE da_evento IS NOT NULL AND a_allegato IS NOT NULL;
CREATE UNIQUE INDEX collegamenti_ef ON collegamenti(da_evento, a_farmaco) WHERE da_evento IS NOT NULL AND a_farmaco IS NOT NULL;
CREATE UNIQUE INDEX collegamenti_ss ON collegamenti(da_scadenza, a_scadenza) WHERE da_scadenza IS NOT NULL AND a_scadenza IS NOT NULL;
CREATE UNIQUE INDEX collegamenti_sa ON collegamenti(da_scadenza, a_allegato) WHERE da_scadenza IS NOT NULL AND a_allegato IS NOT NULL;
CREATE UNIQUE INDEX collegamenti_sf ON collegamenti(da_scadenza, a_farmaco) WHERE da_scadenza IS NOT NULL AND a_farmaco IS NOT NULL;
