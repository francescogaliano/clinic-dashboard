/*
 * Schede sospese (Termini §4.5; mockup Sos0-Sos4): l'amministratore trova la scheda dal codice fiscale senza vederne
 * i dati, la sospende; la famiglia non apre, non scrive, non scarica; nulla si cancella; si riattiva o si cancella
 * solo con il riferimento di una richiesta.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { apriPannello, client, dopoGiorni, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });
const conta = (t: string, dove = '1') => (b.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${dove}`).get() as { n: number }).n;
const CF = 'RSSMRA50C12H501Z';

async function prepara() {
  const anna = await entraConConsensi(b, 'anna@esempio.it');
  const c = client(b, anna.cookie);
  const spazio = Spazio.parse(await (await c.post('/api/spazi', { nome: 'Famiglia Rossi' })).json());
  const p = Persona.parse(await (await c.post(`/api/spazi/${spazio.id}/persone`, {
    nome: 'Mario', cognome: 'Rossi', nato: '1950-03-12', senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute,
  })).json());
  b.sqlite.prepare('UPDATE persone SET codice_fiscale = ? WHERE id = ?').run(CF, p.id);
  const ev = (await (await c.post(`/api/persone/${p.id}/eventi`, { tipo: 'visita', data: '2026-11-01', tit: 'Visita' })).json()) as { id: string };
  const adm = client(b, (await entraConConsensi(b, 'admin@esempio.it')).cookie);
  await apriPannello(b, adm);
  return { c, p, ev, adm, spazio };
}

describe('sospendere una scheda', () => {
  it('solo l’amministratore; la ricerca dal codice fiscale non mostra nome né dati', async () => {
    const { c, p, adm } = await prepara();
    expect((await c.post('/api/amministrazione/schede/cerca', { codice_fiscale: CF })).status).toBe(404);
    expect((await c.get('/api/amministrazione/sospensioni')).status).toBe(404);
    const r = await adm.post('/api/amministrazione/schede/cerca', { codice_fiscale: ' rssmra50c12h501z ' });
    const trovate = (await r.json()) as Record<string, unknown>[];
    expect(trovate).toHaveLength(1);
    expect(trovate[0]!.persona_id).toBe(p.id);
    expect(trovate[0]!.responsabili).toBe(1);
    expect(JSON.stringify(trovate)).not.toMatch(/Mario|Rossi|Visita/);
    expect(conta('registro_accessi', "risorsa = 'amministrazione/schede'")).toBe(1);
  });

  it('sospesa: la famiglia non apre, non scrive, non scarica, ma la vede nell’elenco; nulla si cancella; avviso senza nome', async () => {
    const { c, p, ev, adm } = await prepara();
    const senza = await adm.post('/api/amministrazione/sospensioni', { persona_id: p.id, motivo: 'consenso_negato', riferimento: '' });
    expect(senza.status).toBe(400);
    const s = (await (await adm.post('/api/amministrazione/sospensioni', { persona_id: p.id, motivo: 'consenso_negato', riferimento: 'email del 14/12' })).json()) as { id: string };
    expect((await adm.post('/api/amministrazione/sospensioni', { persona_id: p.id, motivo: 'conflitto', riferimento: 'altra' })).status).toBe(409);
    const avviso = b.posta.find((x) => x.a === 'anna@esempio.it' && x.oggetto === 'Una scheda che segui è stata sospesa');
    expect(avviso).toBeTruthy();
    expect(avviso!.testo).not.toMatch(/Mario|Rossi|permesso/);

    const P = `/api/persone/${p.id}`;
    for (const r of [await c.get(P), await c.get(`${P}/eventi`), await c.post(`${P}/eventi`, { tipo: 'visita', data: '2026-11-02', tit: 'X' }),
      await c.get(`${P}/esporta`), await c.get(`${P}/registro`), await c.del(`/api/eventi/${ev.id}`), await c.get(`${P}/cestino`)]) {
      expect(r.status).toBe(423);
    }
    const corpo = (await (await c.get(P)).json()) as { sospesa: { motivo: string } };
    expect(corpo.sospesa.motivo).toBe('consenso_negato');
    const elenco = (await (await c.get('/api/persone')).json()) as { id: string; nome: string; sospesa?: { motivo: string } }[];
    expect(elenco.find((x) => x.id === p.id)).toMatchObject({ nome: 'Mario', sospesa: { motivo: 'consenso_negato' } });
    expect(conta('eventi', `persona_id = '${p.id}'`)).toBe(1);

    /* riattivata: tutto torna, avviso */
    expect((await adm.post(`/api/amministrazione/sospensioni/${s.id}/riattiva`, {})).status).toBe(200);
    expect((await c.get(`${P}/eventi`)).status).toBe(200);
    expect(b.posta.some((x) => x.oggetto === 'Una scheda che segui è di nuovo disponibile')).toBe(true);
    expect((await (await c.get('/api/persone')).json() as { sospesa?: unknown }[])[0]!.sospesa).toBeUndefined();
  });

  it('il cestino e le richieste si fermano mentre è sospesa', async () => {
    const { c, p, ev, adm } = await prepara();
    expect((await c.del(`/api/eventi/${ev.id}`)).status).toBe(200);
    await adm.post('/api/amministrazione/sospensioni', { persona_id: p.id, motivo: 'conflitto', riferimento: 'email del 14/12' });
    await dopoGiorni(b, 31);
    expect(conta('cestino', `persona_id = '${p.id}'`)).toBe(1);
  });

  it('cancellare solo con il riferimento della richiesta: la scheda sparisce, la sospensione resta come prova', async () => {
    const { p, adm } = await prepara();
    const s = (await (await adm.post('/api/amministrazione/sospensioni', { persona_id: p.id, motivo: 'consenso_negato', riferimento: 'email del 14/12' })).json()) as { id: string };
    expect((await adm.post(`/api/amministrazione/sospensioni/${s.id}/cancella`, {})).status).toBe(400);
    expect((await adm.post(`/api/amministrazione/sospensioni/${s.id}/cancella`, { riferimento: 'Modulo C firmato, 15/12' })).status).toBe(200);
    expect(conta('persone', `id = '${p.id}'`)).toBe(0);
    expect(conta('eventi', `persona_id = '${p.id}'`)).toBe(0);
    expect(b.sqlite.prepare('SELECT esito, riferimento_chiusura AS r FROM sospensioni WHERE id = ?').get(s.id)).toEqual({ esito: 'cancellata', r: 'Modulo C firmato, 15/12' });
  });
});

