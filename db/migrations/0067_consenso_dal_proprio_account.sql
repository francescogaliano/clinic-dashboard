-- 0067 · Chi segue sé stesso dà il consenso dal suo account, con una spunta (26/12/2026). Prima gli arrivava un secondo codice alla
-- stessa email con cui era appena entrato: non provava niente di nuovo. Un vincolo di colonna non si cambia: colonna nuova, copia, nome di prima.
ALTER TABLE consensi ADD COLUMN prova_nuova TEXT NOT NULL DEFAULT '' CHECK (prova_nuova IN ('', 'otp_email', 'firma_grafica', 'modulo_caricato', 'dimostrativo', 'account'));
UPDATE consensi SET prova_nuova = prova WHERE prova <> '';
ALTER TABLE consensi DROP COLUMN prova;
ALTER TABLE consensi RENAME COLUMN prova_nuova TO prova;

-- Dal proprio account si dà il consenso solo per sé, e solo sulla propria scheda.
CREATE TRIGGER consenso_account_solo_mio BEFORE INSERT ON consensi
WHEN NEW.prova = 'account' AND (NEW.firmatario <> 'se_stesso' OR NOT EXISTS (SELECT 1 FROM persone WHERE id = NEW.persona_id AND di_utente = NEW.utente_id))
BEGIN SELECT RAISE(ABORT, 'constraint failed: dal proprio account il consenso vale solo per la propria scheda'); END;
