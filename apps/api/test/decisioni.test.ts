/*
 * Decisioni condivise (doc 19, blocco 2 bis; mockup Del0–Del12): cancellare senza sbagli e senza colpi di mano.
 * Ogni prova guarda lo stato salvato nel database, non solo il codice di risposta.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INFORMATIVA_ASSISTITO, OpzioniPasskey, Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, codiceConferma, dopoGiorni, entraConConsensi, nuovoBanco, ORIGINE, type Banco, type Utente } from './aiuti';
import { crea, firma } from './autenticatore';

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });
afterEach(() => vi.unstubAllGlobals());

type C = ReturnType<typeof client>;
const GIORNO = 86_400_000;
const stato = (id: string) => (b.sqlite.prepare('SELECT stato FROM richieste_gestione WHERE id = ?').get(id) as { stato: string }).stato;
const esiste = (id: string) => Boolean(b.sqlite.prepare('SELECT 1 FROM persone WHERE id = ?').get(id));
const ruolo = (spazio: string, utente: string) => (b.sqlite.prepare('SELECT ruolo FROM membri WHERE spazio_id = ? AND utente_id = ?').get(spazio, utente) as { ruolo: string } | undefined)?.ruolo;

/** Responsabile da `giorni` giorni (la data si sposta indietro nel database). */
function responsabileDa(spazio: string, u: Utente, giorni: number) {
  b.sqlite.prepare("UPDATE membri SET ruolo = 'titolare', titolare_dal = ? WHERE spazio_id = ? AND utente_id = ?").run(new Date(Date.now() - giorni * GIORNO).toISOString(), spazio, u.io.id);
}

/** Anna responsabile della famiglia con Mario (attivo, con un documento); Luca e Giulia membri. */
async function famiglia() {
  const anna = await entraConConsensi(b, 'anna@esempio.it');
  const ca = client(b, anna.cookie);
  await ca.patch('/api/auth/io', { nome: 'Anna' });
  const fam = Spazio.parse(await (await ca.post('/api/spazi', { nome: 'Famiglia Rossi' })).json());
  const mario = Persona.parse(await (await ca.post(`/api/spazi/${fam.id}/persone`, {
    nome: 'Mario', cognome: 'Rossi', nato: '1950-03-12', senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute,
  })).json());
  const spazio = { id: mario.spazio_id };   // la lista di chi vede la scheda di Mario
  await ca.carica(`/api/persone/${mario.id}/documenti?nome=referto.pdf`, new TextEncoder().encode('%PDF-1.4 x'));
  const membro = async (email: string) => {
    const u = await entraConConsensi(b, email);
    b.sqlite.prepare("INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto) VALUES (?, ?, 'caregiver', ?)").run(spazio.id, u.io.id, new Date(Date.now() - 60 * GIORNO).toISOString());
    return { u, c: client(b, u.cookie) };
  };
  const luca = await membro('luca@esempio.it');
  const giulia = await membro('giulia@esempio.it');
  return { anna, ca, spazio, mario, luca, giulia };
}

