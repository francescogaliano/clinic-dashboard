/*
 * Prova della pagina «Prova lettura» nell'app vera in locale (profilo inventato).
 * Controlla: nessuna richiesta fuori da localhost, nessuna scrittura (POST/PUT/PATCH/DELETE)
 * mentre si usa la pagina, risultati per un PDF e per una scansione.
 *   API: apps/api `HOST_PUBBLICO=localhost:5173 npx tsx test/server-e2e.ts` · web: apps/web `npx vite`
 *   node bench-lettura/prova-pagina.mjs
 */
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';
const BASE = 'http://localhost:5173';
const corpus = (p) => fileURLToPath(new URL(`./corpus/${p}`, import.meta.url));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'dark', extraHTTPHeaders: { Origin: BASE } });
const page = await ctx.newPage();
const r = page.request;
const email = `prova-${Date.now()}@esempio.it`;
await r.post(`${BASE}/api/auth/codice`, { data: { email } });
const posta = await (await r.get('http://localhost:8787/__posta')).json();
const codice = /\b(\d{6})\b/.exec(posta.filter((m) => m.a === email).pop().testo)[1];
await r.post(`${BASE}/api/auth/verifica`, { data: { email, codice } });
await r.patch(`${BASE}/api/auth/io`, { data: { nome: 'Francesca Prova' } });
for (const tipo of ['termini', 'privacy']) await r.post(`${BASE}/api/consensi`, { data: { tipo, versione_documento: 'bozza-2026-12' } });
const spazio = await (await r.post(`${BASE}/api/spazi`, { data: { nome: 'Famiglia di prova' } })).json();
const p = await r.post(`${BASE}/api/spazi/${spazio.id}/persone`, { data: { nome: 'Ugo', cognome: 'Dimostrativo', nato: '1948-04-12', senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: 'bozza-2026-12' } });
if (!p.ok()) throw new Error('persona: ' + (await p.text()));

const esterne = [], scritture = [];
page.on('request', (q) => {
  const u = q.url();
  if (!u.startsWith('http://localhost') && !u.startsWith('blob:') && !u.startsWith('data:')) esterne.push(u);
  if (u.includes('/api/') && q.method() !== 'GET') scritture.push(`${q.method()} ${new URL(u).pathname}`);
});
page.on('pageerror', (e) => console.log('ERRORE PAGINA', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text().slice(0, 300)));
await page.goto(`${BASE}/#/prova-lettura`);
await page.getByText('Prova lettura', { exact: true }).waitFor({ timeout: 20000 });
await page.screenshot({ path: '/tmp/e2e/1-inizio.png' });

/* 1. esempio: scansione di laboratorio */
let t = Date.now();
await page.getByRole('button', { name: 'Un esempio' }).click();
await page.getByText('Il documento', { exact: true }).waitFor({ timeout: 120000 });
console.log('scansione letta in', Date.now() - t, 'ms');
await page.screenshot({ path: '/tmp/e2e/2-scansione.png', fullPage: true });
await page.getByRole('button', { name: 'Guarda' }).click();
await page.getByRole('dialog').waitFor();
await page.waitForTimeout(300);
await page.screenshot({ path: '/tmp/e2e/3-riga.png' });
await page.getByRole('dialog').locator('input').fill('96');
await page.getByRole('button', { name: /Correzione segnata/ }).click();
await page.keyboard.press('Escape');
if (await page.getByRole('dialog').count()) await page.getByRole('button', { name: 'Chiudi' }).last().click();
await page.getByRole('button', { name: /Ho controllato/ }).click();

/* 2. PDF digitale: visita */
t = Date.now();
await page.locator('input[type=file]').first().setInputFiles(corpus('sviluppo/visita_cardiologica.pdf'));
await page.getByText('Il documento', { exact: true }).waitFor({ timeout: 60000 });
console.log('PDF letto in', Date.now() - t, 'ms');
await page.screenshot({ path: '/tmp/e2e/4-visita.png', fullPage: true });
await page.getByRole('button', { name: /Ho controllato/ }).click();

/* 3. stesso laboratorio, versione rettificata: prima l'originale, poi la rettifica */
for (const f of ['sviluppo/lab_aurora.pdf', 'sviluppo/lab_aurora_rettifica.pdf']) {
  await page.locator('input[type=file]').first().setInputFiles(corpus(f));
  await page.getByText('Il documento', { exact: true }).waitFor({ timeout: 60000 });
  if (f.includes('rettifica')) await page.screenshot({ path: '/tmp/e2e/5-rettifica.png' });
  await page.getByRole('button', { name: /Ho controllato/ }).click();
}
/* 4. ricette: digitale e scansione */
for (const [f, shot] of [['sviluppo/ricetta_ecografia.pdf', '7-ricetta'], ['validazione/ricetta_visita_scansione.pdf', '8-ricetta-scansione']]) {
  await page.locator('input[type=file]').first().setInputFiles(corpus(f));
  await page.getByText('La ricetta', { exact: true }).waitFor({ timeout: 60000 });
  await page.screenshot({ path: `/tmp/e2e/${shot}.png`, fullPage: true });
  await page.getByRole('button', { name: /Ho controllato/ }).click();
}
await page.getByRole('button', { name: 'Bilancio ›' }).click();
await page.screenshot({ path: '/tmp/e2e/6-bilancio.png' });
await page.screenshot({ path: '/tmp/e2e/0-elenco.png' });
console.log('richieste esterne:', esterne.length, esterne.slice(0, 5));
console.log('scritture verso l\'API durante l\'uso:', scritture);
await browser.close();
