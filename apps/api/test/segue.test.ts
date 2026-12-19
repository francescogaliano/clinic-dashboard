/* Chi segue la scheda (doc 34): «Chi segui?», «Cosa segui», le risposte alle proposte. Dati inventati. */
import { beforeEach, describe, expect, it } from 'vitest';
import { Persona, Segue, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });
const nuova = (x: Record<string, unknown> = {}) => ({ nome: 'Giulio', cognome: 'Bianchi', senza_cf: true, nato: '1940-12-10', base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute, ...x });
async function prepara(x: Record<string, unknown> = {}) {
  const u = await entraConConsensi(b, 'anna@esempio.it');
  const c = client(b, u.cookie);
  const p = Persona.parse(await (await c.post('/api/persone', nuova(x))).json());
  return { c, p };
}
const leggi = async (r: Response) => { expect(r.status).toBe(200); return Segue.parse(await r.json()); };

describe('chi segue la scheda', () => {
  it('all’inizio non c’è niente e «Chi segui?» non è ancora chiesto', async () => {
    const { c, p } = await prepara();
    expect(await leggi(await c.get(`/api/persone/${p.id}/segue`))).toEqual({ voci: [], chiesto: false, proposte: true, risposte: [] });
  });

  it('«Chi segui?» salva l’elenco intero e lo rilegge; vuoto vale «nessuna» e non si chiede più', async () => {
    const { c, p } = await prepara();
    let s = await leggi(await c.put(`/api/persone/${p.id}/segue`, { voci: ['anziano', 'cronico'] }));
    expect(s.voci.map((v) => [v.fenotipo, v.origine])).toEqual([['anziano', 'scelto'], ['cronico', 'scelto']]);
    expect(s.chiesto).toBe(true);
    s = await leggi(await c.put(`/api/persone/${p.id}/segue`, { voci: [] }));
    expect(s).toMatchObject({ voci: [], chiesto: true });
  });

  it('«cicli» non si sceglie in «Chi segui?»: nasce da una proposta', async () => {
    const { c, p } = await prepara();
    expect((await c.put(`/api/persone/${p.id}/segue`, { voci: ['cicli'] })).status).toBe(400);
  });

  it('la proposta: «non ora» ricorda il ciclo, «sì» accende la voce, che resta anche se si rifà «Chi segui?»', async () => {
    const { c, p } = await prepara();
    let s = await leggi(await c.post(`/api/persone/${p.id}/segue/proposte`, { fenotipo: 'cicli', risposta: 'non_ora', chiave: 'f1:3' }));
    expect(s.risposte).toMatchObject([{ fenotipo: 'cicli', risposta: 'non_ora', chiave: 'f1:3' }]);
    expect(s.voci).toEqual([]);
    s = await leggi(await c.post(`/api/persone/${p.id}/segue/proposte`, { fenotipo: 'cicli', risposta: 'si', chiave: 'f1:4' }));
    expect(s.voci).toMatchObject([{ fenotipo: 'cicli', origine: 'proposto' }]);
    s = await leggi(await c.put(`/api/persone/${p.id}/segue`, { voci: ['anziano'] }));
    expect(s.voci.map((v) => v.fenotipo).sort()).toEqual(['anziano', 'cicli']);
  });

  it('«Cosa segui»: si spegne una voce e le proposte, e si riaccende', async () => {
    const { c, p } = await prepara();
    await c.put(`/api/persone/${p.id}/segue`, { voci: ['anziano'] });
    let s = await leggi(await c.patch(`/api/persone/${p.id}/segue`, { fenotipo: 'anziano', attivo: false }));
    expect(s.voci).toEqual([]);
    s = await leggi(await c.patch(`/api/persone/${p.id}/segue`, { proposte: false }));
    expect(s.proposte).toBe(false);
    s = await leggi(await c.patch(`/api/persone/${p.id}/segue`, { fenotipo: 'cicli', attivo: true }));
    expect(s.voci).toMatchObject([{ fenotipo: 'cicli', origine: 'scelto' }]);
  });

  it('con la scheda in bozza (manca il permesso della persona) non si scrive: è un dato della scheda', async () => {
    const { c, p } = await prepara({ bozza: true });
    expect((await c.put(`/api/persone/${p.id}/segue`, { voci: ['anziano'] })).status).toBe(403);
  });

  it('chi non vede la scheda riceve 404; la lettura va nel registro', async () => {
    const { c, p } = await prepara();
    await c.get(`/api/persone/${p.id}/segue`);
    const altro = client(b, (await entraConConsensi(b, 'bruno@esempio.it')).cookie);
    expect((await altro.get(`/api/persone/${p.id}/segue`)).status).toBe(404);
    const n = b.sqlite.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE risorsa = ? AND azione = 'lettura'").get(`persone/${p.id}/segue`) as { n: number };
    expect(n.n).toBe(1);
  });

  it('il database rifiuta voci e risposte che non esistono', async () => {
    const { p } = await prepara();
    const prova = (sql: string) => { try { b.sqlite.prepare(sql).run(); return 'ok'; } catch (e) { return String(e); } };
    expect(prova(`INSERT INTO segue (persona_id, fenotipo, origine, dal) VALUES ('${p.id}', 'gravidanza', 'scelto', 'x')`)).toMatch(/constraint failed/i);
    expect(prova(`INSERT INTO segue (persona_id, fenotipo, origine, dal) VALUES ('${p.id}', 'anziano', 'indovinato', 'x')`)).toMatch(/constraint failed/i);
    expect(prova(`INSERT INTO segue_proposte (persona_id, fenotipo, risposta, quando) VALUES ('${p.id}', 'cicli', 'forse', 'x')`)).toMatch(/constraint failed/i);
    expect(prova(`UPDATE persone SET segue_proposte = 2 WHERE id = '${p.id}'`)).toMatch(/constraint failed/i);
  });
});
