-- =============================================================================
-- Quadro — passi che nascono da piu' passi; medico sentito a distanza (0012)
-- =============================================================================
-- origine_id (eventi e impegni) resta l'origine principale: e' il ramo sotto
-- cui il passo compare nel percorso. Qui stanno le origini IN PIU': i
-- risultati che confluiscono in un consulto, gli esami che portano a una
-- visita di controllo. Il passo d'origine e' sempre un evento gia' successo.
CREATE TABLE provenienze (
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  da_id       TEXT NOT NULL REFERENCES eventi(id) ON DELETE CASCADE,
  evento_id   TEXT REFERENCES eventi(id) ON DELETE CASCADE,
  scadenza_id TEXT REFERENCES scadenze(id) ON DELETE CASCADE,
  -- esattamente uno fra evento e impegno
  CHECK ((evento_id IS NULL) <> (scadenza_id IS NULL)),
  CHECK (evento_id IS NULL OR evento_id <> da_id)
);
CREATE UNIQUE INDEX provenienze_evento ON provenienze(evento_id, da_id) WHERE evento_id IS NOT NULL;
CREATE UNIQUE INDEX provenienze_scadenza ON provenienze(scadenza_id, da_id) WHERE scadenza_id IS NOT NULL;
CREATE INDEX provenienze_da ON provenienze(da_id);

-- Come si e' svolto un evento: '' (non detto), di persona, o a distanza.
-- «Ho sentito il medico per email» e' una visita con modalita' 'email'.
ALTER TABLE eventi ADD COLUMN modalita TEXT NOT NULL DEFAULT ''
  CHECK (modalita IN ('', 'presenza', 'email', 'telefono', 'messaggio', 'video'));