describe('eliminare una scheda con altri responsabili', () => {
  it('serve la conferma di un altro (non di chi chiede, non di un responsabile nuovo), poi 7 giorni', async () => {
    const { anna, ca, spazio, mario, luca, giulia } = await famiglia();
    responsabileDa(spazio.id, luca.u, 90);
    responsabileDa(spazio.id, giulia.u, 2);
    const prima = b.posta.length;
    const r = await ca.del(`/api/persone/${mario.id}`, { prova: await codiceConferma(b, ca) });
    expect(r.status).toBe(202);
    const rq = (await r.json()) as { id: string; stato: string };
    expect(rq.stato).toBe('attesa_conferma');
    /* avvisati i due responsabili, senza nomi né dati */
    const avvisi = b.posta.slice(prima + 1);
    expect(avvisi.map((m) => m.a).sort()).toEqual(['giulia@esempio.it', 'luca@esempio.it']);
    expect(avvisi.map((m) => m.oggetto + m.testo).join(' ')).not.toMatch(/Mario|Rossi|Anna|referto/);

    /* chi ha chiesto non conferma da sé; Giulia è responsabile da 2 giorni */
    expect((await ca.post(`/api/richieste-gestione/${rq.id}/conferma`, { prova: await codiceConferma(b, ca) })).status).toBe(403);
    const g = await giulia.c.post(`/api/richieste-gestione/${rq.id}/conferma`, { prova: await codiceConferma(b, giulia.c) });
    expect(g.status).toBe(403);
    expect(((await g.json()) as { errore: string }).errore).toMatch(/meno di 7 giorni/);
    const vista = ((await (await giulia.c.get('/api/richieste-gestione')).json()) as { id: string; posso_confermare: boolean; perche_no: string; posso_fermare: boolean }[])[0]!;
    expect(vista).toMatchObject({ id: rq.id, posso_confermare: false, posso_fermare: true });
    expect(vista.perche_no).toMatch(/meno di 7 giorni/);
    expect(stato(rq.id)).toBe('attesa_conferma');

    /* senza conferma non succede niente, nemmeno dopo 8 giorni */
    await dopoGiorni(b, 8);
    expect(esiste(mario.id)).toBe(true);
    /* Luca conferma: partono i 7 giorni */
    expect((await luca.c.post(`/api/richieste-gestione/${rq.id}/conferma`, {})).status).toBe(403);   // senza codice no
    expect((await luca.c.post(`/api/richieste-gestione/${rq.id}/conferma`, { prova: await codiceConferma(b, luca.c) })).status).toBe(200);
    expect(stato(rq.id)).toBe('in_attesa');
    expect(b.sqlite.prepare('SELECT confermato_da FROM richieste_gestione WHERE id = ?').get(rq.id)).toEqual({ confermato_da: luca.u.io.id });
    await dopoGiorni(b, 6);
    expect(esiste(mario.id)).toBe(true);
    await dopoGiorni(b, 8);
    expect(esiste(mario.id)).toBe(false);
    expect(stato(rq.id)).toBe('eseguita');
    expect(b.file.size).toBe(0);
    expect(anna.io.id).toBeTruthy();
  });

  it('ogni responsabile può fermarla nei 7 giorni; chi l’ha chiesta la annulla', async () => {
    const { ca, spazio, mario, luca, giulia } = await famiglia();
    responsabileDa(spazio.id, luca.u, 90);
    responsabileDa(spazio.id, giulia.u, 1);
    const rq = (await (await ca.del(`/api/persone/${mario.id}`, { prova: await codiceConferma(b, ca) })).json()) as { id: string };
    await luca.c.post(`/api/richieste-gestione/${rq.id}/conferma`, { prova: await codiceConferma(b, luca.c) });
    /* anche un responsabile nuovo può fermare; chi chiede no (annulla) */
    expect((await ca.post(`/api/richieste-gestione/${rq.id}/ferma`)).status).toBe(409);
    expect((await giulia.c.post(`/api/richieste-gestione/${rq.id}/ferma`)).status).toBe(200);
    expect(stato(rq.id)).toBe('fermata');
    await dopoGiorni(b, 8);
    expect(esiste(mario.id)).toBe(true);
    /* di nuovo: questa volta Anna annulla da sé */
    const rq2 = (await (await ca.del(`/api/persone/${mario.id}`, { prova: await codiceConferma(b, ca) })).json()) as { id: string };
    expect((await luca.c.post(`/api/richieste-gestione/${rq2.id}/annulla`)).status).toBe(403);
    expect((await ca.post(`/api/richieste-gestione/${rq2.id}/annulla`)).status).toBe(200);
    expect(stato(rq2.id)).toBe('annullata');
  });

  it('senza conferma entro 30 giorni scade senza fare niente; una sola richiesta aperta per scheda', async () => {
    const { ca, spazio, mario, luca } = await famiglia();
    responsabileDa(spazio.id, luca.u, 90);
    const rq = (await (await ca.del(`/api/persone/${mario.id}`, { prova: await codiceConferma(b, ca) })).json()) as { id: string };
    expect((await ca.del(`/api/persone/${mario.id}`, { prova: await codiceConferma(b, ca) })).status).toBe(409);
    await dopoGiorni(b, 31);
    expect(stato(rq.id)).toBe('scaduta');
    expect(esiste(mario.id)).toBe(true);
    expect((await luca.c.post(`/api/richieste-gestione/${rq.id}/conferma`, { prova: await codiceConferma(b, luca.c) })).status).toBe(409);
  });

  it('il database rifiuta una conferma di chi ha chiesto, anche scritta a mano', () => {
    b.sqlite.exec("INSERT INTO utenti(id,email,creato) VALUES ('ux','x@x.it','2026-12-01T00:00:00Z')");
    expect(() => b.sqlite.exec(`INSERT INTO richieste_gestione (id, tipo, spazio_id, persona_id, richiesto_da, creato, serve_conferma, confermato_da, confermato, esegui_dopo, scade, stato)
      VALUES ('r1','elimina_persona','s','p','ux','2026-12-14T10:00:00Z',1,'ux','2026-12-14T11:00:00Z','2026-12-21T11:00:00Z','2027-01-13T10:00:00Z','in_attesa')`)).toThrow(/constraint failed/);
  });
});

