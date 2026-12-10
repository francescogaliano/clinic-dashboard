-- =============================================================================
-- Quadro — il nome (facoltativo) di un percorso (migrazione 0016)
-- =============================================================================
-- Un percorso e' cio' che nasce da un passo senza origine (la radice): la
-- visita da cui e' partito tutto. Il nome e' facoltativo: senza, il percorso si
-- presenta con la sua radice («nasce da Visita ortopedica»).
CREATE TABLE nomi_percorso (
  radice_id   TEXT PRIMARY KEY REFERENCES eventi(id) ON DELETE CASCADE,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  nome        TEXT NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 80 AND nome = trim(nome)),
  modificato  TEXT NOT NULL CHECK (modificato GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*')
);
CREATE INDEX nomi_percorso_persona ON nomi_percorso(persona_id);
