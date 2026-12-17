-- Permessi per scheda (17/12/2026, doc 31). Uno «spazio» è la lista di chi vede UNA scheda; la famiglia è un'etichetta che non dà
-- nessun potere. Chi vede oggi una scheda continua a vederla: si copiano gli accessi, non se ne aggiungono.

CREATE TABLE famiglie (
  id        TEXT PRIMARY KEY,
  nome      TEXT NOT NULL CHECK (trim(nome) <> ''),
  creato    TEXT NOT NULL,
  creato_da TEXT NOT NULL REFERENCES utenti(id)
);
CREATE TABLE famiglie_membri (
  famiglia_id TEXT NOT NULL REFERENCES famiglie(id) ON DELETE CASCADE,
  utente_id   TEXT NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  aggiunto    TEXT NOT NULL,
  PRIMARY KEY (famiglia_id, utente_id)
);
CREATE INDEX famiglie_membri_utente ON famiglie_membri(utente_id);
ALTER TABLE spazi ADD COLUMN famiglia_id TEXT REFERENCES famiglie(id) ON DELETE SET NULL;

-- ogni gruppo di adesso diventa una famiglia, con le stesse persone
INSERT INTO famiglie (id, nome, creato, creato_da)
  SELECT 'fam_' || id, CASE WHEN trim(nome) = '' THEN 'Famiglia' ELSE nome END, creato, creato_da FROM spazi;
INSERT INTO famiglie_membri (famiglia_id, utente_id, aggiunto) SELECT 'fam_' || spazio_id, utente_id, aggiunto FROM membri;
UPDATE spazi SET famiglia_id = 'fam_' || id;

-- solo le emergenze: allergie, medicine di adesso, chi chiamare. Il resto della scheda non c'è.
ALTER TABLE membri ADD COLUMN solo_emergenze INTEGER NOT NULL DEFAULT 0 CHECK (solo_emergenze IN (0, 1) AND (solo_emergenze = 0 OR ruolo = 'lettore'));

-- di chi è la scheda, se ha un account: decide su tutti, delegati compresi. Non si ricava dalla parentela «sono io», che ognuno scrive da sé:
-- solo chi ha creato la propria scheda dichiarando «se stesso».
ALTER TABLE persone ADD COLUMN di_utente TEXT REFERENCES utenti(id) ON DELETE SET NULL;
-- l'email a cui avvisare la persona quando entra qualcuno: solo se l'ha voluta lasciare lei (è quella del suo codice), mai d'ufficio
ALTER TABLE persone ADD COLUMN email_avvisi TEXT NOT NULL DEFAULT '' CHECK (email_avvisi = lower(email_avvisi));
ALTER TABLE persone ADD COLUMN delega_libera INTEGER NOT NULL DEFAULT 1 CHECK (delega_libera IN (0, 1));
CREATE UNIQUE INDEX persone_di_utente ON persone(di_utente) WHERE di_utente IS NOT NULL;
UPDATE persone SET di_utente = (
    SELECT pa.utente_id FROM parentele pa
    JOIN consensi k ON k.persona_id = pa.persona_id AND k.utente_id = pa.utente_id AND k.revocato IS NULL
    JOIN membri m ON m.spazio_id = persone.spazio_id AND m.utente_id = pa.utente_id AND m.ruolo = 'titolare'
    WHERE pa.persona_id = persone.id AND pa.relazione = 'io' LIMIT 1)
  WHERE base_giuridica = 'se_stesso'
    AND 1 = (SELECT COUNT(DISTINCT pa.utente_id) FROM parentele pa WHERE pa.persona_id = persone.id AND pa.relazione = 'io');

-- un gruppo con più persone si divide: la prima resta dov'è, le altre prendono uno spazio loro con gli stessi accessi.
-- La famiglia inventata resta intera (è una sola, di una persona sola, e si toglie tutta insieme).
CREATE TABLE da_dividere AS
  SELECT p.id AS persona_id, p.spazio_id AS vecchio, 'sp_' || p.id AS nuovo
  FROM persone p JOIN spazi s ON s.id = p.spazio_id AND s.prova = 0
  WHERE EXISTS (SELECT 1 FROM persone q WHERE q.spazio_id = p.spazio_id AND (q.creato < p.creato OR (q.creato = p.creato AND q.id < p.id)));
INSERT INTO spazi (id, nome, creato, creato_da, prova, famiglia_id)
  SELECT d.nuovo, 'Scheda', s.creato, s.creato_da, 0, s.famiglia_id FROM da_dividere d JOIN spazi s ON s.id = d.vecchio;
INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto, aggiunto_da, titolare_dal)
  SELECT d.nuovo, m.utente_id, m.ruolo, m.aggiunto, m.aggiunto_da, m.titolare_dal FROM da_dividere d JOIN membri m ON m.spazio_id = d.vecchio;
