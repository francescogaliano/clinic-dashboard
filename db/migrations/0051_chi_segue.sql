-- Chi segue la scheda (19/12/2026, doc 34). Serve solo a mettere prima nel ＋ ciò che serve più spesso e a proporre,
-- una volta, le cose utili quando quello che si scrive le rende utili. Non toglie niente e non giudica (regola 5).
-- È un dato della scheda: si scrive solo con la scheda attiva (dopo il permesso della persona), si esporta e si cancella con lei.

CREATE TABLE segue (
  persona_id TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  fenotipo   TEXT NOT NULL CHECK (fenotipo IN ('anziano', 'oncologico', 'bambino', 'disabilita', 'cronico', 'cicli')),
  -- scelto in «Chi segui?» o in «Cosa segui»; proposto = accettato da una proposta
  origine    TEXT NOT NULL CHECK (origine IN ('scelto', 'proposto')),
  dal        TEXT NOT NULL,
  da_utente  TEXT REFERENCES utenti(id) ON DELETE SET NULL,
  PRIMARY KEY (persona_id, fenotipo)
);

CREATE TABLE segue_proposte (
  persona_id TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  fenotipo   TEXT NOT NULL CHECK (fenotipo IN ('anziano', 'oncologico', 'bambino', 'disabilita', 'cronico', 'cicli')),
  risposta   TEXT NOT NULL CHECK (risposta IN ('si', 'non_ora', 'mai')),
  -- per «non ora»: a cosa si riferiva (il ciclo), così si ripropone solo al prossimo
  chiave     TEXT NOT NULL DEFAULT '' CHECK (length(chiave) <= 60),
  quando     TEXT NOT NULL,
  PRIMARY KEY (persona_id, fenotipo)
);

-- quando si è risposto a «Chi segui?» (anche «nessuna» o «salta»); NULL = non ancora chiesto
ALTER TABLE persone ADD COLUMN segue_chiesto TEXT;
-- proporre qualcosa da quello che si scrive (si spegne da «Cosa segui»)
ALTER TABLE persone ADD COLUMN segue_proposte INTEGER NOT NULL DEFAULT 1 CHECK (segue_proposte IN (0, 1));
