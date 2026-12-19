/* Errori tecnici (0052, QD-T02 S4): ripuliti, contati per giorno, mai dati. */
import { beforeEach, describe, expect, it } from 'vitest';
import { ripulisciDove, ripulisciErrore } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });

describe('errori tecnici', () => {
  it('dal messaggio spariscono virgolette, email, numeri, codici fiscali e identificativi', () => {
    expect(ripulisciErrore('Non trovo «Atorvastatina 20 mg» per mario.rossi@esempio.it, id 3f2a1b4c-1111-2222-3333-444455556666, CF RSSMRA80A01H501U'))
      .toBe('Non trovo «…» per [email], id [id], CF [cf]');
    expect(ripulisciErrore('Cannot read properties of undefined (reading "nome")')).toBe('Cannot read properties of undefined (reading «…»)');
    expect(ripulisciErrore('telefono 3331234567')).toBe('telefono #');
    expect(ripulisciDove('/api/persone/3f2a1b4c-1111-2222-3333-444455556666/eventi?da=2026')).toBe('/api/persone/[id]/eventi');
  });

  it('l’app li manda, il server li conta per giorno senza sapere di chi sono', async () => {
    const u = await entraConConsensi(b, 'anna@esempio.it');
    const c = client(b, u.cookie);
    const e = { tipo: 'TypeError', messaggio: 'x is undefined in «Mario»', dove: '#/storia' };
    expect((await c.post('/api/errori', { errori: [e, e] })).status).toBe(204);
    const righe = b.sqlite.prepare('SELECT * FROM errori').all() as Record<string, unknown>[];
    expect(righe).toHaveLength(1);
    expect(righe[0]).toMatchObject({ origine: 'app', tipo: 'TypeError', messaggio: 'x is undefined in «…»', dove: '#/storia', volte: 2 });
    expect(Object.keys(righe[0]!)).not.toContain('utente_id');
  });

  it('senza accesso: 401; troppi in una volta: rifiutati', async () => {
    expect((await client(b).post('/api/errori', { errori: [{ tipo: 'E', messaggio: 'm', dove: '/' }] })).status).toBe(401);
    const c = client(b, (await entraConConsensi(b, 'bruno@esempio.it')).cookie);
    expect((await c.post('/api/errori', { errori: Array.from({ length: 11 }, () => ({ tipo: 'E', messaggio: 'm', dove: '/' })) })).status).toBe(400);
  });

  it('il database rifiuta origini sconosciute e messaggi troppo lunghi', () => {
    const prova = (sql: string) => { try { b.sqlite.prepare(sql).run(); return 'ok'; } catch (e) { return String(e); } };
    expect(prova("INSERT INTO errori (giorno, origine, tipo, messaggio, dove, ultima) VALUES ('2026-12-19', 'browser', 'E', 'm', '/', 'x')")).toMatch(/constraint failed/i);
    expect(prova(`INSERT INTO errori (giorno, origine, tipo, messaggio, dove, ultima) VALUES ('2026-12-19', 'app', 'E', '${'x'.repeat(201)}', '/', 'x')`)).toMatch(/constraint failed/i);
  });
});
