import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Analita, Evento, Impegno, Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

/* 0043: la cartellina di un impegno rimanda alle cose vere dell'archivio */
let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-16T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function scena(email: string, nato: string) {
  const u = await entraConConsensi(b, email);
  const c = client(b, u.cookie);
  const spazio = Spazio.parse(await (await c.post('/api/spazi', { nome: 'Famiglia' })).json());
  const persona = Persona.parse(await (await c.post(`/api/spazi/${spazio.id}/persone`, { nome: 'Giulio', cognome: 'B', nato, senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute })).json());
  const P = `/api/persone/${persona.id}`;
  const evento = async (tit: string, data: string) => Evento.parse(await (await c.post(`${P}/eventi`, { data, tipo: 'esame', tit })).json());
  const parametro = async (nome: string) => Analita.parse(await (await c.post(`${P}/analiti`, { nome, aree: ['cardio'], tipo: 'numero', um: 'mmHg' })).json());
  const impegno = async (x: Record<string, unknown> = {}) => { const r = await c.post(`${P}/agenda`, { tit: 'Visita cardiologica', tipo: 'visita', ...x }); return r; };
  const leggi = async (id: string) => Impegno.array().parse(await (await c.get(`${P}/agenda?stato=tutti`)).json()).find((x) => x.id === id)!;
  return { c, P, evento, parametro, impegno, leggi };
}

describe('la cartellina', () => {
  it('si salva con l’impegno, si rilegge nello stesso ordine e le spunte restano', async () => {
    const s = await scena('a@esempio.it', '1930-03-12');
    const eco = await s.evento('Ecografia', '2026-11-15'), pres = await s.parametro('Pressione');
    const voci = [{ genere: 'passo', rif: eco.id, preso: false }, { genere: 'parametro', rif: pres.id, preso: false }, { genere: 'medicine', rif: null, preso: false }];
    const r = await s.impegno({ cartellina: voci });
    expect(r.status).toBe(201);
    const i = Impegno.parse(await r.json());
    expect(i.cartellina).toEqual(voci);
    const spunta = voci.map((v, n) => ({ ...v, preso: n === 1 }));
    expect(Impegno.parse(await (await s.c.patch(`/api/agenda/${i.id}`, { cartellina: spunta })).json()).cartellina).toEqual(spunta);
    /* cambiare altro non la tocca */
    await s.c.patch(`/api/agenda/${i.id}`, { tit: 'Altro nome' });
    expect((await s.leggi(i.id)).cartellina).toEqual(spunta);
    await s.c.patch(`/api/agenda/${i.id}`, { cartellina: [] });
    expect((await s.leggi(i.id)).cartellina).toEqual([]);
  });

  it('rifiuta cose di un’altra persona, doppioni e voci senza senso', async () => {
    const s = await scena('a@esempio.it', '1930-03-12'), altra = await scena('z@esempio.it', '1931-03-12');
    const suo = await altra.evento('Ecografia', '2026-11-15'), mio = await s.evento('Ecografia', '2026-11-15'), par = await altra.parametro('Pressione');
    const prova = async (v: unknown[], testo: RegExp) => { const r = await s.impegno({ cartellina: v }); expect(r.status).toBe(400); expect(((await r.json()) as { errore: string }).errore).toMatch(testo); };
    await prova([{ genere: 'passo', rif: suo.id, preso: false }], /non valida/);
    await prova([{ genere: 'parametro', rif: par.id, preso: false }], /non valida/);
    await prova([{ genere: 'documento', rif: mio.id, preso: false }], /non valida/);
    await prova([{ genere: 'medicine', rif: mio.id, preso: false }], /non valida/);
    await prova([{ genere: 'passo', rif: null, preso: false }], /non valida/);
    await prova([{ genere: 'passo', rif: mio.id, preso: false }, { genere: 'passo', rif: mio.id, preso: true }], /due volte/);
    const i = Impegno.parse(await (await s.impegno()).json());
    expect((await s.c.patch(`/api/agenda/${i.id}`, { cartellina: [{ genere: 'passo', rif: suo.id, preso: false }] })).status).toBe(400);
    expect((await altra.c.patch(`/api/agenda/${i.id}`, { cartellina: [] })).status).toBe(404);
  });

  it('un passo tolto esce dalla cartellina e, rimesso dal cestino, ci torna', async () => {
    const s = await scena('a@esempio.it', '1930-03-12');
    const eco = await s.evento('Ecografia', '2026-11-15');
    const i = Impegno.parse(await (await s.impegno({ cartellina: [{ genere: 'passo', rif: eco.id, preso: true }, { genere: 'medicine', rif: null, preso: false }] })).json());
    const t = (await (await s.c.del(`/api/eventi/${eco.id}`)).json()) as { cestino: string };
    expect((await s.leggi(i.id)).cartellina).toEqual([{ genere: 'medicine', rif: null, preso: false }]);
    expect((await s.c.post(`/api/cestino/${t.cestino}/rimetti`)).status).toBe(200);
    expect((await s.leggi(i.id)).cartellina).toContainEqual({ genere: 'passo', rif: eco.id, preso: true });
  });

  it('due parametri fusi: si porta quello che resta; separati di nuovo, torna quello di prima', async () => {
    const s = await scena('a@esempio.it', '1930-03-12');
    const a = await s.parametro('Pressione'), z = await s.parametro('Pressione a casa');
    const i = Impegno.parse(await (await s.impegno({ cartellina: [{ genere: 'parametro', rif: a.id, preso: false }] })).json());
    expect((await s.c.post(`/api/analiti/${a.id}/fondi`, { in: z.id })).status).toBe(200);
    expect((await s.leggi(i.id)).cartellina).toEqual([{ genere: 'parametro', rif: z.id, preso: false }]);
    const f = b.sqlite.prepare('SELECT id FROM fusioni').get() as { id: string };
    const sep = await s.c.post(`/api/fusioni/${f.id}/annulla`);
    expect(sep.status).toBe(200);
    expect((await s.leggi(i.id)).cartellina).toEqual([{ genere: 'parametro', rif: a.id, preso: false }]);
  });

  it('due passi uniti: la cartellina porta quello che resta, una volta sola', async () => {
    const s = await scena('a@esempio.it', '1930-03-12');
    const uno = await s.evento('Ecografia', '2026-11-15'), due = await s.evento('Ecografia addome', '2026-11-15');
    const i = Impegno.parse(await (await s.impegno({ cartellina: [{ genere: 'passo', rif: uno.id, preso: false }, { genere: 'passo', rif: due.id, preso: false }] })).json());
    const r = await s.c.post(`/api/eventi/${uno.id}/fondi`, { da: due.id });
    expect(r.status).toBe(200);
    expect((await s.leggi(i.id)).cartellina).toEqual([{ genere: 'passo', rif: uno.id, preso: false }]);
  });
});
