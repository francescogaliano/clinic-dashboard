-- 0065 · La demo resta nel browser di chi la guarda (23/12/2026): sul server non esistono più ospiti. Annulla la 0064,
-- che è stata solo su dev e staging per qualche minuto. Le famiglie inventate rimaste si tolgono da sole (prova.ts, 14 giorni).
DROP TRIGGER ospite_solo_prova;
DROP TRIGGER ospite_per_sempre;
DROP TRIGGER ospite_senza_email;
DROP TRIGGER ospite_nasce_senza_email;
DROP TRIGGER ospite_senza_consensi;
DROP TABLE demo_aperte;
DELETE FROM sessioni WHERE utente_id IN (SELECT id FROM utenti WHERE ospite = 1);
UPDATE utenti SET stato = 'cancellato', nome = '' WHERE ospite = 1;
DROP INDEX utenti_ospiti;
ALTER TABLE utenti DROP COLUMN ospite;
