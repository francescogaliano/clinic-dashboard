/* Ogni caso qui sotto e' un errore realmente successo (docs/03-DECISIONI).
   Il database deve rifiutarli tutti. Uso: node scripts/prova-vincoli.mjs */
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON;');
db.exec(readFileSync(new URL('../db/migrations/0001_schema.sql', import.meta.url), 'utf8'));
const T = "'2026-10-15T00:00:00Z'";
db.exec(`INSERT INTO persone(id,nome,creato,modificato) VALUES('p','Prova',${T},${T});
  INSERT INTO aree(persona_id,id,nome) VALUES('p','cardio','Cuore');
  INSERT INTO analiti(id,persona_id,nome,area_id,tipo) VALUES('a1','p','LDL','cardio','numero');
  INSERT INTO eventi(id,persona_id,data,tipo) VALUES('e1','p','2026-09-03','visita');
  INSERT INTO farmaci(id,persona_id,nome) VALUES('f1','p','Crestor');
  INSERT INTO farmaci_fasi(id,farmaco_id,dal) VALUES('fa1','f1','2026-09-03');`);
const casi = [
  ['impegno con data presa E finestra indicativa', "INSERT INTO scadenze(id,persona_id,tit,data,entro) VALUES('s1','p','x','2026-11-01','2026-12-01')"],
  ['due scalini di dose con la stessa data', "INSERT INTO farmaci_fasi(id,farmaco_id,dal) VALUES('fa2','f1','2026-09-03')"],
  ['due parametri con lo stesso nome', "INSERT INTO analiti(id,persona_id,nome,area_id,tipo) VALUES('a2','p','LDL','cardio','numero')"],
  ['misura senza valore ne esito', "INSERT INTO misure(id,persona_id,data,analita_id) VALUES('m1','p','2026-09-03','a1')"],
  ['misura su parametro inesistente', "INSERT INTO misure(id,persona_id,data,analita_id,valore) VALUES('m2','p','2026-09-03','zzz',1)"],
  ['data scritta male', "INSERT INTO eventi(id,persona_id,data,tipo) VALUES('e2','p','3/9/2026','visita')"],
  ['area che non esiste', "INSERT INTO problemi(id,persona_id,nome,area_id) VALUES('pr','p','x','boh')"],
  ['allegato attaccato a due cose insieme', "INSERT INTO scadenze(id,persona_id,tit) VALUES('s2','p','x'); INSERT INTO allegati(id,persona_id,evento_id,scadenza_id) VALUES('al','p','e1','s2')"],
  ['cancellare un parametro che ha misure', "INSERT INTO misure(id,persona_id,data,analita_id,valore) VALUES('m3','p','2026-09-03','a1',112); DELETE FROM analiti WHERE id='a1'"],
  ['tipo di parametro inventato', "INSERT INTO analiti(id,persona_id,nome,area_id,tipo) VALUES('a3','p','X','cardio','numerico')"],
];
let ko = 0;
for (const [nome, q] of casi) {
  db.exec('SAVEPOINT t');
  try { db.exec(q); console.log('  ✗ ACCETTATO:', nome); ko++; }
  catch (e) { console.log('  ✓ rifiutato:', nome, '—', e.message.split('\n')[0]); }
  db.exec('ROLLBACK TO t; RELEASE t');
}
process.exit(ko ? 1 : 0);
