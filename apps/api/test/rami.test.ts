/* Il disegno di un percorso: logica pura dell'app (canvas SC1–SC12). */
import { describe, expect, it } from 'vitest';
import { disponi, dividi, type Disegno, type PassoR } from '../../web/src/clinica/rami';

const f = (id: string, data: string, su: string | null, x: Partial<PassoR> = {}): PassoR => ({ id, data, su, anche: [], futuro: false, tappa: id.startsWith('v'), area: 'cuore', ...x });
const da = (id: string, data: string, su: string | null, x: Partial<PassoR> = {}) => f(id, data, su, { futuro: true, ...x });
const linea = (l: PassoR[]) => dividi(l).filter((n) => n.linea).map((n) => n.id);
const uno = (l: PassoR[], id: string) => dividi(l).find((n) => n.id === id)!;
const dis = (l: PassoR[], w = 366, o: Parameters<typeof disponi>[2] = {}) => disponi(dividi(l), w, o);
const posto = (d: Disegno, id: string) => d.posti.find((p) => p.id === id)!;

/** Tutto ciò che renderebbe il disegno falso o illeggibile. Torna l'elenco dei difetti. */
function difetti(d: Disegno, tutti: PassoR[]): string[] {
  const e: string[] = [], ids = new Set([...d.posti.filter((p) => !p.altri).map((p) => p.id), ...d.posti.flatMap((p) => p.altri ?? [])]);
  if (ids.size + d.prima + d.dopo !== tutti.length) e.push('passo perso');
  for (const [i, a] of d.posti.entries()) {
    for (const b of d.posti.slice(i + 1)) if (Math.hypot(a.x - b.x, a.y - b.y) < 25) e.push(`${a.id} sopra ${b.id}`);
    if ((a.x > d.oggi) !== a.futuro) e.push(`${a.id} dalla parte sbagliata di oggi`);
    if (a.x > d.w - 12 || a.x < 12) e.push(`${a.id} fuori`);
    for (const x of a.da) if (posto(d, x).x >= a.x) e.push(`${a.id} prima di chi l'ha chiesto`);
    for (const x of a.a) if (posto(d, x).x <= a.x) e.push(`${a.id} dopo chi lo guarda`);
    /* ogni filo c'è: da chi l'ha chiesto, e verso chi lo guarda */
    for (const x of a.da) if (!d.tratti.some((t) => t.di.includes(x) && t.di.includes(a.id))) e.push(`manca ${x}>${a.id}`);
  }
  const seg = d.tratti.flatMap((t) => t.punti.slice(1).map((q, i) => ({ t, p: t.punti[i]!, q })));
  for (const { t, p, q } of seg) for (const n of d.posti) if (!t.di.includes(n.id)) {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]), u = l ? Math.max(0, Math.min(1, ((n.x - p[0]) * (q[0] - p[0]) + (n.y - p[1]) * (q[1] - p[1])) / (l * l))) : 0;
    if (Math.hypot(p[0] + u * (q[0] - p[0]) - n.x, p[1] + u * (q[1] - p[1]) - n.y) < 12) e.push(`${t.k} passa dietro ${n.id}`);
  }
  /* nella stessa riga due fili diversi non si confondono */
  const oriz = seg.filter(({ p, q }) => p[1] === q[1] && p[1] > d.riga + 20);
  for (const [i, a] of oriz.entries()) for (const b of oriz.slice(i + 1)) if (a.p[1] === b.p[1] && !a.t.di.some((x) => b.t.di.includes(x))
    && Math.min(Math.max(a.p[0], a.q[0]), Math.max(b.p[0], b.q[0])) - Math.max(Math.min(a.p[0], a.q[0]), Math.min(b.p[0], b.q[0])) > 1) e.push(`${a.t.k} e ${b.t.k} sovrapposti`);
  return e;
}

