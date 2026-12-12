-- =============================================================================
-- Quadro — i legami di una condizione (0024)
-- =============================================================================
-- Fino a qui cure, referti e percorso di una condizione si deducevano dall'AREA:
-- sotto «pressione alta» compariva la statina del colesterolo perche' entrambe
-- stanno nel cuore. Ora i legami sono espliciti e li sceglie sempre l'utente
-- (regola 5: il prodotto non deduce a cosa serve un farmaco o un esame).
-- Che cura, referto e condizione siano della STESSA persona lo controlla l'API.

-- 1. Per quale condizione si prende una cura. «Non lo so» e' una risposta:
--    resta come domanda per il medico finche' non si sceglie. Le due cose
--    insieme non hanno senso e il database le rifiuta.
ALTER TABLE farmaci ADD COLUMN problema_id TEXT REFERENCES problemi(id) ON DELETE SET NULL;
ALTER TABLE farmaci ADD COLUMN problema_da_chiedere INTEGER NOT NULL DEFAULT 0
  CHECK (problema_da_chiedere IN (0, 1) AND (problema_da_chiedere = 0 OR problema_id IS NULL));

-- 2. I referti di una condizione: un prelievo puo' servire a piu' condizioni.
CREATE TABLE problemi_eventi (
  persona_id   TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  problema_id  TEXT NOT NULL REFERENCES problemi(id) ON DELETE CASCADE,
  evento_id    TEXT NOT NULL REFERENCES eventi(id) ON DELETE CASCADE,
  PRIMARY KEY (problema_id, evento_id)
);
CREATE INDEX problemi_eventi_persona ON problemi_eventi(persona_id);
CREATE INDEX problemi_eventi_evento ON problemi_eventi(evento_id);

-- 3. Le proposte a cui l'utente ha risposto «No»: non si ripropongono.
--    Una riga scarta UNA cura oppure UN referto per una condizione.
CREATE TABLE problemi_scartati (
  persona_id   TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  problema_id  TEXT NOT NULL REFERENCES problemi(id) ON DELETE CASCADE,
  farmaco_id   TEXT REFERENCES farmaci(id) ON DELETE CASCADE,
  evento_id    TEXT REFERENCES eventi(id) ON DELETE CASCADE,
  CHECK ((farmaco_id IS NULL) <> (evento_id IS NULL))
);
CREATE INDEX problemi_scartati_persona ON problemi_scartati(persona_id);
CREATE UNIQUE INDEX problemi_scartati_f ON problemi_scartati(problema_id, farmaco_id) WHERE farmaco_id IS NOT NULL;
CREATE UNIQUE INDEX problemi_scartati_e ON problemi_scartati(problema_id, evento_id) WHERE evento_id IS NOT NULL;
