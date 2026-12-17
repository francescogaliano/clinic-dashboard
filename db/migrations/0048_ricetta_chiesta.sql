-- La ricetta chiesta e non ancora arrivata (17/12/2026): il giorno della richiesta. Quando arriva, il passo è «fatto» con il suo
-- giorno (fatto_il) e quello della richiesta resta. Solo per l'impegnativa.
ALTER TABLE passaggi ADD COLUMN chiesto_il TEXT CHECK (chiesto_il IS NULL OR (chiave = 'impegnativa' AND chiesto_il GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'));
