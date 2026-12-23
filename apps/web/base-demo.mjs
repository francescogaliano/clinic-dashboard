/*
 * Il database vuoto della demo (23/12/2026): tutte le migrazioni vere, applicate qui e salvate in un file solo, che il browser
 * scarica quando si apre la demo. Nessun dato: solo la struttura. Si rifà a ogni build, così non può restare indietro.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const via = (p) => fileURLToPath(new URL(p, import.meta.url));
const dir = via('../../db/migrations/'), file = via('./public/demo-base/base.db');
mkdirSync(via('./public/demo-base'), { recursive: true });
rmSync(file, { force: true });
const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON;');
for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) db.exec(readFileSync(dir + f, 'utf8'));
db.prepare('VACUUM INTO ?').run(file);
