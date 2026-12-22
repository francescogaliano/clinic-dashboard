/*
 * Le schermate delle guide «Come si fa»: l'app vera in locale, con la famiglia inventata (regola 1), e un cerchio
 * attorno a quello che si tocca. Scrive apps/web/public/guide/<guida>-<n>.jpg.
 *   API: apps/api `HOST_PUBBLICO=localhost:5173 npx tsx test/server-e2e.ts` · web: apps/web `npx vite`
 *   node scripts/guide-schermate.mjs [guida]
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(process.env.PLAYWRIGHT_DA ?? '/opt/node-tools/node_modules/');
const { chromium } = require('playwright-core');
const BASE = 'http://localhost:5173';
const OUT = new URL('../apps/web/public/guide/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const solo = process.argv[2];

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1.5, colorScheme: 'light', locale: 'it-IT', extraHTTPHeaders: { Origin: BASE } });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('ERRORE PAGINA', e.message));
page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|Refused/.test(m.text())) console.log('CSP', m.text().slice(0, 200)); });
const r = page.request;
const email = 'guide@esempio.it';   // amministratore nel server di prova (AMMINISTRATORI), per la guida sull'AI
await r.post(`${BASE}/api/auth/codice`, { data: { email } });
const posta = await (await r.get('http://localhost:8787/__posta')).json();
const codice = /\b(\d{6})\b/.exec(posta.filter((m) => m.a === email).pop().testo)[1];
await r.post(`${BASE}/api/auth/verifica`, { data: { email, codice } });
await r.patch(`${BASE}/api/auth/io`, { data: { nome: 'Laura' } });
await r.post(`${BASE}/api/auth/maggiorenne`, { data: {} });
const V = { termini: 'beta-2027-01c', privacy: 'beta-2027-01c' };
for (const tipo of ['termini', 'privacy']) await r.post(`${BASE}/api/consensi`, { data: { tipo, versione_documento: V?.[tipo] ?? 'beta-2026-12' } });
const fam = await r.post(`${BASE}/api/famiglia-di-prova`, { data: {} });
console.log('famiglia', fam.status());

/** Il cerchio attorno a ciò che si tocca, poi la foto; `testo` è la scritta accanto. */
async function foto(nome, dove, testo = 'tocca qui') {
  await page.waitForTimeout(400);
  if (dove) {
    await dove.first().scrollIntoViewIfNeeded().catch(() => undefined);
    const b = await dove.first().boundingBox();
    if (b) await page.evaluate(([b, testo]) => {
      const s = document.createElement('div'); s.id = 'gu-segno';
      const pad = 6, x = b.x - pad, y = b.y - pad, w = b.width + pad * 2, h = b.height + pad * 2;
      s.innerHTML = `<div style="position:fixed;left:${x}px;top:${y}px;width:${w}px;height:${h}px;border:3px solid #E8553D;border-radius:14px;box-shadow:0 0 0 4000px rgba(20,24,23,.38);z-index:2147483646;pointer-events:none"></div>`
        + `<div style="position:fixed;left:${Math.min(Math.max(8, x), innerWidth - 120)}px;top:${y + h + 6 > innerHeight - 40 ? y - 34 : y + h + 6}px;background:#E8553D;color:#fff;font:600 14px system-ui;padding:5px 10px;border-radius:8px;z-index:2147483647;pointer-events:none">${testo}</div>`;
      document.body.appendChild(s);
    }, [b, testo]);
  }
  await page.screenshot({ path: `${OUT}${nome}.jpg`, type: 'jpeg', quality: 72 });
  await page.evaluate(() => document.getElementById('gu-segno')?.remove());
  console.log('  ', nome);
}
const t = (s, o = {}) => page.getByText(s, { exact: true, ...o });
const bt = (s) => page.getByRole('button', { name: s });

/* una scheda inventata fuori dalla famiglia di prova: lì «Chi vede» c'è */
const altra = await r.post(`${BASE}/api/persone`, { data: { nome: 'Giulio', cognome: 'Esempio', senza_cf: true, nato: '1944-03-02', base_giuridica: 'consenso_interessato', versione_documento: 'beta-2026-12' } });
console.log('scheda Giulio', altra.status());
await page.addInitScript(() => addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '.ns{display:none!important}'; document.head.appendChild(s); }));

