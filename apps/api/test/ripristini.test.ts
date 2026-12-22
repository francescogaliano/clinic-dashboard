/* Ripristino di una sola scheda (0057): copia del giorno → foto della scheda (lo script) → caricata dal pannello (solo
   conteggi) → l'utente vede cosa cambia e conferma → la scheda torna com'era, il resto nel cestino, le altre intatte. */
import { generateKeyPairSync } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copiaDatabase } from '../src/copie';
import { TABELLE_FOTO, FIGLIE_FOTO } from '../src/ripristini';
import { client, entraConConsensi, nuovoBanco, r2Locale, type Banco } from './aiuti';
// @ts-expect-error script .mjs senza tipi
import { decifra } from '../../../scripts/leggi-copia.mjs';
// @ts-expect-error script .mjs senza tipi
import { TABELLE_FOTO as TF_SCRIPT, FIGLIE_FOTO as FF_SCRIPT, fotoDaCopia } from '../../../scripts/ripristina-scheda.mjs';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const CHIAVE = 'emergenza-di-prova-lunga-abbastanza-1234';
const ieri = new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
type C = ReturnType<typeof client>;
let b: Banco, copie: ReturnType<typeof r2Locale>, anna: C, admin: C, ada: string, leo: string;

beforeEach(async () => {
  b = nuovoBanco(); copie = r2Locale(); b.env.COPIE = copie.r2; b.env.BACKUP_CHIAVE_PUBBLICA = publicKey;
  b.env.AMMINISTRATORI = 'admin@esempio.it'; b.env.CHIAVE_EMERGENZA_PANNELLO = CHIAVE;
  anna = client(b, (await entraConConsensi(b, 'anna@esempio.it')).cookie);
  await anna.post('/api/famiglia-di-prova', {});
  b.sqlite.exec('UPDATE spazi SET prova = 0');
  ada = (b.sqlite.prepare("SELECT id FROM persone WHERE nome = 'Ada'").get() as { id: string }).id;
  leo = (b.sqlite.prepare("SELECT id FROM persone WHERE nome = 'Leo'").get() as { id: string }).id;
  admin = client(b, (await entraConConsensi(b, 'admin@esempio.it')).cookie);
  expect((await admin.post('/api/pannello/apri', { emergenza: CHIAVE })).status).toBe(200);
});
afterEach(() => vi.unstubAllGlobals());

/** La copia del giorno, decifrata come fa lo script sul computer di chi amministra. */
async function dumpDiOggi() {
  const k = await copiaDatabase(b.env);
  return JSON.parse(new TextDecoder().decode(await decifra(privateKey, copie.oggetti.get(k!)!.byte))) as object;
}
const firmaScheda = (p: string) => JSON.stringify(['eventi', 'farmaci', 'scadenze', 'misure', 'problemi'].map((t) => b.sqlite.prepare(`SELECT * FROM ${t} WHERE persona_id = ? ORDER BY id`).all(p)));