describe('chi sta sulla linea, chi sotto', () => {
  it('sulla linea solo le visite: gli esami scendono da chi li ha chiesti e risalgono in chi li ha guardati', () => {
    const l = [f('v1', '2026-05-08', null), f('prelievo', '2026-07-22', 'v1'), f('v2', '2026-10-08', 'prelievo'), da('v3', '2027-02-07', 'v2')];
    expect(linea(l)).toEqual(['v1', 'v2', 'v3']);
    expect(uno(l, 'prelievo')).toMatchObject({ da: ['v1'], a: ['v2'] });
  });
  /* il percorso della foto di Francesco: l'orecchio sembrava nascere dal cuore, la PET stava sulla linea */
  const foto = (pet: string) => [f('v1', '2025-10-01', null), f('v2', '2026-01-01', 'v1'), f('cuore', '2026-02-01', 'v2'), f('orecchio', '2026-02-10', 'v2'), f('sangue', '2026-02-20', 'v2'), f('v3', '2026-04-01', 'v2'),
    f('vbusta', '2026-06-01', 'v3', { anche: ['cuore', 'orecchio'] }), f('pet', '2026-09-01', pet), da('v4', '2027-01-15', 'pet')];
  it('tre esami chiesti insieme sono alla pari, anche quello che nessuno ha guardato', () => {
    const l = foto('vbusta'), d = dis(l);
    expect(linea(l)).toEqual(['v1', 'v2', 'v3', 'vbusta', 'v4']);
    for (const [id, a] of [['cuore', ['vbusta']], ['orecchio', ['vbusta']], ['sangue', []]] as const) expect(uno(l, id)).toMatchObject({ da: ['v2'], a });
    expect(new Set(['cuore', 'orecchio', 'sangue'].map((x) => posto(d, x).x)).size).toBe(1);
    expect(new Set(['cuore', 'orecchio', 'sangue'].map((x) => posto(d, x).y)).size).toBe(3);
    expect(difetti(d, l)).toEqual([]);
  });
  it('la PET sta sotto chi l’ha chiesta: la busta, o la stessa visita degli altri tre', () => {
    expect(uno(foto('vbusta'), 'pet')).toMatchObject({ linea: false, da: ['vbusta'], a: ['v4'] });
    expect(uno(foto('v2'), 'pet')).toMatchObject({ linea: false, da: ['v2'], a: ['v4'] });
    expect(difetti(dis(foto('v2')), foto('v2'))).toEqual([]);
  });
  it('«fai tre esami e torna»: il da fare sta a destra di oggi, il fatto a sinistra', () => {
    const l = [f('v1', '2026-11-10', null), f('e1', '2026-11-20', 'v1'), da('e2', '2027-01-12', 'v1'), da('v2', '2027-02-10', 'v1', { anche: ['e1', 'e2'] })], d = dis(l);
    expect(posto(d, 'e1').x).toBeLessThan(d.oggi); expect(posto(d, 'e2').x).toBeGreaterThan(d.oggi); expect(posto(d, 'v2').x).toBeGreaterThan(posto(d, 'e2').x);
    expect(difetti(d, l)).toEqual([]);
  });
  it('gli stessi esami per due visite arrivano a tutte e due', () => {
    const l = [f('v1', '2026-11-10', null), da('e1', '2027-01-10', 'v1'), da('e2', '2027-01-12', 'v1'), da('v2', '2027-02-10', 'v1', { anche: ['e1', 'e2'] }), da('v3', '2027-03-10', 'v1', { anche: ['e2', 'e1'] })];
    for (const e of ['e1', 'e2']) expect(uno(l, e).a).toEqual(['v2', 'v3']);
    const d = dis(l); expect(difetti(d, l)).toEqual([]);
    expect(d.tratti.filter((t) => t.k.endsWith('>v3'))).toHaveLength(1);
  });
  it('un esame che ne genera altri: stanno sotto di lui, non sotto la visita', () => {
    const l = [f('v1', '2026-01-01', null), f('gastro', '2026-01-10', 'v1'), f('biopsia', '2026-01-11', 'gastro', { anche: ['v1'] }), f('isto', '2026-01-12', 'gastro'), f('v2', '2026-04-01', 'isto')];
    expect(uno(l, 'biopsia').da).toEqual(['gastro']); expect(uno(l, 'isto')).toMatchObject({ da: ['gastro'], a: ['v2'] });
    expect(difetti(dis(l), l)).toEqual([]);
  });
  it('il cardiologo manda dall’oculista e poi guarda il risultato: l’oculista sta sotto. Un’altra visita sua, no', () => {
    const l = (area: string) => [f('v1', '2026-01-01', null), f('vocchio', '2026-02-01', 'v1', { area }), f('ecg', '2026-02-10', 'v1'), da('v2', '2027-02-01', 'v1', { anche: ['vocchio', 'ecg'] })];
    expect(linea(l('occhi'))).toEqual(['v1', 'v2']); expect(uno(l('occhi'), 'vocchio')).toMatchObject({ da: ['v1'], a: ['v2'] });
    expect(linea(l('cuore'))).toEqual(['v1', 'vocchio', 'v2']);
  });
  it('un esame chiesto da due medici ha due fili; un percorso può cominciare da un esame', () => {
    const l = [f('v1', '2026-01-01', null), f('v2', '2026-02-01', 'v1'), f('tac', '2026-03-01', 'v1', { anche: ['v2'] })];
    expect(uno(l, 'tac').da.sort()).toEqual(['v1', 'v2']); expect(difetti(dis(l), l)).toEqual([]);
    const m = [f('esame', '2026-01-01', null), f('v1', '2026-02-01', 'esame')];
    expect(linea(m)).toEqual(['esame', 'v1']); expect(difetti(dis(m), m)).toEqual([]);
    expect(dividi([])).toEqual([]); expect(dis([]).posti).toEqual([]);
  });
});

