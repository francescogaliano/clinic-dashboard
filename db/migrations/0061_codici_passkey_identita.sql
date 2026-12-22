-- =============================================================================
-- Quadro — codici, passkey, identità della persona, rappresentanti (0061, 22/12/2026)
-- =============================================================================

-- I codici della persona assistita hanno il loro scopo: non si mescolano con le conferme di chi ha un account.
-- (un CHECK non si cambia in SQLite: la tabella si rifà; contiene solo codici che durano minuti)
CREATE TABLE codici_accesso_n (
  id              TEXT PRIMARY KEY,
  email           TEXT NOT NULL,
  codice_hash     TEXT NOT NULL,
  scopo           TEXT NOT NULL DEFAULT 'accesso' CHECK (scopo IN ('accesso', 'conferma', 'assistito')),
  creato          TEXT NOT NULL,
  scade           TEXT NOT NULL,
  tentativi       INTEGER NOT NULL DEFAULT 0 CHECK (tentativi BETWEEN 0 AND 5),
  usato           INTEGER NOT NULL DEFAULT 0 CHECK (usato IN (0, 1)),
  ip_hash         TEXT NOT NULL DEFAULT ''
);
INSERT INTO codici_accesso_n (id, email, codice_hash, scopo, creato, scade, tentativi, usato, ip_hash)
  SELECT id, email, codice_hash, scopo, creato, scade, MIN(tentativi, 5), usato, ip_hash FROM codici_accesso;
DROP TABLE codici_accesso;
ALTER TABLE codici_accesso_n RENAME TO codici_accesso;
CREATE INDEX codici_email ON codici_accesso(email, creato);
CREATE INDEX codici_ip ON codici_accesso(ip_hash, creato);
-- un codice usato non torna mai nuovo, e i tentativi non diminuiscono (regola 4)
CREATE TRIGGER codici_accesso_solo_avanti BEFORE UPDATE ON codici_accesso
  WHEN NEW.usato < OLD.usato OR NEW.tentativi < OLD.tentativi BEGIN SELECT RAISE(ABORT, 'constraint failed: un codice non torna indietro'); END;
CREATE TRIGGER consenso_codici_solo_avanti BEFORE UPDATE ON consenso_codici
  WHEN NEW.usato < OLD.usato OR NEW.tentativi < OLD.tentativi BEGIN SELECT RAISE(ABORT, 'constraint failed: un codice non torna indietro'); END;
CREATE INDEX consenso_codici_destinatario ON consenso_codici(destinatario_hmac, creato);

