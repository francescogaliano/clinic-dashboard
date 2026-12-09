-- =============================================================================
-- Quadro — aree di partenza (migrazione 0004)
-- =============================================================================
-- Ogni evento, condizione e parametro appartiene ad aree della persona seguita.
-- Le persone create prima di questa migrazione non ne avevano: qui ricevono le
-- 14 aree di partenza. Le nuove persone le ricevono dall'API alla creazione
-- (AREE_BASE in packages/shared: le due liste devono restare uguali).
-- WHERE true serve a SQLite per leggere ON CONFLICT dopo una SELECT.
WITH base(id, nome, colore, gruppo, ordine) AS (VALUES
    ('mente', 'Mente, Memoria e Comportamento', '#8b5cf6', 'corpo', 0),
    ('cardio', 'Cuore, Vasi e Circolazione', '#ef4444', 'corpo', 1),
    ('polmoni', 'Apparato Respiratorio', '#60a5fa', 'corpo', 2),
    ('gastro', 'Stomaco, Intestino e Fegato', '#84cc16', 'corpo', 3),
    ('ureno', 'Reni, Vie Urinarie e Prostata', '#f59e0b', 'corpo', 4),
    ('metab', 'Metabolismo, Endocrinologia e Nutrizione', '#f97316', 'corpo', 5),
    ('sangue', 'Sangue, Immunità e Infezioni', '#e11d48', 'corpo', 6),
    ('udito', 'Udito ed Equilibrio', '#06b6d4', 'corpo', 7),
    ('vista', 'Vista e Occhi', '#10b981', 'corpo', 8),
    ('ossa', 'Apparato Motorio, Ossa e Autonomia', '#d97706', 'corpo', 9),
    ('cute', 'Pelle, Annessi e Oncologia', '#ec4899', 'corpo', 10),
    ('certif', 'Idoneità e Certificazioni', '#0ea5e9', 'trasversale', 11),
    ('neuro', 'Sistema Nervoso e Neurologia', '#7c3aed', 'corpo', 12),
    ('generale', 'Salute Generale e Prevenzione', '#14b8a6', 'trasversale', 13)
)
INSERT INTO aree (persona_id, id, nome, colore, gruppo, ordine)
SELECT p.id, b.id, b.nome, b.colore, b.gruppo, b.ordine FROM persone p CROSS JOIN base b WHERE true
ON CONFLICT (persona_id, id) DO NOTHING;