describe('quando sono tanti', () => {
  const otto = [f('v1', '2026-01-01', null), ...Array.from({ length: 8 }, (_, i) => da(`e${i}`, `2027-01-1${i}`, 'v1')), da('v2', '2027-03-01', 'v1', { anche: Array.from({ length: 8 }, (_, i) => `e${i}`) })];
  it('otto esami insieme: tre e «+5», mai nascosto il prossimo; aperto, si vedono tutti', () => {
    const d = dis(otto, 366, { primo: 'e6' });
    expect(d.posti.filter((p) => p.altri).map((p) => p.altri!.length)).toEqual([5]);
    expect(posto(d, 'e6')).toBeTruthy(); expect(difetti(d, otto)).toEqual([]);
    const a = dis(otto, 366, { primo: 'e6', aperto: true });
    expect(a.posti.some((p) => p.altri)).toBe(false); expect(a.posti).toHaveLength(10); expect(difetti(a, otto)).toEqual([]);
  });
  it('una storia lunga: le visite vecchie si raccolgono, quelle vicine a oggi restano', () => {
    const l = [...Array.from({ length: 14 }, (_, i) => f(`v${i}`, `2025-01-${String(i + 1).padStart(2, '0')}`, i ? `v${i - 1}` : null)), da('v99', '2027-01-01', 'v13')], d = dis(l);
    expect(d.prima).toBeGreaterThan(3); expect(posto(d, 'v13')).toBeTruthy(); expect(posto(d, 'v99')).toBeTruthy(); expect(difetti(d, l)).toEqual([]);
    expect(dis(l, 1100).prima).toBe(0);
  });
});

it('con qualunque intreccio niente si perde, niente si tocca, nessun filo passa dietro una fermata che non c’entra', { timeout: 60_000 }, () => {
  let n = 7; const caso = (k: number) => (n = (n * 48271) % 2147483647) % k;
  const male: Record<string, number> = {}; let quanti = 0;
  for (let g = 0; g < 3000; g++) {
    const q = 1 + caso(16), l: PassoR[] = [];
    for (let i = 0; i < q; i++) {
      const prima = l.filter((x) => !x.futuro || caso(3) === 0), su = prima.length && caso(6) ? prima[caso(prima.length)]!.id : null;
      l.push(f(`${caso(5) < 2 ? 'v' : 'e'}${i}`, `2026-${String(1 + (i % 12)).padStart(2, '0')}-10`, su, { futuro: i > q * 0.6, area: ['cuore', 'cuore', 'occhi'][caso(3)]!,
        anche: prima.length && caso(2) ? Array.from({ length: 1 + caso(3) }, () => prima[caso(prima.length)]!.id) : [] }));
    }
    if (g % 10 === 0 && l.length > 2) l[0] = { ...l[0]!, su: l[2]!.id, futuro: false };   // un giro, se i dati fossero rovinati
    const largo = [330, 366, 420, 900][g % 4]!, d = disponi(dividi(l), largo, { aperto: g % 7 === 0 }), e = difetti(d, l);
    if (e.length) { quanti++; for (const x of e) { const k = x.replace(/\S*\d\S*/g, '#'); male[k] = (male[k] ?? 0) + 1; } if (quanti < 3) console.log(largo, e.slice(0, 4), JSON.stringify(l.map((x) => [x.id, x.su, x.anche, x.futuro, x.area]))); }
  }
  expect({ quanti, male }).toEqual({ quanti: 0, male: {} });
});
