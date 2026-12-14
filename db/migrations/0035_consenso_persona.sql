-- Privacy (doc 19, blocco 1): il consenso sui dati sanitari lo dà la persona assistita (o il suo rappresentante legale).
-- Una scheda nuova nasce in «bozza»: solo anagrafica, finché non c'è un consenso con la sua prova.
-- Le schede che esistono già restano attive: l'app chiede di completare il consenso, senza bloccarle.
ALTER TABLE persone ADD COLUMN stato TEXT NOT NULL DEFAULT 'attiva' CHECK (stato IN ('bozza', 'attiva'));

-- La prova di un consenso. La riga non si modifica: la revoca la marca e basta.
ALTER TABLE consensi ADD COLUMN prova TEXT NOT NULL DEFAULT '' CHECK (prova IN ('', 'otp_email', 'firma_grafica', 'modulo_caricato', 'dimostrativo'));
ALTER TABLE consensi ADD COLUMN firmatario TEXT NOT NULL DEFAULT '' CHECK (firmatario IN ('', 'persona', 'rappresentante', 'se_stesso'));
ALTER TABLE consensi ADD COLUMN testo_sha256 TEXT NOT NULL DEFAULT '' CHECK (testo_sha256 = '' OR length(testo_sha256) = 64);
ALTER TABLE consensi ADD COLUMN destinatario_hmac TEXT NOT NULL DEFAULT '';
ALTER TABLE consensi ADD COLUMN allegati TEXT NOT NULL DEFAULT '[]' CHECK (allegati LIKE '[%]');
ALTER TABLE consensi ADD COLUMN autorizzati TEXT NOT NULL DEFAULT '[]' CHECK (autorizzati LIKE '[%]');
ALTER TABLE consensi ADD COLUMN documento_sha256 TEXT NOT NULL DEFAULT '' CHECK (documento_sha256 = '' OR length(documento_sha256) = 64);

-- I codici per il consenso: vanno alla persona assistita, mai al familiare. Del destinatario resta solo l'impronta.
CREATE TABLE consenso_codici (
  id                 TEXT PRIMARY KEY,
  persona_id         TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  richiesto_da       TEXT NOT NULL REFERENCES utenti(id),
  destinatario_hmac  TEXT NOT NULL CHECK (length(destinatario_hmac) >= 32),
  codice_hash        TEXT NOT NULL,
  dati               TEXT NOT NULL DEFAULT '{}' CHECK (dati LIKE '{%}' AND length(dati) <= 4000),
  ip_hash            TEXT NOT NULL DEFAULT '',
  creato             TEXT NOT NULL,
  scade              TEXT NOT NULL,
  tentativi          INTEGER NOT NULL DEFAULT 0 CHECK (tentativi >= 0),
  usato              INTEGER NOT NULL DEFAULT 0 CHECK (usato IN (0, 1))
);
CREATE INDEX consenso_codici_persona ON consenso_codici(persona_id, creato);

-- L'esito dei controlli sui file di prova (tipo, leggibilità, nome e codice fiscale letti nel browser) e le
-- dichiarazioni del familiare («firmato dalla persona», «persona presente»): restano con la prova.
ALTER TABLE consensi ADD COLUMN controlli TEXT NOT NULL DEFAULT '{}' CHECK (controlli LIKE '{%}' AND length(controlli) <= 4000);
