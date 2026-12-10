-- 0007: gli allegati diventano documenti ritrovabili.
--
-- Prima un file era descritto solo dal nome originale («scan_0034.pdf») e
-- doveva stare sotto un evento o un impegno. Ora ha:
--   tipo_doc   che documento e' (elenco chiuso, sotto)
--   etichetta  il titolo leggibile («Referto ecografia addome»)
--   data_doc   la data DEL DOCUMENTO, diversa da quella di caricamento
--   emesso_da  struttura o professionista che l'ha emesso; medico_id se in rubrica
--   note
-- e puo' stare da solo (tessera, esenzione, verbale d'invalidita'): al massimo
-- un padre, non piu' esattamente uno.
--
-- Ricostruzione della tabella (SQLite non cambia un CHECK): nessuna tabella
-- punta ad allegati; stessa sintassi in Postgres.

CREATE TABLE allegati_0007 (
  id           TEXT PRIMARY KEY,
  persona_id   TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  evento_id    TEXT REFERENCES eventi(id)   ON DELETE CASCADE,
  scadenza_id  TEXT REFERENCES scadenze(id) ON DELETE CASCADE,
  ordine       INTEGER NOT NULL DEFAULT 0,
  tipo_doc     TEXT NOT NULL DEFAULT 'altro' CHECK (tipo_doc IN ('referto','lettera_dimissione','impegnativa','ricetta','certificato',
                 'esenzione','piano_terapeutico','invalidita','consenso','fattura','documento_identita','altro')),
  etichetta    TEXT NOT NULL DEFAULT '',     -- titolo leggibile
  data_doc     TEXT CHECK (data_doc IS NULL OR data_doc GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  emesso_da    TEXT NOT NULL DEFAULT '',
  medico_id    TEXT REFERENCES medici(id) ON DELETE SET NULL,
  note         TEXT NOT NULL DEFAULT '',
  nome_file    TEXT NOT NULL DEFAULT '',     -- nome originale, conservato
  chiave       TEXT UNIQUE,                  -- persone/<persona>/allegati/<id>.<ext>; NULL finche' non caricato
  mime         TEXT NOT NULL DEFAULT '',
  byte         INTEGER,
  sha256       TEXT,
  valido_fino  TEXT CHECK (valido_fino IS NULL OR valido_fino GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  drive_url    TEXT NOT NULL DEFAULT '',     -- solo storico, mai usato per servire il file
  caricato     TEXT,
  CHECK ((evento_id IS NOT NULL) + (scadenza_id IS NOT NULL) <= 1)
);
INSERT INTO allegati_0007 (id, persona_id, evento_id, scadenza_id, ordine, etichetta, nome_file, chiave, mime, byte, sha256, valido_fino, drive_url, caricato)
  SELECT id, persona_id, evento_id, scadenza_id, ordine, etichetta, nome_file, chiave, mime, byte, sha256, valido_fino, drive_url, caricato FROM allegati;
DROP TABLE allegati;
ALTER TABLE allegati_0007 RENAME TO allegati;
CREATE INDEX allegati_persona ON allegati(persona_id, data_doc);
CREATE INDEX allegati_evento ON allegati(evento_id);
CREATE INDEX allegati_scadenza ON allegati(scadenza_id);

-- i referti gia' attaccati a una visita, un esame o un'immagine sono referti
UPDATE allegati SET tipo_doc = 'referto'
 WHERE evento_id IN (SELECT id FROM eventi WHERE tipo IN ('visita','esame','imaging'));
-- data del documento = data dell'evento a cui e' attaccato, se non c'e' altro
UPDATE allegati SET data_doc = (SELECT data FROM eventi WHERE eventi.id = allegati.evento_id)
 WHERE data_doc IS NULL AND evento_id IS NOT NULL;
