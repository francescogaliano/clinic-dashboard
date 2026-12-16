-- 0043 · La cartellina di un impegno (16/12/2026): cosa portare a una visita o a un esame, preso dall'archivio.
-- Prima «da portare» era solo testo (scadenze.porta): «Esami precedenti» non diceva quali, e il giorno della visita non si apriva niente.
-- Qui ogni riga rimanda alla cosa vera; scadenze.porta resta per gli oggetti (tessera, occhiali, CD) e per ciò che si scrive a mano.
--   passo       un passo già fatto (esame, visita di un altro medico): il suo referto, i suoi valori, ciò che è stato scritto
--   documento   un documento che non sta sotto un passo (esenzione, piano terapeutico, impegnativa)
--   parametro   l'andamento di un valore (la pressione misurata a casa)
--   medicine    l'elenco delle medicine com'è quel giorno        riepilogo   il riepilogo per il medico
CREATE TABLE cartellina (
  id           TEXT PRIMARY KEY,
  persona_id   TEXT NOT NULL REFERENCES persone(id) ON DELETE CASCADE,
  scadenza_id  TEXT NOT NULL REFERENCES scadenze(id) ON DELETE CASCADE,
  genere       TEXT NOT NULL CHECK (genere IN ('passo', 'documento', 'parametro', 'medicine', 'riepilogo')),
  evento_id    TEXT REFERENCES eventi(id) ON DELETE CASCADE,
  allegato_id  TEXT REFERENCES allegati(id) ON DELETE CASCADE,
  analita_id   TEXT REFERENCES analiti(id) ON DELETE CASCADE,
  preso        INTEGER NOT NULL DEFAULT 0 CHECK (preso IN (0, 1)),   -- già messo nella borsa, o pronto sul telefono
  ordine       INTEGER NOT NULL DEFAULT 0,
  -- ogni genere rimanda alla sua cosa, e solo a quella
  CHECK ((genere = 'passo') = (evento_id IS NOT NULL) AND (genere = 'documento') = (allegato_id IS NOT NULL) AND (genere = 'parametro') = (analita_id IS NOT NULL))
);
-- la stessa cosa una volta sola per impegno
CREATE UNIQUE INDEX cartellina_unica ON cartellina(scadenza_id, genere, COALESCE(evento_id, allegato_id, analita_id, ''));
CREATE INDEX cartellina_persona ON cartellina(persona_id);
CREATE INDEX cartellina_evento ON cartellina(evento_id);
CREATE INDEX cartellina_allegato ON cartellina(allegato_id);
CREATE INDEX cartellina_analita ON cartellina(analita_id);
