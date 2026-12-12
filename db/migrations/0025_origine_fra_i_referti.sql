-- =============================================================================
-- Quadro — la visita d'origine e' fra i referti della sua diagnosi (0025)
-- =============================================================================
-- Da 0024 una diagnosi nuova mette subito la visita in cui e' nata fra i suoi
-- referti. Quelle registrate prima no, e l'app chiedeva «e' suo?» per una cosa
-- gia' detta dall'utente scegliendo «emersa in». Qui si completa: solo se la
-- visita e' della stessa persona, non e' gia' collegata e non e' stata scartata.
INSERT INTO problemi_eventi (persona_id, problema_id, evento_id)
SELECT p.persona_id, p.id, p.font_id
FROM problemi p
JOIN eventi e ON e.id = p.font_id AND e.persona_id = p.persona_id
WHERE p.font_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM problemi_eventi x WHERE x.problema_id = p.id AND x.evento_id = p.font_id)
  AND NOT EXISTS (SELECT 1 FROM problemi_scartati s WHERE s.problema_id = p.id AND s.evento_id = p.font_id);
