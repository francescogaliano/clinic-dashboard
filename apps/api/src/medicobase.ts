/*
 * Il medico di base sta in rubrica (0044). Un import dalla vecchia app lo porta ancora come testo nel profilo: gli stessi
 * passi della migrazione, per una persona sola. Se in rubrica c'è già lo stesso nome è lui, se no entra.
 */
export function medicoDiBaseInRubrica(db: D1Database, personaId: string, nuovo: string): D1PreparedStatement[] {
  return [
    db.prepare(`UPDATE medici SET di_base = 1 WHERE id = (SELECT MIN(m.id) FROM medici m JOIN persone p ON p.id = m.persona_id
      WHERE p.id = ? AND trim(p.mdb_nome) <> '' AND lower(trim(m.nome)) = lower(trim(p.mdb_nome)))`).bind(personaId),
    db.prepare(`UPDATE medici SET tel = CASE WHEN medici.tel = '' THEN p.mdb_telefono ELSE medici.tel END, cell = CASE WHEN medici.cell = '' THEN p.mdb_cellulare ELSE medici.cell END,
      indirizzo = CASE WHEN medici.indirizzo = '' THEN p.mdb_indirizzo ELSE medici.indirizzo END FROM persone p WHERE p.id = medici.persona_id AND medici.di_base = 1 AND p.id = ?`).bind(personaId),
    db.prepare(`INSERT INTO medici (id, persona_id, nome, specialita, tel, cell, indirizzo, di_base)
      SELECT ?, p.id, trim(p.mdb_nome), 'Medico di base', p.mdb_telefono, p.mdb_cellulare, p.mdb_indirizzo, 1 FROM persone p
      WHERE p.id = ? AND trim(p.mdb_nome) <> '' AND NOT EXISTS (SELECT 1 FROM medici m WHERE m.persona_id = p.id AND m.di_base = 1)`).bind(nuovo, personaId),
    svuotaTestoBase(db, personaId),
  ];
}
/** Il testo nel profilo lascia il posto al medico della rubrica, se c'è: un posto solo dove scriverlo. */
export const svuotaTestoBase = (db: D1Database, personaId: string) =>
  db.prepare(`UPDATE persone SET mdb_nome = '', mdb_telefono = '', mdb_cellulare = '', mdb_indirizzo = '' WHERE id = ? AND EXISTS (SELECT 1 FROM medici m WHERE m.persona_id = persone.id AND m.di_base = 1)`).bind(personaId);
