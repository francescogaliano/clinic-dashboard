-- 13/12/2026: «A cosa serve questo esame?» al posto della sola lista di diagnosi.
--   scopo           '' = non detto | segue (una diagnosi che c'è già, legata da problemi_eventi)
--                   | nuovo (ha trovato qualcosa: la diagnosi nasce con font_id = questo evento)
--                   | capire (non c'è ancora una diagnosi: resta il motivo) | non_so (domanda per il medico)
--   scopo_motivo    il motivo con le parole del medico o della richiesta (solo per «capire»)
--   scopo_disturbo  il sintomo già scritto per cui si fa (solo per «capire»; stessa persona: lo controlla l'API)
--   risposta        quando un «da capire» ha la sua risposta: trovato | segue | niente ('' = non ancora)
-- Nessun giudizio clinico (regola 5): solo quello che la persona scrive o sceglie.
ALTER TABLE eventi ADD COLUMN scopo_motivo TEXT NOT NULL DEFAULT '' CHECK (length(scopo_motivo) <= 500);
ALTER TABLE eventi ADD COLUMN scopo_disturbo TEXT REFERENCES eventi(id) ON DELETE SET NULL CHECK (scopo_disturbo IS NULL OR scopo_disturbo <> id);
ALTER TABLE eventi ADD COLUMN risposta TEXT NOT NULL DEFAULT '' CHECK (risposta IN ('', 'trovato', 'segue', 'niente'));
-- lo scopo per ultimo: motivo, disturbo e risposta valgono solo per «capire»
ALTER TABLE eventi ADD COLUMN scopo TEXT NOT NULL DEFAULT ''
  CHECK (scopo IN ('', 'segue', 'nuovo', 'capire', 'non_so')
    AND (scopo = 'capire' OR (scopo_motivo = '' AND scopo_disturbo IS NULL AND risposta = '')));

-- come lo dice il referto: certo, o sospetto da confermare ('' = non detto)
ALTER TABLE problemi ADD COLUMN certezza TEXT NOT NULL DEFAULT '' CHECK (certezza IN ('', 'certo', 'da_confermare'));
