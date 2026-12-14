/* «Ho almeno 18 anni»: senza la dichiarazione non si crea una famiglia; con, si salva solo quando. */
import { beforeEach, describe, expect, it } from 'vitest';
import { VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entra, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });

describe('maggiorenni', () => {
  it('termini accettati ma senza dichiarazione: niente famiglia; dopo sì, e la data non si sposta', async () => {
    const u = await entra(b, 'anna@esempio.it');
    const c = client(b, u.cookie);
    for (const tipo of ['termini', 'privacy'] as const) await c.post('/api/consensi', { tipo, versione_documento: VERSIONI_DOCUMENTI[tipo] });
    expect(((await (await c.get('/api/auth/io')).json()) as { maggiorenne: boolean }).maggiorenne).toBe(false);
    const no = await c.post('/api/spazi', { nome: 'Famiglia' });
    expect(no.status).toBe(403);
    expect(((await no.json()) as { errore: string }).errore).toContain('18 anni');

    expect((await c.post('/api/auth/maggiorenne', {})).status).toBe(200);
    const prima = (b.sqlite.prepare('SELECT maggiorenne_dal AS d FROM utenti WHERE id = ?').get(u.io.id) as { d: string }).d;
    expect(prima).toMatch(/^\d{4}-\d\d-\d\dT/);
    await c.post('/api/auth/maggiorenne', {});
    expect((b.sqlite.prepare('SELECT maggiorenne_dal AS d FROM utenti WHERE id = ?').get(u.io.id) as { d: string }).d).toBe(prima);
    expect(((await (await c.get('/api/auth/io')).json()) as { maggiorenne: boolean }).maggiorenne).toBe(true);
    expect((await c.post('/api/spazi', { nome: 'Famiglia' })).status).toBe(201);
    /* nel registro una sola volta, senza età */
    const reg = b.sqlite.prepare("SELECT dettaglio FROM registro_accessi WHERE risorsa = ? AND azione = 'consenso'").all('utenti/' + u.io.id) as { dettaglio: string }[];
    expect(reg).toEqual([{ dettaglio: JSON.stringify({ tipo: 'maggiorenne' }) }]);
  });
});
