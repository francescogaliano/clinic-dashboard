-- =============================================================================
-- Quadro — ripristino di una sola scheda (0057, 20/12/2026; mockup AS5)
-- =============================================================================
-- Chi segue una scheda chiede di riportarla com'era in un giorno degli ultimi 30. Chi amministra prepara la «foto»
-- di quella scheda dalla copia cifrata, sul suo computer e con la sua chiave, e la carica senza vederne il contenuto
-- (il pannello mostra solo quante cose cambiano). Chi segue la scheda vede cosa torna e cosa sparisce, e conferma:
-- solo allora la scheda torna com'era. Ciò che sparisce va nel cestino per 30 giorni. La foto sta in R2 e si toglie
-- appena il ripristino è fatto, annullato o scaduto.
CREATE TABLE ripristini (
  id           TEXT PRIMARY KEY,
  persona_id   TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  chiesto_da   TEXT REFERENCES utenti(id) ON DELETE SET NULL,
  chiesto      TEXT NOT NULL,
  giorno       TEXT NOT NULL CHECK (giorno GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  motivo       TEXT NOT NULL CHECK (length(motivo) BETWEEN 3 AND 500),
  stato        TEXT NOT NULL DEFAULT 'chiesto' CHECK (stato IN ('chiesto', 'pronto', 'fatto', 'annullato', 'fallito')),
  foto_chiave  TEXT CHECK (foto_chiave IS NULL OR foto_chiave = 'ripristini/' || id || '.json'),
  riepilogo    TEXT CHECK (riepilogo IS NULL OR json_valid(riepilogo)),     -- solo conteggi per tipo: è ciò che vede chi amministra
  preparato    TEXT,
  chiuso       TEXT,
  chiuso_da    TEXT REFERENCES utenti(id) ON DELETE SET NULL,
  nota         TEXT CHECK (nota IS NULL OR length(nota) <= 500),
  CHECK ((stato = 'chiesto') = (preparato IS NULL)),
  CHECK ((stato IN ('fatto', 'annullato', 'fallito')) = (chiuso IS NOT NULL)),
  CHECK ((stato = 'pronto') = (foto_chiave IS NOT NULL))
);
-- una sola richiesta aperta per scheda
CREATE UNIQUE INDEX ripristini_uno_aperto ON ripristini(persona_id) WHERE stato IN ('chiesto', 'pronto');
