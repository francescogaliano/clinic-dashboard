#!/usr/bin/env node
/*
 * Leggere una copia di sicurezza di Quadro (doc 19, blocco 6). Si usa solo per un ripristino: vedi docs/RIPRISTINO.md.
 *
 *   node scripts/leggi-copia.mjs <chiave-privata.pem> <file.qcb> [uscita]
 *       decifra un file di copia (un documento, o il database del giorno) e lo scrive in chiaro.
 *   node scripts/leggi-copia.mjs --sql <database.json> <uscita.sql> [--senza <id_persona>,<id_persona>]
 *       dal database in chiaro fa le istruzioni SQL per un D1 vuoto con le migrazioni già applicate,
 *       togliendo le persone eliminate DOPO la data della copia (lo dice il registro: chi è stato eliminato si rielimina).
 *
 * La chiave privata non va mai nel repository, né in Cloudflare, né in GitHub: la tiene Francesco.
 * Formato QCB1: "QCB1" | 2 byte lunghezza chiave cifrata | chiave AES-256 cifrata RSA-OAEP-SHA256 | 12 byte IV | AES-GCM.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { webcrypto as wc } from 'node:crypto';

const daPem = (t) => Uint8Array.from(Buffer.from(t.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''), 'base64'));

export async function decifra(pemPrivata, b) {
  if (new TextDecoder().decode(b.slice(0, 4)) !== 'QCB1') throw new Error('non è un file di copia di Quadro (QCB1)');
  const chiave = await wc.subtle.importKey('pkcs8', daPem(pemPrivata), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['decrypt']);
  const n = (b[4] << 8) | b[5];
  const aes = await wc.subtle.decrypt({ name: 'RSA-OAEP' }, chiave, b.slice(6, 6 + n));
  const k = await wc.subtle.importKey('raw', aes, 'AES-GCM', false, ['decrypt']);
  return new Uint8Array(await wc.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(6 + n, 18 + n) }, k, b.slice(18 + n)));
}

const val = (v) => v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`;

/** Le righe come INSERT, con i vincoli rinviati (l’ordine delle tabelle non conta). OR IGNORE: le righe che le migrazioni già mettono (cataloghi) restano quelle. */
export function sqlDaCopia(dump, { senza = [] } = {}) {
  if (dump.formato !== 'quadro-db-1') throw new Error('formato della copia sconosciuto: ' + dump.formato);
  const via = new Set(senza);
  const righe = ['PRAGMA defer_foreign_keys = on;'];
  for (const [t, rs] of Object.entries(dump.tabelle)) {
    for (const r of rs) {
      if (via.size && ((t === 'persone' && via.has(r.id)) || via.has(r.persona_id))) continue;
      const col = Object.keys(r);
      righe.push(`INSERT OR IGNORE INTO "${t}" (${col.map((c) => `"${c}"`).join(', ')}) VALUES (${col.map((c) => val(r[c])).join(', ')});`);
    }
  }
  return righe.join('\n') + '\n';
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2);
  if (a[0] === '--sql') {
    const i = a.indexOf('--senza');
    const senza = i >= 0 ? a[i + 1].split(',').filter(Boolean) : [];
    writeFileSync(a[2], sqlDaCopia(JSON.parse(readFileSync(a[1], 'utf8')), { senza }));
    console.log(`scritto ${a[2]}${senza.length ? ` (senza ${senza.length} persone eliminate dopo la copia)` : ''}`);
  } else if (a.length >= 2) {
    const out = a[2] ?? a[1].replace(/\.qcb$/, '');
    writeFileSync(out, await decifra(readFileSync(a[0], 'utf8'), new Uint8Array(readFileSync(a[1]))));
    console.log('scritto ' + out);
  } else {
    console.log('uso: node scripts/leggi-copia.mjs <chiave-privata.pem> <file.qcb> [uscita]\n     node scripts/leggi-copia.mjs --sql <database.json> <uscita.sql> [--senza id,id]');
  }
}