describe('controllo di Bedrock (doc 26)', () => {
  it('solo per gli amministratori e mai in produzione; senza chiave lo dice', async () => {
    const fr = await entraConConsensi(b, 'francesco@esempio.it');
    const altri = await entraConConsensi(b, 'anna@esempio.it');
    b.env.AMMINISTRATORI = 'francesco@esempio.it';
    expect((await client(b, altri.cookie).get('/api/amministrazione/bedrock/controllo')).status).toBe(404);
    await apriPannello(b, client(b, fr.cookie));
    expect((await client(b, fr.cookie).get('/api/amministrazione/bedrock/controllo')).status).toBe(409);
    expect((await client(b, altri.cookie).post('/api/amministrazione/bedrock/conservazione-zero', {})).status).toBe(404);
    expect((await client(b, fr.cookie).post('/api/amministrazione/bedrock/conservazione-zero', {})).status).toBe(409);
    expect((await client(b, altri.cookie).get('/api/amministrazione/bedrock/prova-lettura')).status).toBe(404);
    expect((await client(b, fr.cookie).get('/api/amministrazione/bedrock/prova-lettura')).status).toBe(409);
    const prima = b.env.AMBIENTE; b.env.AMBIENTE = 'prod';
    expect((await client(b, fr.cookie).get('/api/amministrazione/bedrock/controllo')).status).toBe(404);
    b.env.AMBIENTE = prima;
  });
});
