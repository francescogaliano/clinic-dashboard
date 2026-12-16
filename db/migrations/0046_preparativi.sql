-- 0046 · Un impegno può servire a più di una cosa (16/12/2026): le stesse urine per il nefrologo e per il diabetologo.
-- `scadenze.per_id` resta la prima cosa che l'impegno prepara; qui stanno le altre, come `provenienze` per le origini in più.
CREATE TABLE preparativi (
  persona_id   TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  scadenza_id  TEXT NOT NULL REFERENCES scadenze(id) ON DELETE CASCADE,   -- l'esame da fare prima
  per_id       TEXT NOT NULL REFERENCES scadenze(id) ON DELETE CASCADE,   -- la visita che lo aspetta
  PRIMARY KEY (scadenza_id, per_id),
  CHECK (scadenza_id <> per_id)
);
CREATE INDEX preparativi_per ON preparativi(per_id);
CREATE INDEX preparativi_persona ON preparativi(persona_id);