async function inizio(persona = 'Ada') {
  await page.goto(`${BASE}/`);
  await page.waitForTimeout(1800);
  if (await bt('Ho letto').isVisible().catch(() => false)) { await bt('Ho letto').click(); await page.waitForTimeout(300); }
  const nome = await page.locator('.hchi-nome').innerText().catch(() => '');
  if (!nome.startsWith(persona)) { await page.locator('.hchi').click(); await page.locator('.scambia-riga', { hasText: persona }).first().click(); await page.waitForTimeout(1500); }
  /* «Chi segui?» ha già avuto risposta: le guide mostrano Oggi com'è dopo */
  const x = page.getByRole('button', { name: 'salta: non chiederlo più' });
  if (await x.isVisible().catch(() => false)) { await x.click(); await page.waitForTimeout(800); }
}
const avanti = async () => { await page.locator('.pv-avanti:not([disabled])').last().click(); await page.waitForTimeout(500); };
const GUIDE = {
  async visita() {
    await inizio();
    await foto('visita-1', page.locator('#fab'), 'tocca ＋'); await page.locator('#fab').click();
    await foto('visita-2', t('È già successo')); await t('È già successo').click();
    await foto('visita-3', t('Una visita')); await t('Una visita').click();
    await foto('visita-4', page.locator('.pv-corpo input').first(), 'scrivi che visita, o scegli sotto');
    await t('Visita dall’oculista').click(); await avanti();
    await foto('visita-5', t('Ieri')); await t('Ieri').click(); await page.waitForTimeout(500); await avanti();
    await foto('visita-6', page.locator('.pv-corpo .pv-r').first(), 'il medico, o «Non lo so»'); await page.locator('.pv-corpo .pv-r').first().click(); await page.waitForTimeout(400);
    for (let i = 0; i < 3 && !(await page.locator('.pv-testa h2', { hasText: 'Dove va nella storia' }).count()); i++) await avanti();
    await foto('visita-7', page.locator('.pv-frase'), 'Quadro propone dove metterla: controlla');
    await avanti();
    await foto('visita-8', page.locator('.pv-corpo textarea').first(), 'a parole, come te lo ricordi');
    await page.locator('.pv-corpo textarea').first().fill('Vista stabile, occhiali da cambiare.');
    await avanti();
    await foto('visita-9', page.locator('.pv-corpo .pv-r').first(), 'cosa ha deciso: esami, medicine, controlli');
    for (let i = 0; i < 5 && !(await bt('Salva la visita').count()); i++) await page.locator('.pv-avanti').last().click().then(() => page.waitForTimeout(500));
    await foto('visita-10', bt('Salva la visita'), 'controlla e salva');
  },
  async ai() {
    await inizio();
    await page.locator('#fab').click();
    await foto('ai-1', t('Da un documento, con l’AI'));
    await page.evaluate(() => { location.hash = '#/prova-lettura'; }); await page.waitForTimeout(8000); await page.screenshot({ path: '/tmp/gs/pl.png' });
    await foto('ai-2', page.locator('main button, .pl button, button').filter({ hasText: /foto|PDF|file|documento/i }).first(), 'foto o PDF del documento');
  },
  async percorsi() {
    await inizio();
    const nav = page.locator('nav button', { hasText: 'Percorsi' }).last();
    await foto('percorsi-1', nav); await nav.click(); await page.waitForTimeout(1200);
    const fermata = page.locator('.ml-fermata, .sc-fermata, [class*=fermata]').first();
    await foto('percorsi-2', fermata, 'tocca una fermata'); await fermata.click().catch(() => undefined); await page.waitForTimeout(800);
    await foto('percorsi-3', page.getByRole('button', { name: /Apri/ }).first(), 'si apre quello che è successo');
    await page.keyboard.press('Escape'); await page.waitForTimeout(500);
    const collega = page.getByText('collega ›').first();
    if (await collega.count()) await foto('percorsi-4', collega, 'le cose senza percorso: collegale');
  },
  async dose() {
    await inizio();
    await foto('dose-1', page.locator('#og-medicine')); await page.locator('#og-medicine').click(); await page.waitForTimeout(700);
    const segna = page.getByRole('button', { name: /^Segna (presa|messa|fatta)/ }).first();
    await foto('dose-2', segna); await segna.click(); await page.waitForTimeout(700);
    await foto('dose-3', page.getByRole('button', { name: /Annulla/ }).first(), 'sbagliato? annulla');
  },
  async esame() {
    await inizio();
    await page.locator('#fab').click();
    await foto('esame-1', t('C’è da fare')); await t('C’è da fare').click();
    await foto('esame-2', t('Analisi')); await t('Analisi').click(); await page.waitForTimeout(500);
    await foto('esame-3', page.locator('.pv-corpo input, .pv-corpo .pv-r').first(), 'quali esami');
    await inizio();
    const ferm = page.locator('.og-fermata', { hasText: 'esame' }).first();
    await ferm.click(); await page.waitForTimeout(700);
    await page.screenshot({ path: '/tmp/gs/es.png' });
    const pren = page.getByRole('button', { name: /Ho prenotato/ }).first();
    if (await pren.count()) await foto('esame-4', pren, 'quando hai prenotato');
    const fatto = page.getByRole('button', { name: /Segna fatt/ }).first();
    if (await fatto.count()) await foto('esame-5', fatto, 'quando è fatto');
  },
  async sintomo() {
    await inizio();
    await page.locator('#fab').click(); await t('È già successo').click();
    await foto('sintomo-1', t('Un sintomo o un episodio')); await t('Un sintomo o un episodio').click(); await page.waitForTimeout(500);
    const campo = page.locator('.pv-corpo input, .pv-corpo textarea').first();
    await foto('sintomo-2', campo, 'cosa è successo'); await campo.fill('Mal di testa forte'); await avanti();
    for (let i = 0; i < 6; i++) {
      const tit = await page.locator('.pv-testa h2').last().innerText().catch(() => '');
      await page.screenshot({ path: `/tmp/gs/si${i}.png` });
      console.log('    sintomo', i, tit);
      if (/fatto|rimedio|medicine/i.test(tit)) { await foto('sintomo-4', page.locator('.pv-corpo .pv-r').first(), 'le medicine prese, o un rimedio'); break; }
      if (/Quando/.test(tit)) await foto('sintomo-3', t('Oggi'), 'quando è successo');
      const r = page.locator('.pv-corpo .pv-r:not(.on)');
      if (!(await page.locator('.pv-corpo .pv-r.on').count()) && await r.count()) await r.first().click();
      await page.waitForTimeout(400);
      if (await page.locator('.pv-avanti:not([disabled])').count()) await avanti();
    }
  },
  async famiglia() {
    await inizio('Giulio');
    /* senza il permesso la scheda è in bozza e la guida mostrerebbe i bottoni di prova */
    const prova = bt(/Segna come fatto/); if (await prova.count()) { await prova.first().click(); await page.waitForTimeout(1200); await inizio('Giulio'); }
    await foto('famiglia-1', page.locator('.hchi'), 'tocca il nome'); await page.locator('.hchi').click(); await page.waitForTimeout(300);
    const cv = page.getByRole('menuitem', { name: /Chi vede/ });
    await foto('famiglia-2', cv); await cv.click(); await page.waitForTimeout(1200);
    const inv = page.getByRole('dialog').last().getByRole('button', { name: /Invita qualcun/ }).first();
    await foto('famiglia-3', inv); await inv.click(); await page.waitForTimeout(800);
    const d = () => page.getByRole('dialog').last();
    const chi = d().locator('.pv-r', { hasText: 'Un familiare o un amico' });
    await foto('famiglia-4', chi, 'chi stai invitando'); await chi.click(); await page.waitForTimeout(700);
    /* i passi dopo, nell'ordine in cui li mostra l'app */
    for (let i = 5; i < 9; i++) {
      const tit = await d().locator('h2').first().innerText();
      console.log('    famiglia', i, tit);
      const campo = d().locator('input[type=email]').first();
      if (await campo.count()) { await foto(`famiglia-${i}`, campo, 'la sua email'); await campo.fill('sorella@esempio.it'); }
      else await foto(`famiglia-${i}`, d().locator('.pv-r').first(), /fare/.test(tit) ? 'cosa può fare' : 'scegli');
      const on = d().locator('.pv-r.on'); if (!(await on.count()) && await d().locator('.pv-r').count()) { await d().locator('.pv-r').first().click(); await page.waitForTimeout(500); }
      const av = d().locator('button:not([disabled])', { hasText: 'Avanti' }).last();
      if (!(await av.count())) break;
      await av.click(); await page.waitForTimeout(700);
    }
  },
  async emergenza() {
    await inizio('Ada');
    await page.locator('.hchi').click(); await page.waitForTimeout(300);
    const em = page.getByRole('menuitem', { name: /emergenza/ });
    await foto('emergenza-1', em); await em.click(); await page.waitForTimeout(1000);
    await foto('emergenza-2', null);
  },
};
for (const [k, f] of Object.entries(GUIDE)) {
  if (solo && solo !== k) continue;
  console.log(k);
  try { await f(); } catch (e) { console.log('  ✗', k, e.message.split('\n')[0]); await page.screenshot({ path: `/tmp/gs/errore-${k}.png` }); }
}
await browser.close();
