-- =============================================================================
-- Quadro — «non si farà più» (0026)
-- =============================================================================
-- Prova con due caregiver (13/12/2026): un referto perso, un esame che il medico ha tolto, una
-- visita a cui si rinuncia. Prima c'erano solo «fatto» (falso) o «elimina» (si perde la traccia).
-- Ora l'impegno resta, chiuso come «non si farà», con il motivo e il giorno in cui lo si è segnato.
--   non_si_fa_motivo  referto_perso | non_serve | deciso | altro ('' finché è aperto)
--   non_si_fa_nota    con parole proprie, se si vuole
--   non_si_fa         il giorno in cui è stato segnato; NULL = non chiuso così.
-- Regole nel database (regola 4): mai «fatto» e «non si farà» insieme; il giorno vuole un motivo;
-- un motivo senza il giorno no.
ALTER TABLE scadenze ADD COLUMN non_si_fa_motivo TEXT NOT NULL DEFAULT ''
  CHECK (non_si_fa_motivo IN ('', 'referto_perso', 'non_serve', 'deciso', 'altro'));
ALTER TABLE scadenze ADD COLUMN non_si_fa_nota TEXT NOT NULL DEFAULT '' CHECK (length(non_si_fa_nota) <= 2000);
ALTER TABLE scadenze ADD COLUMN non_si_fa TEXT
  CHECK ((non_si_fa IS NULL AND non_si_fa_motivo = '')
      OR (non_si_fa IS NOT NULL AND non_si_fa GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND non_si_fa_motivo <> '' AND fatto = 0));
