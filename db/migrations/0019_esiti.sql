-- =============================================================================
-- Quadro — l'esito di un esame (0019)
-- =============================================================================
-- Un esame o un'immagine fatti hanno una fase in piu': l'esito da ricevere. Finche' non ci sono
-- valori o un documento, l'app lo mostra come passo tratteggiato. Qui si ricorda solo quando chi
-- segue la persona lo chiude a mano: «arrivato, niente da caricare» o «non arrivera'».
-- Una riga = esito chiuso; senza riga decide l'app (valori o documento). Che l'evento sia della
-- STESSA persona e sia un esame lo controlla l'API.
CREATE TABLE esiti_evento (
  evento_id   TEXT PRIMARY KEY REFERENCES eventi(id) ON DELETE CASCADE,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  stato       TEXT NOT NULL CHECK (stato IN ('ricevuto', 'non_arriva')),
  segnato     TEXT NOT NULL CHECK (segnato GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*')
);
CREATE INDEX esiti_evento_persona ON esiti_evento(persona_id);