-- Da quando una passkey vale per confermare le azioni importanti (entrare si può da subito). NULL = mai, finché non è approvata:
-- è il caso di una passkey aggiunta da chi amministra senza avere il pannello aperto. Quelle di oggi valgono già.
ALTER TABLE passkey ADD COLUMN conferma_dal TEXT CHECK (conferma_dal IS NULL OR conferma_dal GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*');
UPDATE passkey SET conferma_dal = creata;

-- L'email di un consenso vale anche per riconoscere la persona (cancellare tutto, «questa scheda è la mia») solo se è la prima
-- verificata per quella scheda, o la stessa: un delegato non può aggiungerne una sua dopo.
ALTER TABLE consensi ADD COLUMN identita INTEGER NOT NULL DEFAULT 0 CHECK (identita IN (0, 1));
UPDATE consensi SET identita = 1 WHERE prova = 'otp_email' AND revocato IS NULL AND destinatario_hmac = (
  SELECT k.destinatario_hmac FROM consensi k WHERE k.persona_id = consensi.persona_id AND k.prova = 'otp_email' ORDER BY k.dato, k.id LIMIT 1);

-- La 0058 ha preso come rappresentante chi aveva raccolto l'ULTIMO consenso, non chi aveva creato la scheda dichiarandosi tale.
-- Si corregge solo dove il creatore è ancora delegato della scheda: così nessuna scheda resta senza chi decide.
CREATE TABLE da_correggere AS
  SELECT r.id AS rap, r.persona_id, k.utente_id AS giusto, k.note, k.dato
  FROM rappresentanti r
  JOIN persone p ON p.id = r.persona_id AND r.id = 'rap_' || p.id AND r.tolto IS NULL
  JOIN consensi k ON k.id = (SELECT x.id FROM consensi x WHERE x.persona_id = p.id AND x.tipo = 'rappresentanza' AND x.prova = '' ORDER BY x.dato, x.id LIMIT 1)
  JOIN membri m ON m.spazio_id = p.spazio_id AND m.utente_id = k.utente_id AND m.ruolo = 'titolare'
  WHERE k.utente_id <> r.utente_id;
UPDATE rappresentanti SET tolto = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id IN (SELECT rap FROM da_correggere);
INSERT INTO rappresentanti (id, persona_id, utente_id, nome, email, tipo, estremi, dal, aggiunto_da)
  SELECT 'rap61_' || d.persona_id, d.persona_id, d.giusto, CASE WHEN trim(u.nome) <> '' THEN u.nome ELSE u.email END, '',
         CASE WHEN d.note LIKE 'Genitore di un minore%' THEN 'genitore' ELSE '' END,
         CASE WHEN length(trim(d.note)) >= 5 THEN d.note ELSE 'dichiarato alla creazione della scheda' END, d.dato, d.giusto
  FROM da_correggere d JOIN utenti u ON u.id = d.giusto
  WHERE NOT EXISTS (SELECT 1 FROM rappresentanti r WHERE r.persona_id = d.persona_id AND r.utente_id = d.giusto AND r.tolto IS NULL);
DROP TABLE da_correggere;
-- chi ha revocato la dichiarazione, o non vede più la scheda, non la rappresenta: solo se ne resta un altro in carica
UPDATE rappresentanti SET tolto = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id = 'rap_' || persona_id AND tolto IS NULL
    AND NOT EXISTS (SELECT 1 FROM persone p JOIN membri m ON m.spazio_id = p.spazio_id AND m.utente_id = rappresentanti.utente_id WHERE p.id = rappresentanti.persona_id)
    AND EXISTS (SELECT 1 FROM rappresentanti r JOIN persone p ON p.id = r.persona_id JOIN membri m ON m.spazio_id = p.spazio_id AND m.utente_id = r.utente_id AND m.ruolo = 'titolare'
      WHERE r.persona_id = rappresentanti.persona_id AND r.id <> rappresentanti.id AND r.tolto IS NULL);

-- «senza dire quale» su chi era minorenne quando è stato indicato: finisce comunque a 18 anni, come per un genitore
UPDATE rappresentanti SET tipo = 'genitore' WHERE tipo = '' AND tolto IS NULL
  AND EXISTS (SELECT 1 FROM persone p WHERE p.id = rappresentanti.persona_id AND p.nato IS NOT NULL AND date(p.nato, '+18 years') > date(rappresentanti.dal));

-- Una sola richiesta aperta per persona e richiedente (0013 lo diceva, ma non lo imponeva).
DELETE FROM richieste_accesso WHERE ignorata IS NULL AND EXISTS (SELECT 1 FROM richieste_accesso x
  WHERE x.persona_id = richieste_accesso.persona_id AND x.utente_id = richieste_accesso.utente_id AND x.ignorata IS NULL AND x.rowid > richieste_accesso.rowid);
CREATE UNIQUE INDEX richieste_accesso_una_aperta ON richieste_accesso(persona_id, utente_id) WHERE ignorata IS NULL;

-- Le copie dei file di una persona eliminata: se il magazzino dei file non risponde, il lavoro programmato riprova finché non sono andate.
CREATE TABLE file_da_togliere (
  persona_id TEXT PRIMARY KEY,
  chiesto    TEXT NOT NULL
);

-- L'impronta del file che l'utente ha visto prima di confermare un ripristino.
ALTER TABLE ripristini ADD COLUMN foto_sha256 TEXT NOT NULL DEFAULT '';
