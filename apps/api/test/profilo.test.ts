import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Area, InvitoCreato, Persona, Profilo, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, codiceConferma, dopoGiorni, entraConConsensi, nuovoBanco, type Banco } from './aiuti';

let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function prepara(email = 'anna@esempio.it') {
  const u = await entraConConsensi(b, email);
  const c = client(b, u.cookie);
  const spazio = Spazio.parse(await (await c.post('/api/spazi', { nome: 'Famiglia Bianchi' })).json());
  const persona = Persona.parse(await (await c.post(`/api/spazi/${spazio.id}/persone`, {
    nome: 'Giulio', cognome: 'Bianchi', nato: '1950-03-12', senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute,
  })).json());
  return { c, spazio, persona };
}

describe('profilo della persona', () => {
  it('si legge con i campi vuoti e si modifica solo cio\' che si invia', async () => {
    const { c, persona } = await prepara();
    const p0 = Profilo.parse(await (await c.get(`/api/persone/${persona.id}/profilo`)).json());
    expect(p0).toMatchObject({ nome: 'Giulio', cognome: 'Bianchi', nato: '1950-03-12', riassunto: '', emergenza: [] });
    const r = await c.patch(`/api/persone/${persona.id}/profilo`, { riassunto: 'Pressione in cura.', codice_fiscale: 'bncglu50c12f205r', emergenza: [{ nome: 'Anna', tel: '000' }] });
    expect(r.status).toBe(200);
    const p1 = Profilo.parse(await r.json());
    expect(p1).toEqual({ ...p0, riassunto: 'Pressione in cura.', codice_fiscale: 'BNCGLU50C12F205R', emergenza: [{ nome: 'Anna', tel: '000', tel2: '', legame: '' }], modificato: p1.modificato });
    const p2 = Profilo.parse(await (await c.patch(`/api/persone/${persona.id}/profilo`, { allergie: 'nessuna nota' })).json());
    expect(p2).toEqual({ ...p1, allergie: 'nessuna nota' });
    expect((await c.patch(`/api/persone/${persona.id}/profilo`, { codice_fiscale: 'corto' })).status).toBe(400);
    expect((await c.patch(`/api/persone/${persona.id}/profilo`, { codice_fiscale: 'BNCGLU50C12F205A' })).status).toBe(400);   // controllo sbagliato
    expect((await c.patch(`/api/persone/${persona.id}/profilo`, {})).status).toBe(400);
    expect(b.sqlite.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE azione = 'lettura' AND risorsa = ?").get(`persone/${persona.id}/profilo`)).toEqual({ n: 1 });
  });

  it('anagrafica completa: luogo di nascita, residenza e domicilio si salvano e si rileggono', async () => {
    const { c, persona } = await prepara();
    const r = await c.patch(`/api/persone/${persona.id}/profilo`, { luogo_nascita: 'Comune di prova', indirizzo: 'Via Residenza 1', domicilio: 'Via Domicilio 2' });
    expect(r.status).toBe(200);
    const riletto = Profilo.parse(await (await c.get(`/api/persone/${persona.id}/profilo`)).json());
    expect(riletto).toMatchObject({ luogo_nascita: 'Comune di prova', indirizzo: 'Via Residenza 1', domicilio: 'Via Domicilio 2' });
    // modificare il domicilio non tocca la residenza
    const p = Profilo.parse(await (await c.patch(`/api/persone/${persona.id}/profilo`, { domicilio: '' })).json());
    expect(p).toMatchObject({ indirizzo: 'Via Residenza 1', domicilio: '' });
  });

  it('le 14 aree di partenza, con colore', async () => {
    const { c, persona } = await prepara();
    const aree = Area.array().parse(await (await c.get(`/api/persone/${persona.id}/aree`)).json());
    expect(aree).toHaveLength(14);
    expect(aree[1]).toEqual({ id: 'cardio', nome: 'Cuore, Vasi e Circolazione', colore: '#ef4444', gruppo: 'corpo' });
  });

  it('un lettore legge ma non modifica; un estraneo riceve 404', async () => {
    const { c, spazio, persona } = await prepara();
    const { link } = InvitoCreato.parse(await (await c.post(`/api/spazi/${spazio.id}/inviti`, { email: 'lettore@esempio.it', ruolo: 'lettore' })).json());
    const l = client(b, (await entraConConsensi(b, 'lettore@esempio.it')).cookie);
    await l.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await l.get(`/api/persone/${persona.id}/profilo`)).status).toBe(200);
    expect((await l.patch(`/api/persone/${persona.id}/profilo`, { riassunto: 'x' })).status).toBe(403);
    const e = client(b, (await entraConConsensi(b, 'estraneo@esempio.it')).cookie);
    for (const r of [await e.get(`/api/persone/${persona.id}/profilo`), await e.get(`/api/persone/${persona.id}/aree`), await e.patch(`/api/persone/${persona.id}/profilo`, { riassunto: 'x' })]) expect(r.status).toBe(404);
  });
});

