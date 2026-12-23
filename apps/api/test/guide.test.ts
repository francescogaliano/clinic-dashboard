/* Le guide «Come si fa» (apps/web/src/clinica/guide.ts): le schermate ci sono tutte, le voci citate esistono nell'app, la ricerca trova. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import PASSI from '../../web/src/clinica/guide-passi.json';
import { accantoA, cercaGuide, GRUPPI_GUIDE, GUIDE, guidaDelModulo, guidaDelPannello, guidePerChi, passiDi, trovaGuida } from '../../web/src/clinica/guide';

const WEB = new URL('../../web/', import.meta.url);
const ogni = GUIDE.flatMap((g) => (g.casi ? g.casi.map((c) => ({ dove: `${g.id}/${c.id}`, passi: passiDi(g, c), accanto: accantoA(g, c) })) : [{ dove: g.id, passi: passiDi(g), accanto: accantoA(g) }]));
/** Il testo di tutta l'app (non delle guide), con gli apici tutti uguali e senza le parti calcolate. */
const app = (() => {
  const di = (d: string): string => readdirSync(new URL(d, WEB), { withFileTypes: true }).map((x) => (x.isDirectory() ? di(`${d}${x.name}/`)
    : /\.tsx?$/.test(x.name) && x.name !== 'guide.ts' ? readFileSync(new URL(d + x.name, WEB), 'utf8') : '')).join('\n');
  return di('src/').replace(/\\?['’]/g, '’').replace(/&nbsp;/g, ' ');
})();

describe('guide «Come si fa»', () => {
  it('ogni guida sta in un gruppo e ha identificativi unici; ogni caso ha da 2 a 14 passi', () => {
    expect(new Set(GUIDE.map((g) => g.id)).size).toBe(GUIDE.length);
    expect(new Set(ogni.map((x) => x.dove)).size).toBe(ogni.length);
    for (const g of GUIDE) { expect(GRUPPI_GUIDE).toContain(g.gruppo); if (g.casi) expect(g.casi.length, g.id).toBeGreaterThan(1); }
    for (const x of ogni) { expect(x.passi.length, x.dove).toBeGreaterThanOrEqual(2); expect(x.passi.length, x.dove).toBeLessThanOrEqual(14); }
  });
  it('i passi sono quelli fatti davvero da scripts/guide-schermate.py: uno per caso, e nessuno in più', () => {
    expect(Object.keys(PASSI).sort()).toEqual(ogni.map((x) => x.dove).sort());
  });
  it('un caso è un percorso solo: niente «oppure» fra i passi, mai due volte la stessa schermata, e si comincia da una schermata dell’app', () => {
    for (const x of ogni) {
      for (const p of x.passi) expect(p.t, x.dove).not.toMatch(/^oppure|^se invece/i);
      expect(new Set(x.passi.map((p) => p.img)).size, x.dove).toBe(x.passi.length);
      expect(x.passi[0]!.tit, x.dove).toBeUndefined();
      /* chi è dentro una finestra non si ritrova fuori al passo dopo */
      const dentro = x.passi.map((p) => Boolean(p.tit));
      expect(dentro.indexOf(true) < 0 || dentro.slice(dentro.indexOf(true)).every(Boolean), x.dove).toBe(true);
    }
  });
  it('ciò che sta accanto ai passi porta a una guida che esiste, e non alla stessa', () => {
    for (const x of ogni) for (const a of x.accanto) if (a.vai) { const v = trovaGuida(a.vai); expect(v, a.vai).toBeTruthy(); if (a.vai.includes('/')) expect(v!.caso, a.vai).toBeTruthy(); expect(a.vai).not.toBe(x.dove); }
  });
  it('ogni passo ha la sua schermata, scura e chiara; nessuna schermata avanza', () => {
    const usate = new Set(ogni.flatMap((x) => x.passi.map((p) => p.img)));
    for (const tema of ['scuro', 'chiaro']) {
      for (const i of usate) expect(existsSync(new URL(`public/guide/${tema}/${i}.webp`, WEB)), `${tema}/${i}`).toBe(true);
      expect(readdirSync(new URL(`public/guide/${tema}/`, WEB)).filter((f) => !usate.has(f.replace('.webp', '')))).toEqual([]);
    }
  });
  it('ciò che la guida dice di toccare esiste nell’app con quel nome', () => {
    /* questi li compone l'app (maschile e femminile, nome del telefono): li controlla scripts/guide-schermate.py toccandoli */
    const composti = new Set(['Tu', 'È rimandato', 'Fatto oggi', 'Scheda di Ada', 'Un medico o chi la cura', 'Attiva Face ID su questo dispositivo', 'Qui Face ID non funziona']);
    const mancano: string[] = [];
    for (const x of ogni) for (const p of x.passi) for (const m of p.t.matchAll(/«([^»]+)»/g)) {
      /* i nomi che l'app compone («Scheda di Ada», «Aggiungi Ada») si controllano fin dove sono fissi */
      const voce = m[1]!.replace(/…$/, '').replace(/^＋ /, '').replace(/ ›$/, '').trim();
      if (!composti.has(voce) && !app.includes(voce)) mancano.push(`${x.dove}: «${m[1]}»`);
    }
    expect(mancano).toEqual([]);
  });
  it('frasi brevi, senza punto e virgola', () => {
    for (const x of ogni) for (const p of x.passi) { expect(`${p.t} ${p.s ?? ''}`, x.dove).not.toMatch(/;/); expect(p.t.length, p.t).toBeLessThanOrEqual(64); }
  });
  it('la ricerca trova azioni e casi, senza badare ad accenti, apostrofi e ordine', () => {
    const dove = (q: string) => cercaGuide(q).map((x) => (x.caso ? `${x.g.id}/${x.caso.id}` : x.g.id));
    expect(dove('cicli')).toEqual(expect.arrayContaining(['medicina/cicli', 'ospedale']));
    expect(dove('chemio')).toEqual(expect.arrayContaining(['ospedale', 'rinvio']));
    expect(dove('pressione')).toContain('valore');
    expect(dove('PERSO telefono')).toContain('dispositivo/riserva');
    expect(dove('impegnativa')).toContain('esame');
    expect(dove('bitcoin')).toEqual([]);
    expect(dove('')).toEqual([]);
  });
  it('per chi segui: al massimo quattro, e tutte esistono', () => {
    for (const v of ['anziano', 'oncologico', 'bambino', 'disabilita', 'cronico', 'cicli'] as const) expect(guidePerChi([v]).length, v).toBe(3);
    expect(guidePerChi(['oncologico', 'cicli', 'anziano']).length).toBe(4);
    expect(guidePerChi([])).toEqual([]);
  });
  it('il «?» di ogni schermata apre una guida che esiste, sul caso giusto', () => {
    const casi: [string, string | null, string][] = [
      ['farmaci', null, 'medicina'], ['farmaci', 'x', 'cambiamedicina/errore'], ['terapie', null, 'ospedale'], ['nota', null, 'sintomo'], ['documento', null, 'documento'], ['documento:referto:e:1', null, 'documento'], ['documento', 'x', 'cambiadocumento'],
      ['valore', null, 'valore/uno'], ['condizioni', null, 'diagnosi/nuova'], ['da-esame', null, 'esame/analisi'], ['imaging-da:', null, 'esame/strumentale'], ['da-visita', null, 'visitadafare'], ['racconta', null, 'visita'], ['andata:1', null, 'andata'], ['seduta:1', null, 'rinvio'],
      ['collega:1', 'x', 'cambiapercorso'], ['prepararsi:1', null, 'prepararsi'], ['cosa-segui', null, 'segui'], ['eventi:valori', 'x', 'esito/valori'], ['sentito', null, 'visita/telefono'], ['guide', null, ''], ['scegli', null, '']];
    for (const [cosa, id, attesa] of casi) { expect(guidaDelModulo(cosa, id), cosa).toBe(attesa); if (attesa) expect(trovaGuida(attesa), attesa).toBeTruthy(); }
    for (const [c, t] of [['evento', 'esame'], ['evento', 'nota'], ['evento', 'visita'], ['impegno', ''], ['farmaco', ''], ['terapia', ''], ['percorso', ''], ['quadro', ''], ['valore', '']] as const) {
      const g = guidaDelPannello(c, t); const x = trovaGuida(g); expect(x, c).toBeTruthy(); if (g.includes('/')) expect(x!.caso, g).toBeTruthy();
    }
  });
});
