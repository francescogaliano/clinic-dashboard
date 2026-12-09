-- =============================================================================
-- Quadro — accesso (migrazione 0003)
-- =============================================================================
-- Per limitare i tentativi serve sapere da dove arrivano le richieste di codice.
-- Si salva un'impronta dell'indirizzo IP, mai l'indirizzo: basta per contare,
-- non per identificare.
ALTER TABLE codici_accesso ADD COLUMN ip_hash TEXT NOT NULL DEFAULT '';
CREATE INDEX codici_ip ON codici_accesso(ip_hash, creato);
CREATE INDEX sessioni_scadenza ON sessioni(scade);
