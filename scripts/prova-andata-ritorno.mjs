/* Prova che il passaggio DB-app -> tabelle -> DB-app non perda niente.
   Uso: node scripts/prova-andata-ritorno.mjs <export.json>
   Carica le righe in un SQLite vero con i vincoli dello schema attivi, le
   rilegge e confronta ogni campo con l'originale. Esce con errore se trova
   differenze non previste. */
import { readFileSync } from 'node:fs';
import { inRighe, daRighe } from '../packages/import-legacy/mappa.js';
import { databaseVuoto, conSpazio } from './schema.mjs';

const orig = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const db = databaseVuoto();
const { spazio } = conSpazio(db);

const PID = 'p_prova';
const R = inRighe(orig, PID, { ora: '2026-10-15T00:00:00.000Z', spazioId: spazio });
/* ordine di inserimento che rispetta le chiavi esterne */
const ORDINE = ['persone','contatti_emergenza','aree','discipline_extra','medici','analiti','analiti_aree','alias_analiti','pannelli','pannelli_righe',
  'eventi','eventi_aree','eventi_collegati','misure','scadenze','scadenze_aree','allegati','farmaci','farmaci_aree','farmaci_fasi',
  'dosi_prese','problemi','presidi','monitoraggi'];
/* gli eventi possono puntare ad altri eventi (origine_id) e le scadenze ad altre
   scadenze (per_id): si inseriscono senza il puntamento e lo si mette dopo */
const dopo = [];
db.exec('BEGIN');
for (const t of ORDINE) for (const r0 of R[t]) {
  const r = { ...r0 };
  if (t === 'eventi' && r.origine_id) { dopo.push(['eventi','origine_id',r.origine_id,r.id]); r.origine_id = null; }
  if (t === 'scadenze' && r.per_id) { dopo.push(['scadenze','per_id',r.per_id,r.id]); r.per_id = null; }
  const k = Object.keys(r);
  db.prepare(`INSERT INTO ${t} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...k.map((x) => r[x]));
}
for (const [t,c,v,id] of dopo) db.prepare(`UPDATE ${t} SET ${c}=? WHERE id=?`).run(v,id);
db.exec('COMMIT');

const letto = {};
for (const t of ORDINE) letto[t] = db.prepare(`SELECT * FROM ${t}`).all().map((r) => ({ ...r }));
const conteggi = Object.fromEntries(ORDINE.map((t) => [t, letto[t].length]));
const ritorno = daRighe(letto);

/* confronto: '' / null / undefined / [] equivalgono a «vuoto» come per l'app */
const vuoto = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)
  || (typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(vuoto));
const diff = [];
function cmp(a, b, path) {
  if (vuoto(a) && vuoto(b)) return;
  if (typeof a === 'number' && typeof b === 'number') { if (a !== b) diff.push(path + ': ' + a + ' -> ' + b); return; }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    if (Array.isArray(a) !== Array.isArray(b)) { diff.push(path + ': tipo diverso'); return; }
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) cmp(a[k], b[k], path + (Array.isArray(a) ? '[' + k + ']' : '.' + k));
    return;
  }
  if (a !== b) diff.push(path + ': ' + JSON.stringify(a)?.slice(0,60) + ' -> ' + JSON.stringify(b)?.slice(0,60));
}
/* aggiunte previste dal nuovo modello, che l'app ignora */
const atteso = (d) => /^\._demo: true/.test(d) || /^\.lastModified: undefined/.test(d)
  || /^\.eventi\[\d+\]\.allegati: undefined -> \[\{"id":"[^"]+_a0"/.test(d) || /^\.analiti\[\d+\]\.id: undefined/.test(d)
  || /^\.(eventi|problemi)\[\d+\]\.sottocategoria: undefined/.test(d)
  || /^\.(problemi)\[\d+\]\.disciplina: undefined/.test(d);
const ordina = (x) => { const c = structuredClone(x); return c; };
cmp(ordina(orig), ritorno, '');
const veri = diff.filter((d) => !atteso(d));
console.log('righe per tabella:', JSON.stringify(conteggi));
console.log('differenze previste (campi aggiunti):', diff.length - veri.length);
console.log('differenze NON previste:', veri.length); veri.slice(0, 30).forEach((d) => console.log('  ', d));
process.exit(veri.length ? 1 : 0);