describe('ruoli dei responsabili', () => {
  it('declassare o togliere un altro responsabile è una richiesta; uscire da sé resta immediato', async () => {
    const { ca, spazio, luca, giulia } = await famiglia();
    responsabileDa(spazio.id, luca.u, 90);
    const r = await ca.patch(`/api/spazi/${spazio.id}/membri/${luca.u.io.id}`, { ruolo: 'lettore', prova: await codiceConferma(b, ca) });
    expect(r.status).toBe(202);
    expect(ruolo(spazio.id, luca.u.io.id)).toBe('titolare');
    /* con una richiesta aperta i ruoli non si toccano (niente nuovi responsabili complici) */
    expect((await ca.patch(`/api/spazi/${spazio.id}/membri/${giulia.u.io.id}`, { ruolo: 'titolare' })).status).toBe(409);
    expect((await ca.del(`/api/spazi/${spazio.id}/membri/${luca.u.io.id}`)).status).toBe(409);
    /* Luca non è d'accordo: la ferma */
    const id = ((await r.json()) as { id: string }).id;
    expect((await luca.c.post(`/api/richieste-gestione/${id}/ferma`)).status).toBe(200);
    await dopoGiorni(b, 8);
    expect(ruolo(spazio.id, luca.u.io.id)).toBe('titolare');
    /* uscire da sé: subito */
    expect((await luca.c.del(`/api/spazi/${spazio.id}/membri/${luca.u.io.id}`)).status).toBe(200);
    expect(ruolo(spazio.id, luca.u.io.id)).toBeUndefined();
  });

  it('togliere un responsabile confermato da un terzo avviene dopo 7 giorni; un nuovo responsabile è segnato e annunciato', async () => {
    const { ca, spazio, luca, giulia } = await famiglia();
    const prima = b.posta.length;
    expect((await ca.patch(`/api/spazi/${spazio.id}/membri/${giulia.u.io.id}`, { ruolo: 'titolare' })).status).toBe(200);
    const dal = (b.sqlite.prepare('SELECT titolare_dal FROM membri WHERE spazio_id = ? AND utente_id = ?').get(spazio.id, giulia.u.io.id) as { titolare_dal: string }).titolare_dal;
    expect(Date.now() - Date.parse(dal)).toBeLessThan(60_000);
    expect(b.posta.slice(prima).map((m) => m.oggetto)).toContain('Ti hanno dato accesso a una scheda su Quadro Clinico');
    responsabileDa(spazio.id, luca.u, 90);
    responsabileDa(spazio.id, giulia.u, 30);
    const rq = (await (await ca.del(`/api/spazi/${spazio.id}/membri/${luca.u.io.id}`, { prova: await codiceConferma(b, ca) })).json()) as { id: string };
    expect((await giulia.c.post(`/api/richieste-gestione/${rq.id}/conferma`, { prova: await codiceConferma(b, giulia.c) })).status).toBe(200);
    await dopoGiorni(b, 8);
    expect(ruolo(spazio.id, luca.u.io.id)).toBeUndefined();
  });

  it('cambiare famiglia a una scheda è solo un’etichetta: subito, e chi la vede resta lo stesso', async () => {
    const { ca, spazio, mario, luca } = await famiglia();
    responsabileDa(spazio.id, luca.u, 90);
    const mio = (await (await ca.post('/api/famiglie', { nome: 'Solo mio' })).json()) as { id: string };
    expect((await ca.put(`/api/persone/${mario.id}/famiglie`, { famiglie: [mio.id] })).status).toBe(200);
    expect(ruolo(spazio.id, luca.u.io.id)).toBe('titolare');
    expect((await luca.c.get(`/api/persone/${mario.id}`)).status).toBe(200);
  });
});