describe('ripristino di una sola scheda', () => {
  it('lo script e il server prendono le stesse tabelle', () => {
    expect(TF_SCRIPT).toEqual([...TABELLE_FOTO]);
    expect(FF_SCRIPT).toEqual(FIGLIE_FOTO);
  });

  it('dalla richiesta alla conferma: la scheda torna com’era, il resto nel cestino, le altre schede intatte', async () => {
    const dump = await dumpDiOggi();
    const prima = firmaScheda(ada), leoPrima = firmaScheda(leo);
    /* dopo la copia: un passo tolto, uno aggiunto, un titolo cambiato */
    const [e1, e2] = b.sqlite.prepare("SELECT id FROM eventi WHERE persona_id = ? AND tipo = 'visita' ORDER BY data LIMIT 2").all(ada) as { id: string }[];
    expect((await anna.del(`/api/eventi/${e1!.id}`)).status).toBeLessThan(300);
    await anna.patch(`/api/eventi/${e2!.id}`, { tit: 'Titolo cambiato per sbaglio' });
    await anna.post(`/api/persone/${ada}/eventi`, { tipo: 'nota', tit: 'Aggiunta dopo la copia', data: new Date().toISOString().slice(0, 10) });
    expect(firmaScheda(ada)).not.toBe(prima);

    /* 1. l'utente chiede */
    expect((await anna.post(`/api/persone/${ada}/ripristino`, { giorno: '2000-01-01', motivo: 'ho cancellato per sbaglio' })).status).toBe(400);
    const rq = await anna.post(`/api/persone/${ada}/ripristino`, { giorno: ieri, motivo: 'ho cancellato per sbaglio una visita' });
    expect(rq.status, await rq.clone().text()).toBe(201);
    const { id } = (await rq.json()) as { id: string };
    expect((await anna.post(`/api/persone/${ada}/ripristino`, { giorno: ieri, motivo: 'di nuovo' })).status).toBe(409);
    expect(b.posta.some((m) => m.oggetto.endsWith('richiesta di ripristino') && !m.testo.includes('Ada'))).toBe(true);

    /* 2. il pannello: email mascherata e il comando; il file dello script; solo conteggi */
    const lista = (await (await admin.get('/api/pannello/ripristini')).json()) as { id: string; chi: string; comando: string }[];
    expect(lista[0]).toMatchObject({ id, chi: 'anna@…' });
    expect(lista[0]!.comando).toContain(`--persona ${ada} --giorno ${ieri}`);
    const foto = fotoDaCopia(dump, { richiesta: id, persona: ada, giorno: ieri });
    const sbagliata = fotoDaCopia(dump, { richiesta: id, persona: leo, giorno: ieri });
    expect((await admin.post(`/api/pannello/ripristini/${id}/foto`, sbagliata)).status).toBe(400);
    const mista = { ...foto, tabelle: { ...foto.tabelle, eventi: [...foto.tabelle.eventi, ...sbagliata.tabelle.eventi] } };
    expect((await admin.post(`/api/pannello/ripristini/${id}/foto`, mista)).status).toBe(400);
    /* i nomi di colonna finiscono nell'SQL: solo quelli veri; e un id di un'altra scheda non passa nemmeno se dice di essere di questa */
    const conCol = { ...foto, tabelle: { ...foto.tabelle, eventi: foto.tabelle.eventi.map((x: object) => ({ ...x, 'tit" = 1 --': 'x' })) } };
    expect((await admin.post(`/api/pannello/ripristini/${id}/foto`, conCol)).status).toBe(400);
    const rubata = { ...foto, tabelle: { ...foto.tabelle, eventi: [...foto.tabelle.eventi, { ...sbagliata.tabelle.eventi[0], persona_id: ada }] } };
    expect((await admin.post(`/api/pannello/ripristini/${id}/foto`, rubata)).status).toBe(400);
    const up = await admin.post(`/api/pannello/ripristini/${id}/foto`, foto);
    expect(up.status, await up.clone().text()).toBe(200);
    const { riepilogo } = (await up.json()) as { riepilogo: { torna: Record<string, number>; sparisce: Record<string, number>; cambia: Record<string, number> } };
    expect(riepilogo.torna.eventi).toBe(1);
    expect(riepilogo.sparisce.eventi).toBe(1);
    expect(riepilogo.cambia.eventi).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(riepilogo)).not.toContain('Titolo');
    expect(b.posta.some((m) => m.a === 'anna@esempio.it' && m.oggetto.includes('pronto'))).toBe(true);

    /* 3. l'utente vede i titoli e conferma */
    const vr = await anna.get(`/api/persone/${ada}/ripristino`); const vt = await vr.text(); expect(vr.status, vt).toBe(200);
    const v = JSON.parse(vt) as { ripristino: { stato: string; impronta: string; sparisce: { titolo: string }[] } };
    expect(v.ripristino.stato).toBe('pronto');
    expect(v.ripristino.sparisce.map((x) => x.titolo).join()).toContain('Aggiunta dopo la copia');
    /* si conferma ciò che si è visto */
    expect((await anna.post(`/api/ripristini/${id}/conferma`, {})).status).toBe(409);
    expect((await anna.post(`/api/ripristini/${id}/conferma`, { impronta: 'altra' })).status).toBe(409);
    const ok = await anna.post(`/api/ripristini/${id}/conferma`, { impronta: v.ripristino.impronta });
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect(firmaScheda(ada)).toBe(prima);
    expect(firmaScheda(leo)).toBe(leoPrima);
    expect(b.sqlite.prepare("SELECT count(*) AS n FROM cestino WHERE titolo LIKE '%prima del ripristino%'").get()).toMatchObject({ n: expect.any(Number) });
    expect((b.sqlite.prepare("SELECT count(*) AS n FROM cestino WHERE titolo LIKE '%prima del ripristino%'").get() as { n: number }).n).toBeGreaterThanOrEqual(2);
    expect(b.sqlite.prepare('SELECT stato, foto_chiave FROM ripristini WHERE id = ?').get(id)).toEqual({ stato: 'fatto', foto_chiave: null });
  });

  it('annullare toglie la foto; chi ha la sola lettura non chiede; chi non amministra non vede i ripristini', async () => {
    const dump = await dumpDiOggi();
    const { id } = (await (await anna.post(`/api/persone/${ada}/ripristino`, { giorno: ieri, motivo: 'prova prova' })).json()) as { id: string };
    await admin.post(`/api/pannello/ripristini/${id}/foto`, fotoDaCopia(dump, { richiesta: id, persona: ada, giorno: ieri }));
    expect((await anna.post(`/api/ripristini/${id}/annulla`, {})).status).toBe(200);
    expect(b.sqlite.prepare('SELECT stato, foto_chiave FROM ripristini WHERE id = ?').get(id)).toEqual({ stato: 'annullato', foto_chiave: null });
    expect((await anna.post(`/api/ripristini/${id}/conferma`, {})).status).toBe(404);
    const carla = await entraConConsensi(b, 'carla@esempio.it');
    const spazio = (b.sqlite.prepare('SELECT spazio_id AS s FROM persone WHERE id = ?').get(ada) as { s: string }).s;
    b.sqlite.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, solo_emergenze, aggiunto, aggiunto_da) VALUES (?, ?, 'lettore', 0, ?, NULL)").run(spazio, carla.io.id, new Date().toISOString());
    const c = client(b, carla.cookie);
    expect((await c.post(`/api/persone/${ada}/ripristino`, { giorno: ieri, motivo: 'prova prova' })).status).toBe(403);
    expect((await c.get('/api/pannello/ripristini')).status).toBe(404);
  });

  it('i vincoli del database tengono', () => {
    const p = (sql: string) => { try { b.sqlite.exec(sql); return 'ok'; } catch (e) { return String(e); } };
    expect(p(`INSERT INTO ripristini (id, persona_id, chiesto, giorno, motivo, stato) VALUES ('r', '${ada}', 'x', '2026-12-01', 'motivo', 'pronto')`)).toMatch(/constraint failed/);
    expect(p(`INSERT INTO ripristini (id, persona_id, chiesto, giorno, motivo, stato, preparato, foto_chiave) VALUES ('r', '${ada}', 'x', '2026-12-01', 'motivo', 'pronto', 'x', 'altro.json')`)).toMatch(/constraint failed/);
  });
});
