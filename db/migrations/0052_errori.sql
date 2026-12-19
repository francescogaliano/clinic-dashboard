-- Errori tecnici (19/12/2026, QD-T02 lacuna S4): cosa si è rotto e dove, contato per giorno, per accorgersene prima che
-- ce lo dica qualcuno. Nessun utente, nessuna persona, nessun dato: i messaggi arrivano ripuliti (ripulisciErrore) e
-- qui c'è solo il tipo, il messaggio senza virgolette né numeri, il percorso senza identificativi. Si tiene 30 giorni.
CREATE TABLE errori (
  giorno    TEXT NOT NULL CHECK (length(giorno) = 10),
  origine   TEXT NOT NULL CHECK (origine IN ('app', 'server')),
  tipo      TEXT NOT NULL CHECK (length(tipo) BETWEEN 1 AND 40),
  messaggio TEXT NOT NULL CHECK (length(messaggio) <= 200),
  dove      TEXT NOT NULL CHECK (length(dove) <= 80),
  versione  TEXT NOT NULL DEFAULT '' CHECK (length(versione) <= 40),
  volte     INTEGER NOT NULL DEFAULT 1 CHECK (volte >= 1),
  ultima    TEXT NOT NULL,
  PRIMARY KEY (giorno, origine, tipo, messaggio, dove)
);
