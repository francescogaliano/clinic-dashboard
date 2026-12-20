-- =============================================================================
-- Quadro — chi rappresenta per legge una persona (0058, 20/12/2026; doc 39, mockup CP5 e CP6)
-- =============================================================================
-- Fino a oggi l'app sapeva solo che per una scheda «decide un rappresentante legale» (persone.base_giuridica),
-- non CHI. Così ogni delegato della scheda valeva come rappresentante e faceva entrare chi voleva.
-- Da qui ogni rappresentante è una riga: un account (utente_id) oppure, finché non entra, solo nome ed email.
-- Possono essere più di uno (due genitori; un tutore e un familiare). Far entrare altre persone in una scheda
-- con un rappresentante lo decide un rappresentante (permessi.ts, farEntrare).
CREATE TABLE rappresentanti (
  id          TEXT PRIMARY KEY,
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  utente_id   TEXT REFERENCES utenti(id) ON DELETE SET NULL,   -- NULL finché la persona indicata non ha un account
  nome        TEXT NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 120),
  email       TEXT NOT NULL DEFAULT '' CHECK (email = '' OR (email = lower(email) AND email LIKE '%_@_%.__%')),
  -- genitore di un minore; tutore; amministratore di sostegno; '' = indicato prima del 20/12 senza dire quale
  tipo        TEXT NOT NULL CHECK (tipo IN ('genitore', 'tutore', 'amministratore_sostegno', '')),
  -- estremi dell'atto del giudice; per un genitore la dichiarazione di responsabilità genitoriale
  estremi     TEXT NOT NULL CHECK (length(trim(estremi)) BETWEEN 5 AND 500),
  dal         TEXT NOT NULL,
  aggiunto_da TEXT REFERENCES utenti(id) ON DELETE SET NULL,
  tolto       TEXT,
  tolto_da    TEXT REFERENCES utenti(id) ON DELETE SET NULL,
  CHECK (utente_id IS NOT NULL OR email <> ''),                 -- uno che non ha un account si raggiunge per email
  CHECK (tolto_da IS NULL OR tolto IS NOT NULL)
);
CREATE INDEX rappresentanti_persona ON rappresentanti(persona_id) WHERE tolto IS NULL;
CREATE UNIQUE INDEX rappresentanti_un_account ON rappresentanti(persona_id, utente_id) WHERE tolto IS NULL AND utente_id IS NOT NULL;
CREATE UNIQUE INDEX rappresentanti_una_email ON rappresentanti(persona_id, email) WHERE tolto IS NULL AND email <> '';

-- Le schede che già esistono: il rappresentante è chi le ha create dichiarandosi tale, con gli estremi scritti allora.
INSERT INTO rappresentanti (id, persona_id, utente_id, nome, email, tipo, estremi, dal, aggiunto_da)
SELECT 'rap_' || p.id, p.id, k.utente_id, CASE WHEN trim(u.nome) <> '' THEN u.nome ELSE u.email END, '',
       CASE WHEN k.note LIKE 'Genitore di un minore%' THEN 'genitore' ELSE '' END,
       CASE WHEN length(trim(k.note)) >= 5 THEN k.note ELSE 'dichiarato alla creazione della scheda' END,
       k.dato, k.utente_id
FROM persone p
JOIN consensi k ON k.id = p.consenso_id AND k.tipo = 'rappresentanza'
JOIN utenti u ON u.id = k.utente_id
WHERE p.base_giuridica = 'rappresentante_legale';