describe('confermare chi sei', () => {
  it('chi ha una passkey non può usare il codice email; con la passkey sì', async () => {
    const { ca, mario } = await famiglia();
    type Op = { challenge: string; rp: { id: string }; user: { id: string }; rpId: string };
    const { sfida, opzioni } = OpzioniPasskey.parse(await (await ca.post('/api/auth/passkey/registra/opzioni')).json());
    const { cred, risposta } = await crea(opzioni as unknown as Op, ORIGINE);
    expect((await ca.post('/api/auth/passkey/registra', { sfida, risposta })).status).toBe(201);
    const o = (await (await ca.post('/api/auth/conferma/opzioni', {})).json()) as { modo: string; sfida: string; opzioni: Op };
    expect(o.modo).toBe('passkey');
    /* un codice (anche giusto per formato) non basta */
    expect((await ca.del(`/api/persone/${mario.id}`, { prova: { codice: '123456' } })).status).toBe(403);
    const ok = await ca.del(`/api/persone/${mario.id}`, { prova: { sfida: o.sfida, risposta: await firma(cred, o.opzioni, ORIGINE) } });
    expect(ok.status).toBe(202);
  });
});

describe('la persona assistita chiede lei', () => {
  it('con il codice alla sua email del consenso la scheda si elimina subito; nessuno può fermarlo', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const ca = client(b, anna.cookie);
    const p = Persona.parse(await (await ca.post('/api/persone', { nome: 'Mario', cognome: 'Rossi', nato: '1950-03-12', senza_cf: true, base_giuridica: 'consenso_interessato',
      versione_documento: VERSIONI_DOCUMENTI.dati_salute, bozza: true })).json());
    await ca.post(`/api/persone/${p.id}/consenso/codice`, { versione: INFORMATIVA_ASSISTITO.versione, autorizzati: [{ utente_id: anna.io.id, ruolo: 'titolare' }], firmatario: 'persona', email: 'mario@esempio.it' });
    const cod = /(\d{6})/.exec(b.posta.at(-1)!.testo)![1]!;
    expect((await ca.post(`/api/persone/${p.id}/consenso/conferma`, { email: 'mario@esempio.it', codice: cod })).status).toBe(201);
    /* c'è anche una richiesta aperta di Anna: non cambia niente */
    await ca.del(`/api/persone/${p.id}`, { prova: await codiceConferma(b, ca) });
    const pubblico = client(b);
    /* un'email che non c'entra: stessa risposta, nessuna email partita */
    const n = b.posta.length;
    expect(await (await pubblico.post('/api/assistito/cancella/codice', { email: 'nessuno@esempio.it' })).json()).toEqual({ ok: true });
    expect(b.posta.length).toBe(n);
    expect(await (await pubblico.post('/api/assistito/cancella/codice', { email: 'Mario@Esempio.it' })).json()).toEqual({ ok: true });
    const mail = b.posta.at(-1)!;
    expect(mail.a).toBe('mario@esempio.it');
    const codice = /(\d{6})/.exec(mail.testo)![1]!;
    expect((await pubblico.post('/api/assistito/cancella', { email: 'mario@esempio.it', codice: codice === '000000' ? '111111' : '000000' })).status).toBe(400);
    const r = await pubblico.post('/api/assistito/cancella', { email: 'mario@esempio.it', codice });
    expect(await r.json()).toEqual({ eliminate: 1 });
    expect(esiste(p.id)).toBe(false);
    expect(b.posta.some((m) => m.a === 'anna@esempio.it' && /ha chiesto, con il codice/.test(m.testo))).toBe(true);
    expect(b.posta.filter((m) => m.a === 'anna@esempio.it').map((m) => m.testo).join(' ')).not.toMatch(/Mario|Rossi/);
  });
});

describe('cancellare l’account', () => {
  it('7 giorni per ripensarci: si annulla e resta tutto', async () => {
    const { ca, mario, anna } = await famiglia();
    const { codice } = await codiceConferma(b, ca);
    expect((await ca.post('/api/auth/cancella', { prova: { codice } })).status).toBe(202);
    /* Luca e Giulia sono nella famiglia che si chiuderebbe: avvisati */
    expect(b.posta.filter((m) => m.oggetto === 'Una scheda su Quadro Clinico sta per essere eliminata').map((m) => m.a).sort()).toEqual(['giulia@esempio.it', 'luca@esempio.it']);
    expect((await ca.post('/api/auth/cancella/annulla')).status).toBe(200);
    await dopoGiorni(b, 8);
    expect(esiste(mario.id)).toBe(true);
    expect((b.sqlite.prepare('SELECT stato FROM utenti WHERE id = ?').get(anna.io.id) as { stato: string }).stato).toBe('attivo');
  });
});

export type { C };