UPDATE persone SET spazio_id = (SELECT nuovo FROM da_dividere d WHERE d.persona_id = persone.id) WHERE id IN (SELECT persona_id FROM da_dividere);
UPDATE consensi SET spazio_id = (SELECT nuovo FROM da_dividere d WHERE d.persona_id = consensi.persona_id) WHERE persona_id IN (SELECT persona_id FROM da_dividere);
UPDATE richieste_gestione SET spazio_id = (SELECT nuovo FROM da_dividere d WHERE d.persona_id = richieste_gestione.persona_id)
  WHERE persona_id IN (SELECT persona_id FROM da_dividere);
-- una richiesta aperta su un membro (declassarlo, toglierlo) valeva per tutte le persone del gruppo: una per scheda
INSERT INTO richieste_gestione (id, tipo, spazio_id, persona_id, bersaglio_id, dati, richiesto_da, creato, serve_conferma, confermato_da, confermato, esegui_dopo, scade, stato)
  SELECT r.id || '_' || d.persona_id, r.tipo, d.nuovo, NULL, r.bersaglio_id, r.dati, r.richiesto_da, r.creato, r.serve_conferma, r.confermato_da, r.confermato, r.esegui_dopo, r.scade, r.stato
  FROM richieste_gestione r JOIN da_dividere d ON d.vecchio = r.spazio_id WHERE r.tipo = 'ruolo' AND r.stato IN ('attesa_conferma', 'in_attesa');

-- chi chiede di entrare: «è la mia scheda» (e_lei), oppure la propone un delegato quando decide solo la persona (proposta_da)
ALTER TABLE richieste_accesso ADD COLUMN e_lei INTEGER NOT NULL DEFAULT 0 CHECK (e_lei IN (0, 1));
ALTER TABLE richieste_accesso ADD COLUMN proposta_da TEXT REFERENCES utenti(id) ON DELETE SET NULL;

-- un invito può aprire più schede, o nessuna (si entra solo in famiglia): le schede stanno in una tabella loro
CREATE TABLE inviti_nuovi (
  id          TEXT PRIMARY KEY,
  spazio_id   TEXT REFERENCES spazi(id) ON DELETE CASCADE,
  famiglia_id TEXT REFERENCES famiglie(id) ON DELETE CASCADE,
  email       TEXT NOT NULL CHECK (email = lower(email)),
  ruolo       TEXT NOT NULL CHECK (ruolo IN ('caregiver','lettore')),
  token_hash  TEXT NOT NULL UNIQUE,
  creato      TEXT NOT NULL,
  creato_da   TEXT NOT NULL REFERENCES utenti(id),
  scade       TEXT NOT NULL,
  accettato   TEXT,
  revocato    TEXT,
  parentele   TEXT NOT NULL DEFAULT '{}' CHECK (parentele LIKE '{%}'),
  CHECK (accettato IS NULL OR revocato IS NULL),
  CHECK (spazio_id IS NOT NULL OR famiglia_id IS NOT NULL)
);
INSERT INTO inviti_nuovi (id, spazio_id, famiglia_id, email, ruolo, token_hash, creato, creato_da, scade, accettato, revocato, parentele)
  SELECT id, spazio_id, 'fam_' || spazio_id, email, ruolo, token_hash, creato, creato_da, scade, accettato, revocato, parentele FROM inviti;
DROP TABLE inviti;
ALTER TABLE inviti_nuovi RENAME TO inviti;
CREATE INDEX inviti_email ON inviti(email);
CREATE TABLE inviti_schede (
  invito_id      TEXT NOT NULL REFERENCES inviti(id) ON DELETE CASCADE,
  spazio_id      TEXT NOT NULL REFERENCES spazi(id) ON DELETE CASCADE,
  ruolo          TEXT NOT NULL CHECK (ruolo IN ('titolare','caregiver','lettore')),
  solo_emergenze INTEGER NOT NULL DEFAULT 0 CHECK (solo_emergenze IN (0, 1) AND (solo_emergenze = 0 OR ruolo = 'lettore')),
  -- l'invitato È la persona della scheda: entrando ne diventa titolare. Un delegato non si invita: si nomina quando è già in famiglia.
  e_lei          INTEGER NOT NULL DEFAULT 0 CHECK (e_lei IN (0, 1) AND (e_lei = 1) = (ruolo = 'titolare')),
  PRIMARY KEY (invito_id, spazio_id)
);
INSERT INTO inviti_schede (invito_id, spazio_id, ruolo) SELECT id, spazio_id, ruolo FROM inviti;
INSERT INTO inviti_schede (invito_id, spazio_id, ruolo) SELECT i.id, d.nuovo, i.ruolo FROM inviti i JOIN da_dividere d ON d.vecchio = i.spazio_id;
DROP TABLE da_dividere;