describe('aree e discipline', () => {
  it('si aggiunge un\'area con un identificativo dal nome; nome unico; colore e gruppo controllati', async () => {
    const { c, persona } = await prepara();
    const r = await c.post(`/api/persone/${persona.id}/aree`, { nome: 'Odontoiatria e Bocca', colore: '#AA3366' });
    expect(r.status).toBe(201);
    expect(Area.parse(await r.json())).toEqual({ id: 'odontoiatria_e_bocca', nome: 'Odontoiatria e Bocca', colore: '#aa3366', gruppo: 'corpo' });
    expect((await c.post(`/api/persone/${persona.id}/aree`, { nome: ' odontoiatria  e bocca ', colore: '#000000' })).status).toBe(409);
    expect((await c.post(`/api/persone/${persona.id}/aree`, { nome: 'X', colore: 'rosso' })).status).toBe(400);
    const tutte = Area.array().parse(await (await c.get(`/api/persone/${persona.id}/aree`)).json());
    expect(tutte.at(-1)!.id).toBe('odontoiatria_e_bocca');
  });

  it('si rinomina e ricolora un\'area; l\'identificativo resta, quindi i dati restano agganciati', async () => {
    const { c, persona } = await prepara();
    const r = await c.patch(`/api/persone/${persona.id}/aree/cardio`, { nome: 'Cuore', colore: '#112233' });
    expect(Area.parse(await r.json())).toEqual({ id: 'cardio', nome: 'Cuore', colore: '#112233', gruppo: 'corpo' });
    expect((await c.patch(`/api/persone/${persona.id}/aree/cardio`, { nome: 'Vista e Occhi' })).status).toBe(409);
    expect((await c.patch(`/api/persone/${persona.id}/aree/inventata`, { nome: 'Y' })).status).toBe(404);
    expect((await c.patch(`/api/persone/${persona.id}/aree/cardio`, {})).status).toBe(400);
  });

  it('discipline aggiunte per area, solo su aree della persona', async () => {
    const { c, persona } = await prepara();
    expect((await c.post(`/api/persone/${persona.id}/discipline`, { area_id: 'cardio', nome: 'Aritmologia' })).status).toBe(201);
    expect((await c.post(`/api/persone/${persona.id}/discipline`, { area_id: 'inventata', nome: 'X' })).status).toBe(400);
    expect(await (await c.get(`/api/persone/${persona.id}/discipline`)).json()).toEqual([{ area_id: 'cardio', nome: 'Aritmologia' }]);
    await c.del(`/api/persone/${persona.id}/discipline/cardio/Aritmologia`);
    expect(await (await c.get(`/api/persone/${persona.id}/discipline`)).json()).toEqual([]);
  });

  it('un lettore non tocca aree e discipline', async () => {
    const { c, spazio, persona } = await prepara();
    const { link } = InvitoCreato.parse(await (await c.post(`/api/spazi/${spazio.id}/inviti`, { email: 'lettore@esempio.it', ruolo: 'lettore' })).json());
    const l = client(b, (await entraConConsensi(b, 'lettore@esempio.it')).cookie);
    await l.post('/api/inviti/accetta', { token: link.split('#')[1] });
    for (const r of [await l.post(`/api/persone/${persona.id}/aree`, { nome: 'X', colore: '#000000' }), await l.patch(`/api/persone/${persona.id}/aree/cardio`, { nome: 'X' }),
      await l.post(`/api/persone/${persona.id}/discipline`, { area_id: 'cardio', nome: 'X' }), await l.del(`/api/persone/${persona.id}/discipline/cardio/X`)]) expect(r.status).toBe(403);
  });
});

describe('eliminare una persona', () => {
  it('solo il responsabile, confermando chi è: dopo 7 giorni spariscono dati e file, il registro resta', async () => {
    const { c, spazio, persona } = await prepara();
    const ev = (await (await c.post(`/api/persone/${persona.id}/eventi`, { data: '2026-11-01', tipo: 'esame', tit: 'Prelievo' })).json()) as { id: string };
    await c.carica(`/api/eventi/${ev.id}/allegati?nome=a.pdf`, new TextEncoder().encode('%PDF-1.7\n%%EOF\n'));
    await c.post(`/api/persone/${persona.id}/condizioni`, { nome: 'Pressione alta', area: 'cardio' });
    const { link } = InvitoCreato.parse(await (await c.post(`/api/spazi/${spazio.id}/inviti`, { email: 'caregiver@esempio.it', ruolo: 'caregiver' })).json());
    const cg = client(b, (await entraConConsensi(b, 'caregiver@esempio.it')).cookie);
    await cg.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await cg.del(`/api/persone/${persona.id}`, { conferma: "Giulio" })).status).toBe(403);
    /* una scheda con dati: il nome non basta, serve confermare chi sei (codice o passkey) */
    expect((await c.del(`/api/persone/${persona.id}`, { conferma: "giulio" })).status).toBe(403);
    const r = await c.del(`/api/persone/${persona.id}`, { prova: await codiceConferma(b, c) });
    expect(r.status).toBe(202);
    expect(await r.json()).toMatchObject({ tipo: 'elimina_persona', stato: 'in_attesa', serve_conferma: 0 });
    expect(b.file.size).toBe(1);
    expect((await dopoGiorni(b, 6)).eseguite).toBe(0);
    expect((await c.get(`/api/persone/${persona.id}/profilo`)).status).toBe(200);
    expect((await dopoGiorni(b, 8)).eseguite).toBe(1);
    expect(b.file.size).toBe(0);
    for (const t of ['persone', 'eventi', 'allegati', 'problemi', 'aree']) {
      expect(b.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()).toEqual({ n: 0 });
    }
    expect((b.sqlite.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE azione = 'eliminazione' AND risorsa = ?").get(`persone/${persona.id}`) as { n: number }).n).toBe(1);
    expect((await c.get(`/api/persone/${persona.id}/profilo`)).status).toBe(404);
  });
});
