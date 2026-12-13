-- 13/12/2026: percorsi, diagnosi e diario nel tempo (mockup Epi0–Epi7).
-- L'app non chiude e non apre niente da sola: calcola gli stati e chiede. Qui si ricorda cosa ha risposto chi segue.

-- 1. «Continua nel tempo»: un percorso che non si chiude (una cura o dei controlli senza fine).
--    Non si chiede più «È finito?». Solo sul passo da cui parte (lo controlla l'API).
CREATE TABLE percorsi_continui (
  radice_id   TEXT PRIMARY KEY REFERENCES eventi(id) ON DELETE CASCADE,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  dal         TEXT NOT NULL CHECK (dal GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*')
);
CREATE INDEX percorsi_continui_persona ON percorsi_continui(persona_id);

-- 2. Un percorso chiuso che riprende: resta la pausa (da quando era chiuso a quando è ripreso).
CREATE TABLE percorsi_riaperti (
  id          TEXT PRIMARY KEY,
  radice_id   TEXT NOT NULL REFERENCES eventi(id) ON DELETE CASCADE,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  concluso    TEXT NOT NULL CHECK (concluso GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*'),
  riaperto    TEXT NOT NULL CHECK (riaperto GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*'),
  CHECK (riaperto >= concluso)
);
CREATE INDEX percorsi_riaperti_persona ON percorsi_riaperti(persona_id);

-- 3. Una diagnosi risolta ha il giorno in cui è passata; «Non ancora» rimanda la domanda fino a un giorno.
ALTER TABLE problemi ADD COLUMN risolta_il TEXT CHECK (risolta_il IS NULL OR risolta_il GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]');
ALTER TABLE problemi ADD COLUMN chiedi_dal TEXT CHECK (chiedi_dal IS NULL OR chiedi_dal GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]');

-- 4. Le volte di una diagnosi che torna: «È tornata» chiude la volta passata qui e riapre la diagnosi.
--    Si contano, non si giudicano (regola 5).
CREATE TABLE problemi_volte (
  id           TEXT PRIMARY KEY,
  problema_id  TEXT NOT NULL REFERENCES problemi(id) ON DELETE CASCADE,
  persona_id   TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  dal          TEXT NOT NULL DEFAULT '' CHECK (dal = '' OR dal GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  al           TEXT NOT NULL CHECK (al GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  CHECK (dal = '' OR al >= dal)
);
CREATE INDEX problemi_volte_problema ON problemi_volte(problema_id);
