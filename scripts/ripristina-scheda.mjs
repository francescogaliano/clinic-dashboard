#!/usr/bin/env node
/*
 * Ripristino di una sola scheda (0057, mockup AS5): prepara la «foto» di UNA scheda da una copia del database.
 * Si lancia sul computer di Francesco, con il comando che il pannello mostra accanto alla richiesta:
 *
 *   node scripts/ripristina-scheda.mjs --chiave chiave-privata.pem --richiesta rp_… --persona p_… --giorno AAAA-MM-GG [--copia file.qcb]
 *
 * 1. Scarica la copia del giorno da R2 (`quadro-backup-prod`, giurisdizione UE) con wrangler, se non le si dà --copia.
 * 2. La decifra in memoria con la chiave privata: nessun file in chiaro sul disco, niente si stampa del contenuto.
 * 3. Tiene solo le righe di quella scheda (le stesse tabelle che il server accetta: TABELLE_FOTO in apps/api/src/ripristini.ts)
 *    e scrive `ripristino-<richiesta>.json`, da caricare nel pannello › Service desk › Ripristini. Poi il file si cancella.
 * Stampa solo quante righe ha preso, per tabella. Il ripristino va annotato in docs/ACCESSI-AMMINISTRATIVI.md.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { decifra } from './leggi-copia.mjs';

/* uguali a TABELLE_FOTO e FIGLIE_FOTO di apps/api/src/ripristini.ts (una prova controlla che coincidano) */
export const TABELLE_FOTO = ['aree', 'eventi', 'eventi_aree', 'eventi_medici', 'misure', 'scadenze', 'scadenze_aree', 'farmaci', 'farmaci_aree', 'problemi',
  'problemi_eventi', 'problemi_scartati', 'problemi_volte', 'allegati', 'passaggi', 'provenienze', 'collegamenti', 'cartellina', 'preparativi', 'domande',
  'esiti_evento', 'nomi_percorso', 'percorsi_conclusi', 'percorsi_continui', 'percorsi_riaperti', 'unioni_percorso', 'monitoraggi', 'analiti', 'analiti_aree',
  'alias_analiti', 'fusioni', 'richieste_valori', 'sintomo_medicine', 'decorso', 'medici', 'presidi', 'pannelli', 'contatti_emergenza', 'segue', 'segue_proposte',
  'terapie', 'terapia_sedute', 'terapia_prima', 'terapia_medicine', 'terapia_scelte'];
export const FIGLIE_FOTO = [['farmaci_fasi', 'farmaco_id', 'farmaci'], ['dosi_prese', 'farmaco_id', 'farmaci'], ['decorso_prese', 'decorso_id', 'decorso'], ['pannelli_righe', 'pannello_id', 'pannelli']];

/** Dal database intero della copia, le sole righe di una scheda. */
export function fotoDaCopia(dump, { richiesta, persona, giorno }) {
  if (dump.formato !== 'quadro-db-1') throw new Error('formato della copia sconosciuto: ' + dump.formato);
  if (!(dump.tabelle.persone ?? []).some((p) => p.id === persona)) throw new Error('nella copia di quel giorno questa scheda non c’è');
  const tabelle = {};
  for (const t of TABELLE_FOTO) tabelle[t] = (dump.tabelle[t] ?? []).filter((r) => r.persona_id === persona);
  for (const [t, col, madre] of FIGLIE_FOTO) { const ids = new Set(tabelle[madre].map((r) => r.id)); tabelle[t] = (dump.tabelle[t] ?? []).filter((r) => ids.has(r[col])); }
  return { formato: 'QRS1', ripristino: richiesta, persona_id: persona, giorno, tabelle };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), arg = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  const chiave = arg('--chiave'), richiesta = arg('--richiesta'), persona = arg('--persona'), giorno = arg('--giorno');
  if (!chiave || !richiesta || !persona || !/^\d{4}-\d{2}-\d{2}$/.test(giorno ?? '')) {
    console.log('uso: node scripts/ripristina-scheda.mjs --chiave chiave-privata.pem --richiesta rp_… --persona p_… --giorno AAAA-MM-GG [--copia file.qcb] [--bucket quadro-backup-prod]');
    process.exit(1);
  }
  const tmp = mkdtempSync(join(tmpdir(), 'quadro-'));
  try {
    let copia = arg('--copia');
    if (!copia) {
      copia = join(tmp, 'copia.qcb');
      execFileSync('npx', ['wrangler', 'r2', 'object', 'get', `${arg('--bucket') ?? 'quadro-backup-prod'}/db/${giorno}.qcb`, '--jurisdiction', 'eu', '--remote', '--file', copia], { stdio: ['ignore', 'ignore', 'inherit'] });
    }
    let chiaro = await decifra(readFileSync(chiave, 'utf8'), new Uint8Array(readFileSync(copia)));
    if (chiaro[0] === 0x1f && chiaro[1] === 0x8b) chiaro = gunzipSync(chiaro);
    const foto = fotoDaCopia(JSON.parse(new TextDecoder().decode(chiaro)), { richiesta, persona, giorno });
    const out = `ripristino-${richiesta}.json`;
    writeFileSync(out, JSON.stringify(foto));
    const n = Object.entries(foto.tabelle).filter(([, r]) => r.length).map(([t, r]) => `${t} ${r.length}`).join(', ');
    console.log(`scritto ${out}: ${n || 'nessuna riga'}\nCaricalo nel pannello › Service desk › Ripristini, poi cancellalo. Annota il ripristino in docs/ACCESSI-AMMINISTRATIVI.md.`);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
