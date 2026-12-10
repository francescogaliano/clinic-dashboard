-- =============================================================================
-- Quadro — famiglie e gruppi, parentele (migrazione 0014)
-- =============================================================================
-- Uno spazio e' una famiglia o un gruppo: piu' persone seguite, piu' membri.
-- Un utente puo' stare in piu' gruppi (la famiglia d'origine, la propria, un
-- amico) e seguire anche se stesso.

-- Sesso della persona: dal codice fiscale, oppure dalla parentela indicata
-- («mia madre») quando il codice non c'e'. Serve solo a dire «tuo padre» o «tua madre».
ALTER TABLE persone ADD COLUMN sesso TEXT NOT NULL DEFAULT '' CHECK (sesso IN ('', 'M', 'F'));
-- le persone gia' presenti: il giorno di nascita nel codice (posizioni 10-11) e' aumentato
-- di 40 per le donne; la decina puo' essere una lettera per omocodia (Q R S T = 4 5 6 7)
UPDATE persone SET sesso = CASE
  WHEN substr(upper(codice_fiscale), 10, 1) IN ('4','5','6','7','Q','R','S','T') THEN 'F' ELSE 'M' END
WHERE length(codice_fiscale) = 16;

-- Parentela fra un utente e una persona seguita, nei due versi:
--   relazione = chi e' la persona per l'utente (padre)
--   inversa   = chi e' l'utente per la persona (figlia)
-- Una riga per coppia; una parola vuota vuol dire «non indicato».
CREATE TABLE parentele (
  persona_id  TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  utente_id   TEXT NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  relazione   TEXT NOT NULL DEFAULT '' CHECK (relazione IN ('', 'io','padre','madre','figlio','figlia','marito','moglie','compagno','compagna','fratello','sorella','nonno','nonna','nipote','zio','zia','cugino','cugina','suocero','suocera','genero','nuora','cognato','cognata','amico','amica','assistito','assistita','assistente familiare','infermiere','infermiera','medico','medica','tutore','tutrice','altro')),
  inversa     TEXT NOT NULL DEFAULT '' CHECK (inversa IN ('', 'io','padre','madre','figlio','figlia','marito','moglie','compagno','compagna','fratello','sorella','nonno','nonna','nipote','zio','zia','cugino','cugina','suocero','suocera','genero','nuora','cognato','cognata','amico','amica','assistito','assistita','assistente familiare','infermiere','infermiera','medico','medica','tutore','tutrice','altro')),
  PRIMARY KEY (persona_id, utente_id),
  -- «sono io» vale nei due versi o in nessuno
  CHECK ((relazione = 'io') = (inversa = 'io'))
);
CREATE INDEX parentele_utente ON parentele(utente_id);
-- ognuno e' una persona sola, e una persona e' al massimo un utente
CREATE UNIQUE INDEX parentele_io_utente ON parentele(utente_id) WHERE relazione = 'io';
CREATE UNIQUE INDEX parentele_io_persona ON parentele(persona_id) WHERE relazione = 'io';

-- Chi si invita puo' gia' dire chi e' per ciascuna persona del gruppo:
-- JSON {"<persona_id>": "figlia"}; si trasforma in parentele quando accetta.
ALTER TABLE inviti ADD COLUMN parentele TEXT NOT NULL DEFAULT '{}' CHECK (parentele LIKE '{%}');

-- Una richiesta d'aiuto che il responsabile ha deciso di lasciar cadere.
ALTER TABLE richieste_accesso ADD COLUMN ignorata TEXT CHECK (ignorata IS NULL OR ignorata >= creato);

-- Chi aveva aggiunto se stesso: la parentela «io» si ricava dal consenso.
-- Se uno avesse aggiunto se stesso due volte vale la prima (ON CONFLICT: SQLite e Postgres).
INSERT INTO parentele (persona_id, utente_id, relazione, inversa)
SELECT p.id, c.utente_id, 'io', 'io' FROM persone p JOIN consensi c ON c.id = p.consenso_id
WHERE p.base_giuridica = 'se_stesso' ORDER BY p.creato
ON CONFLICT DO NOTHING;
