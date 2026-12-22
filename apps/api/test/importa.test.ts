/*
 * Import dalla vecchia app. Solo dati INVENTATI (scripts/fixture-dimostrativa*.json, regola 1).
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InvitoCreato, Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, entraConConsensi, nuovoBanco, type Banco, type Utente } from './aiuti';
import { idDrive } from '../src/importa';

type Leg = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const FIXTURE: Leg = JSON.parse(readFileSync(new URL('../../../scripts/fixture-dimostrativa.json', import.meta.url), 'utf8'));
const FIXTURE_V12: Leg = JSON.parse(readFileSync(new URL('../../../scripts/fixture-dimostrativa-v12.json', import.meta.url), 'utf8'));
const copia = (): Leg => structuredClone(FIXTURE);
const PDF = new TextEncoder().encode('%PDF-1.7\n%%EOF\n');
// un .docx inventato: uno zip con la cartella word/ (bastano i primi byte per riconoscerlo)
const DOCX = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new TextEncoder().encode('....[Content_Types].xml....word/document.xml....')]);
const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new TextEncoder().encode('....foto/vacanze.jpg....')]);
const OLE = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]);

let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function prepara(u: Utente) {
  const c = client(b, u.cookie);
  const spazio = Spazio.parse(await (await c.post('/api/spazi', { nome: 'Famiglia di prova' })).json());
  const nuova = async (nome = 'Giulio') => Persona.parse(await (await c.post(`/api/spazi/${spazio.id}/persone`, {
    nome, codice_fiscale: ({ Giulio: 'BNCGLI40T10F205G', Maria: 'BNCNNA85M52F205W' } as Record<string, string>)[nome] ?? '', base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute,
  })).json());
  return { c, spazio, nuova, persona: await nuova() };
}
const errore = async (r: Response) => ((await r.json()) as { errore: string }).errore;
const conta = (t: string, personaId: string) => (b.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE persona_id = ?`).get(personaId) as { n: number }).n;
type Esito = { salvati: Record<string, number>; avvisi: string[]; file_su_drive: number };

describe('import dalla vecchia app', () => {
  it('porta tutto il profilo dimostrativo in una persona nuova, con id nuovi e riferimenti interni', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const r = await c.post(`/api/persone/${persona.id}/importa`, FIXTURE);
    expect(r.status).toBe(201);
    const esito = (await r.json()) as Esito;
    expect(esito.avvisi).toEqual([]);
    expect(esito.salvati).toMatchObject({
      eventi: FIXTURE.eventi.length, misure: FIXTURE.misure.length, analiti: FIXTURE.analiti.length, farmaci: FIXTURE.farmaci.length,
      scadenze: FIXTURE.scadenze.length, problemi: FIXTURE.problemi.length, presidi: FIXTURE.presidi.length, medici: FIXTURE.medici.length,
      pannelli: FIXTURE.pannelli.length, aree: FIXTURE.aree.length,
    });
    // dosi registrate: tutte quelle del file
    const dosi = (b.sqlite.prepare('SELECT COUNT(*) AS n FROM dosi_prese d JOIN farmaci f ON f.id = d.farmaco_id WHERE f.persona_id = ?').get(persona.id) as { n: number }).n;
    expect(dosi).toBe(Object.keys(FIXTURE.log).length);

    // nessun id della vecchia app nel database: sono stati tutti sostituiti
    const vecchi = new Set<string>([...FIXTURE.eventi, ...FIXTURE.scadenze, ...FIXTURE.farmaci, ...FIXTURE.misure, ...FIXTURE.medici].map((x: Leg) => x.id));
    for (const t of ['eventi', 'scadenze', 'farmaci', 'misure', 'medici']) {
      for (const { id } of b.sqlite.prepare(`SELECT id FROM ${t} WHERE persona_id = ?`).all(persona.id) as { id: string }[]) expect(vecchi.has(id)).toBe(false);
    }

    // i contenuti arrivano: ogni evento con data, titolo e testo, e i legami «nasce da» ritrovano il proprio evento
    const ev = b.sqlite.prepare('SELECT id, data, tit, testo, origine_id FROM eventi WHERE persona_id = ?').all(persona.id) as { id: string; data: string; tit: string; testo: string; origine_id: string | null }[];
    const chiave = (e: { data?: unknown; tit?: unknown }) => String(e.data) + "|" + String(e.tit);
    const perChiave = new Map(ev.map((e) => [chiave(e), e]));
    const vecchioPerId = new Map(FIXTURE.eventi.map((e: Leg) => [e.id, e]));
    for (const e of FIXTURE.eventi as Leg[]) {
      const nuovo = perChiave.get(chiave(e))!;
      expect(nuovo.testo).toBe(e.testo ?? '');
      const atteso = e.origineId ? perChiave.get(chiave(vecchioPerId.get(e.origineId) as Leg))!.id : null;
      expect(nuovo.origine_id).toBe(atteso);
    }
    // i valori: stessa somma e stesso numero di misure collegate a un referto
    const somma = (b.sqlite.prepare('SELECT SUM(valore) AS s, SUM(evento_id IS NOT NULL) AS conRef FROM misure WHERE persona_id = ?').get(persona.id) as { s: number; conRef: number });
    expect(somma.s).toBeCloseTo(FIXTURE.misure.reduce((t: number, m: Leg) => t + (typeof m.valore === 'number' ? m.valore : 0), 0), 6);
    expect(somma.conRef).toBe(FIXTURE.misure.filter((m: Leg) => m.eventoId).length);

    // ogni riferimento punta a dati della STESSA persona
    const fuori = b.sqlite.prepare(`
      SELECT (SELECT COUNT(*) FROM eventi e JOIN eventi o ON o.id = e.origine_id WHERE e.persona_id = ?1 AND o.persona_id <> ?1)
           + (SELECT COUNT(*) FROM misure m JOIN analiti a ON a.id = m.analita_id WHERE m.persona_id = ?1 AND a.persona_id <> ?1)
           + (SELECT COUNT(*) FROM scadenze s JOIN eventi o ON o.id = s.origine_id WHERE s.persona_id = ?1 AND o.persona_id <> ?1)
           + (SELECT COUNT(*) FROM farmaci f JOIN eventi o ON o.id = f.font_id WHERE f.persona_id = ?1 AND o.persona_id <> ?1) AS n`).get(persona.id) as { n: number };
    expect(fuori.n).toBe(0);

    // profilo aggiornato; base giuridica e consenso restano quelli della creazione
    const p = b.sqlite.prepare('SELECT nome, cognome, codice_fiscale, riassunto, base_giuridica, consenso_id FROM persone WHERE id = ?').get(persona.id) as Record<string, string>;
    expect(p).toMatchObject({ nome: FIXTURE.profilo.nome, cognome: FIXTURE.profilo.cognome, codice_fiscale: 'BNCGLI40T10F205G',   // chi è la persona l'ha già detto chi ha creato la scheda
      riassunto: FIXTURE.profilo.riassunto, base_giuridica: 'consenso_interessato' });
    expect(p.consenso_id).toBeTruthy();
    expect(conta('contatti_emergenza', persona.id)).toBe(FIXTURE.profilo.emergenza.length);

    // nel registro l'import c'e', senza contenuti clinici
    const reg = b.sqlite.prepare("SELECT dettaglio FROM registro_accessi WHERE risorsa = ?").get(`persone/${persona.id}/importa`) as { dettaglio: string };
    expect(JSON.parse(reg.dettaglio)).toEqual({ eventi: FIXTURE.eventi.length, misure: FIXTURE.misure.length, allegati: esito.salvati.allegati, avvisi: 0 });
  });

  it('lo stesso file si importa in due persone dello stesso spazio senza scontri', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, nuova } = await prepara(anna);
    const altra = await nuova('Maria');
    expect((await c.post(`/api/persone/${persona.id}/importa`, FIXTURE)).status).toBe(201);
    expect((await c.post(`/api/persone/${altra.id}/importa`, FIXTURE)).status).toBe(201);
    expect(conta('eventi', altra.id)).toBe(FIXTURE.eventi.length);
  });

  it('importa anche il formato v12 della vecchia app', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const r = await c.post(`/api/persone/${persona.id}/importa`, FIXTURE_V12);
    expect(r.status).toBe(201);
    expect(conta('misure', persona.id)).toBe(FIXTURE_V12.misure.length);
  });

  it('solo su una persona vuota: altrimenti 409 e niente cambia', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    await c.post(`/api/persone/${persona.id}/eventi`, { data: '2026-11-01', tipo: 'visita', tit: 'Visita scritta a mano' });
    const r = await c.post(`/api/persone/${persona.id}/importa`, FIXTURE);
    expect(r.status).toBe(409);
    expect(conta('eventi', persona.id)).toBe(1);
    expect(conta('aree', persona.id)).toBe(14);
  });

  it('solo il titolare importa; chi non e\' dello spazio non vede la persona', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, spazio, persona } = await prepara(anna);
    const { link } = InvitoCreato.parse(await (await c.post(`/api/spazi/${spazio.id}/inviti`, { email: 'caregiver@esempio.it', ruolo: 'caregiver' })).json());
    const cg = client(b, (await entraConConsensi(b, 'caregiver@esempio.it')).cookie);
    await cg.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await cg.post(`/api/persone/${persona.id}/importa`, FIXTURE)).status).toBe(403);
    const estraneo = client(b, (await entraConConsensi(b, 'estraneo@esempio.it')).cookie);
    expect((await estraneo.post(`/api/persone/${persona.id}/importa`, FIXTURE)).status).toBe(404);
    expect(conta('eventi', persona.id)).toBe(0);
  });

  it('un vincolo violato annulla tutto: niente scritto, aree di partenza intatte', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const f = copia();
    f.problemi[0].stato = 'peggiorato'; // stato che il database non ammette
    const r = await c.post(`/api/persone/${persona.id}/importa`, f);
    expect(r.status).toBe(422);
    expect(await errore(r)).toContain('constraint failed');
    for (const t of ['eventi', 'misure', 'farmaci', 'medici']) expect(conta(t, persona.id)).toBe(0);
    expect(conta('aree', persona.id)).toBe(14);
    const p = b.sqlite.prepare('SELECT riassunto FROM persone WHERE id = ?').get(persona.id) as { riassunto: string };
    expect(p.riassunto).toBe('');
  });

  it('riferimenti a dati spariti: si tolgono e si dice quanti; aree usate ma non definite si creano', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const f = copia();
    f.eventi[0].origineId = 'evento-che-non-esiste';
    f.eventi[1].linkIds = ['altro-inesistente', f.eventi[2].id];
    f.eventi[3].aree = ['dentista'];
    const r = await c.post(`/api/persone/${persona.id}/importa`, f);
    expect(r.status).toBe(201);
    const esito = (await r.json()) as Esito;
    expect(esito.avvisi.join(' ')).toMatch(/«eventi».*tolto/);
    expect(esito.avvisi.join(' ')).toMatch(/«eventi_collegati».*tolto/);
    expect(esito.avvisi.join(' ')).toMatch(/Area «dentista»/);
    const collegati = (b.sqlite.prepare('SELECT COUNT(*) AS n FROM eventi_collegati c JOIN eventi e ON e.id = c.a WHERE e.persona_id = ?').get(persona.id) as { n: number }).n;
    expect(collegati).toBe(1);
  });

  it('una visita «fatta» con una data futura si importa com\'e\', ma lo si dice', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const f = copia();
    f.eventi[0].data = '2099-01-29';
    const esito = (await (await c.post(`/api/persone/${persona.id}/importa`, f)).json()) as Esito;
    expect(esito.avvisi.join(' ')).toMatch(/1 visita o esame segnato fatto ha una data nel futuro/);
  });

  it('«multi» della vecchia app diventa l\'area Multidisciplinare, senza avvisi', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const f = copia();
    f.eventi[0].aree = ['multi'];
    const esito = (await (await c.post(`/api/persone/${persona.id}/importa`, f)).json()) as Esito;
    expect(esito.avvisi).toEqual([]);
    const a = b.sqlite.prepare("SELECT nome, gruppo FROM aree WHERE persona_id = ? AND id = 'multi'").get(persona.id) as { nome: string; gruppo: string };
    expect(a).toEqual({ nome: 'Multidisciplinare / Esami generali', gruppo: 'trasversale' });
  });

  it('un file che non e\' della vecchia app, o con campi sconosciuti, si rifiuta prima di scrivere', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    expect((await c.post(`/api/persone/${persona.id}/importa`, { ciao: 1 })).status).toBe(400);
    const f = copia();
    f.eventi[0].campoNuovo = 'x';
    f.eventi[1].campoNuovo = 'y';
    f.farmaci[0].altroCampo = 1;
    const r = await c.post(`/api/persone/${persona.id}/importa`, f);
    expect(r.status).toBe(400);
    // tutti i campi sconosciuti in una volta, con quante volte compaiono
    expect(await errore(r)).toMatch(/eventi\.campoNuovo \(2\).*farmaci\.altroCampo \(1\)/);
    expect(conta('eventi', persona.id)).toBe(0);
  });

  it('nomi che non tornano: si agganciano a meno di maiuscole, i valori non si perdono, il resto si toglie e si dice', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const f = copia();
    const primo = f.analiti[0].n as string;
    f.alias = { ...(f.alias ?? {}), 'eritroblasti %': 'Eritroblasti', 'sinonimo maiuscolo': primo.toUpperCase() + '  ' };
    f.misure.push({ id: 'm-orfana', data: '2026-10-01', analita: 'Parametro rinominato', valore: 4.2, um: 'mg/dL' });
    f.misure.push({ id: 'm-maiuscole', data: '2026-10-02', analita: ' ' + primo.toLowerCase(), valore: 1 });
    f.log = { ...f.log, '2026-10-01|Medicina tolta|08:00': { ts: '2026-10-01T08:00:00Z' } };
    f.analiti.push({ ...f.analiti[1] }); // definito due volte
    const r = await c.post(`/api/persone/${persona.id}/importa`, f);
    expect(r.status).toBe(201);
    const esito = (await r.json()) as Esito;
    const testo = esito.avvisi.join(' | ');
    expect(testo).toMatch(/1 sinonimi puntava .* tolto/);
    expect(testo).toMatch(/parametro creato .*Parametro rinominato/);
    expect(testo).toMatch(/1 dosi segnate di medicine non più presenti/);
    expect(testo).toMatch(/definito due volte/);
    // i valori ci sono tutti
    expect(conta('misure', persona.id)).toBe(FIXTURE.misure.length + 2);
    const v = b.sqlite.prepare("SELECT a.nome FROM misure m JOIN analiti a ON a.id = m.analita_id WHERE m.persona_id = ? AND m.data = '2026-10-02'").get(persona.id) as { nome: string };
    expect(v.nome).toBe(primo);
    // il sinonimo con maiuscole diverse resta, agganciato al parametro giusto
    const al = b.sqlite.prepare("SELECT a.nome FROM alias_analiti s JOIN analiti a ON a.id = s.analita_id WHERE s.persona_id = ? AND s.alias = 'sinonimo maiuscolo'").get(persona.id) as { nome: string };
    expect(al.nome).toBe(primo);
  });
});

describe('file rimasti su Google Drive', () => {
  const ID_DRIVE = '1AbCdEfGhIjKlMnOpQrStUv';
  async function conFileSuDrive(u: Utente, url = `https://drive.google.com/file/d/${ID_DRIVE}/view?usp=sharing`) {
    const { c, persona } = await prepara(u);
    const f = copia();
    const ev = f.eventi.find((e: Leg) => (e.allegati ?? []).length)!;
    ev.allegati[0].driveUrl = url;
    const r = await c.post(`/api/persone/${persona.id}/importa`, f);
    expect(((await r.json()) as Esito).file_su_drive).toBe(1);
    const lista = (await (await c.get(`/api/persone/${persona.id}/file-su-drive`)).json()) as { id: string; data_doc: string }[];
    expect(lista).toHaveLength(1);
    expect(lista[0]!.data_doc).toBe(ev.data); // il documento prende la data della sua visita
    return { c, persona, id: lista[0]!.id };
  }
  const drive = (risposta: () => Response) => {
    const chiamate: string[] = [];
    const prima = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (String(url).startsWith('https://drive.usercontent.google.com/')) { chiamate.push(String(url)); return risposta(); }
      return prima(url, init);
    });
    return chiamate;
  };

  it('si scarica da Drive, si salva con impronta e da li\' si apre dall\'archivio', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, id } = await conFileSuDrive(anna);
    const chiamate = drive(() => new Response(PDF, { status: 200 }));
    const r = await c.post(`/api/allegati/${id}/da-drive`);
    expect(r.status).toBe(200);
    expect(chiamate).toEqual([`https://drive.usercontent.google.com/download?id=${ID_DRIVE}&export=download&confirm=t`]);
    const riga = b.sqlite.prepare('SELECT chiave, sha256, mime, byte FROM allegati WHERE id = ?').get(id) as { chiave: string; sha256: string; mime: string; byte: number };
    expect(riga).toMatchObject({ chiave: `persone/${persona.id}/allegati/${id}.pdf`, mime: 'application/pdf', byte: PDF.byteLength });
    expect(b.file.get(riga.chiave)!.byte).toEqual(PDF);
    const giu = await c.get(`/api/allegati/${id}`);
    expect(giu.status).toBe(200);
    expect((await c.post(`/api/allegati/${id}/da-drive`)).status).toBe(409);
    expect(chiamate).toHaveLength(1);
    expect((await (await c.get(`/api/persone/${persona.id}/file-su-drive`)).json())).toEqual([]);
  });

  it('se Drive risponde con una pagina invece del file, non si salva niente', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, id } = await conFileSuDrive(anna);
    drive(() => new Response('<!doctype html><title>Accedi</title>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    const r = await c.post(`/api/allegati/${id}/da-drive`);
    expect(r.status).toBe(422);
    expect(b.file.size).toBe(0);
    expect((b.sqlite.prepare('SELECT chiave FROM allegati WHERE id = ?').get(id) as { chiave: string | null }).chiave).toBeNull();
  });

  it('i documenti Word da Drive si archiviano; uno zip qualunque no, e lo si dice', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, id } = await conFileSuDrive(anna);
    let corpo: Uint8Array = ZIP;
    drive(() => new Response(corpo));
    const no = await c.post(`/api/allegati/${id}/da-drive`);
    expect(no.status).toBe(422);
    expect(await errore(no)).toContain('tipo che Quadro non archivia');
    corpo = DOCX;
    const si = await c.post(`/api/allegati/${id}/da-drive`);
    expect(si.status).toBe(200);
    const riga = b.sqlite.prepare('SELECT chiave, mime FROM allegati WHERE id = ?').get(id) as { chiave: string; mime: string };
    expect(riga.chiave).toMatch(/\.docx$/);
    // un Word si scarica sempre, anche chiedendo di aprirlo nel browser
    const giu = await c.get(`/api/allegati/${id}?vedi=1`);
    expect(giu.headers.get('Content-Disposition')).toMatch(/^attachment;/);
  });

  it('se Drive mostra la pagina di accesso, il messaggio dice che il file non e\' condiviso', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, id } = await conFileSuDrive(anna);
    drive(() => new Response('<!DOCTYPE html><html><title>Accedi</title></html>'));
    expect(await errore(await c.post(`/api/allegati/${id}/da-drive`))).toContain('non è più condiviso');
  });

  it('un link che non e\' di Google Drive non fa partire nessuna richiesta', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, id } = await conFileSuDrive(anna, 'https://esempio.invalid/file/d/1AbCdEfGhIjKlMnOpQrStUv/view');
    const chiamate = drive(() => new Response(PDF));
    expect((await c.post(`/api/allegati/${id}/da-drive`)).status).toBe(400);
    expect(chiamate).toEqual([]);
  });

  it('un lettore non puo\' scaricare da Drive nell\'archivio', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, id } = await conFileSuDrive(anna);
    const spazio = (b.sqlite.prepare('SELECT spazio_id FROM persone p JOIN allegati a ON a.persona_id = p.id WHERE a.id = ?').get(id) as { spazio_id: string }).spazio_id;
    const { link } = InvitoCreato.parse(await (await c.post(`/api/spazi/${spazio}/inviti`, { email: 'lettore@esempio.it', ruolo: 'lettore' })).json());
    const l = client(b, (await entraConConsensi(b, 'lettore@esempio.it')).cookie);
    await l.post('/api/inviti/accetta', { token: link.split('#')[1] });
    const chiamate = drive(() => new Response(PDF));
    expect((await l.post(`/api/allegati/${id}/da-drive`)).status).toBe(403);
    expect(chiamate).toEqual([]);
  });

  it('riconosce i link di Drive e nient\'altro', () => {
    expect(idDrive('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing')).toBe('1AbCdEfGhIjKlMnOp');
    expect(idDrive('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp')).toBe('1AbCdEfGhIjKlMnOp');
    expect(idDrive('https://docs.google.com/uc?id=1AbCdEfGhIjKlMnOp&export=download')).toBe('1AbCdEfGhIjKlMnOp');
    expect(idDrive('https://drive.google.com.esempio.invalid/file/d/1AbCdEfGhIjKlMnOp/view')).toBeNull();
    expect(idDrive('https://drive.google.com/file/d/../../etc/view')).toBeNull();
    expect(idDrive('non un link')).toBeNull();
  });
});

describe('riconoscimento del tipo di file', () => {
  it('Word si riconosce dai byte; un .doc solo con il nome giusto (OLE2 e\' anche Excel)', async () => {
    const { tipoDaiByte } = await import('../src/eventi');
    expect(tipoDaiByte(DOCX)?.ext).toBe('docx');
    expect(tipoDaiByte(ZIP)).toBeNull();
    expect(tipoDaiByte(OLE, 'Visita.doc')?.mime).toBe('application/msword');
    expect(tipoDaiByte(OLE, 'conti.xls')).toBeNull();
    expect(tipoDaiByte(OLE)).toBeNull();
  });
});
