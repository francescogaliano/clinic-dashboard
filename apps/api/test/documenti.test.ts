import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Documento, Evento, Impegno, InvitoCreato, Medico, Persona, Spazio, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { client, dopoGiorni, entraConConsensi, nuovoBanco, type Banco, type Utente } from './aiuti';

/* senza codice fiscale: una data diversa per ogni persona, cosi' non sono doppioni */
let nNascita = 0;
const unaData = () => `19${String(20 + (++nNascita % 70))}-03-12`;
let b: Banco;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T09:00:00Z')); b = nuovoBanco(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const PDF = new TextEncoder().encode('%PDF-1.7\n%%EOF\n');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const qs = (o: Record<string, string>) => new URLSearchParams(o).toString();

async function prepara(u: Utente, nomeSpazio = 'Famiglia Bianchi') {
  const c = client(b, u.cookie);
  const spazio = Spazio.parse(await (await c.post('/api/spazi', { nome: nomeSpazio })).json());
  const persona = Persona.parse(await (await c.post(`/api/spazi/${spazio.id}/persone`, {
    nome: 'Giulio', cognome: 'Bianchi', nato: unaData(), senza_cf: true, base_giuridica: 'consenso_interessato', versione_documento: VERSIONI_DOCUMENTI.dati_salute,
  })).json());
  const visita = Evento.parse(await (await c.post(`/api/persone/${persona.id}/eventi`, { data: '2026-11-16', tipo: 'imaging', tit: 'Ecografia addome', dove: 'Poliambulatorio di prova' })).json());
  const impegno = Impegno.parse(await (await c.post(`/api/persone/${persona.id}/agenda`, { tit: 'Visita cardiologica', entro: '2027-03-31' })).json());
  const doc = async (corpo: Uint8Array, q: Record<string, string>) => {
    const r = await c.carica(`/api/persone/${persona.id}/documenti?${qs(q)}`, corpo);
    expect(r.status).toBe(201);
    return Documento.parse(await r.json());
  };
  return { c, spazio, persona, visita, impegno, doc };
}
const errore = async (r: Response) => ((await r.json()) as { errore: string }).errore;

describe('documenti', () => {
  it('un documento autonomo nasce con la sua descrizione e si scarica con un nome leggibile', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, doc } = await prepara(anna);
    const d = await doc(PDF, { nome: 'scan_0034.pdf', tipo_doc: 'esenzione', etichetta: 'Esenzione per patologia 031', data_doc: '2026-01-15', emesso_da: 'ASL di prova', valido_fino: '2027-01-15' });
    expect(d).toMatchObject({ tipo_doc: 'esenzione', etichetta: 'Esenzione per patologia 031', data_doc: '2026-01-15', emesso_da: 'ASL di prova',
      valido_fino: '2027-01-15', nome_file: 'scan_0034.pdf', evento_id: null, scadenza_id: null, disponibile: true });
    const riga = b.sqlite.prepare('SELECT persona_id, chiave, sha256 FROM allegati WHERE id = ?').get(d.id) as { persona_id: string; chiave: string; sha256: string };
    expect(riga.persona_id).toBe(persona.id);
    expect(riga.chiave).toBe(`persone/${persona.id}/allegati/${d.id}.pdf`);
    const giu = await c.get(`/api/allegati/${d.id}`);
    expect(giu.headers.get('Content-Disposition')).toBe(`attachment; filename*=UTF-8''${encodeURIComponent('2026-01-15 Esenzione per patologia 031 – ASL di prova.pdf')}`);
    expect(new Uint8Array(await giu.arrayBuffer())).toEqual(PDF);
  });

  it('descrizione sbagliata o file non ammesso: rifiutati, e niente resta su R2', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const altra = await prepara(anna, 'Famiglia Rossi');
    const suo = Medico.parse(await (await altra.c.post(`/api/persone/${altra.persona.id}/medici`, { nome: 'Dott. Altro' })).json());
    for (const q of [{ tipo_doc: 'ricetta_magica' }, { data_doc: '15/01/2026' }, { valido_fino: 'domani' }, { medico_id: suo.id }] as Record<string, string>[]) {
      expect((await c.carica(`/api/persone/${persona.id}/documenti?${qs(q)}`, PDF)).status).toBe(400);
    }
    expect((await c.carica(`/api/persone/${persona.id}/documenti?nome=x.exe`, new TextEncoder().encode('MZ...'))).status).toBe(415);
    expect(b.sqlite.prepare('SELECT COUNT(*) AS n FROM allegati').get()).toEqual({ n: 0 });
    expect(b.file.size).toBe(0);
  });

  it('se il database rifiuta la riga, il file appena messo su R2 viene tolto', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona } = await prepara(anna);
    const batch = b.env.DB.batch.bind(b.env.DB);
    b.env.DB.batch = (async () => { throw new Error('D1 non disponibile'); }) as typeof b.env.DB.batch;
    const r = await c.carica(`/api/persone/${persona.id}/documenti?etichetta=Tessera`, PDF);
    b.env.DB.batch = batch;
    expect(r.status).toBe(500);
    expect(b.file.size).toBe(0);
  });

  it('sotto una visita o un impegno, senza descrizione, il documento eredita tipo, titolo, data e struttura', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, visita, impegno } = await prepara(anna);
    const r = Documento.omit({ evento_id: true, scadenza_id: true }).parse(await (await c.carica(`/api/eventi/${visita.id}/allegati?nome=a.pdf`, PDF)).json());
    expect(r).toMatchObject({ tipo_doc: 'referto', etichetta: 'Ecografia addome', data_doc: '2026-11-16', emesso_da: 'Poliambulatorio di prova' });
    const i = await (await c.carica(`/api/agenda/${impegno.id}/allegati?nome=imp.png`, PNG)).json();
    expect(i).toMatchObject({ tipo_doc: 'impegnativa', etichetta: 'Visita cardiologica', data_doc: null });
  });

  it('elenco: dal piu\' recente, con filtri per testo, tipo, anno e scadenze', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, visita, doc } = await prepara(anna);
    await c.carica(`/api/eventi/${visita.id}/allegati?nome=eco.pdf`, PDF);
    await doc(PDF, { tipo_doc: 'certificato', etichetta: 'Certificato sportivo', data_doc: '2025-05-02', valido_fino: '2026-05-02' });
    await doc(PDF, { tipo_doc: 'esenzione', etichetta: 'Esenzione 031', data_doc: '2026-01-15', valido_fino: '2027-01-15' });
    await doc(PNG, { tipo_doc: 'documento_identita', etichetta: 'Tessera sanitaria' });  // senza data: conta il caricamento (oggi)
    const nomi = async (q = '') => ((await (await c.get(`/api/persone/${persona.id}/documenti${q}`)).json()) as Documento[]).map((d) => d.etichetta);
    expect(await nomi()).toEqual(['Tessera sanitaria', 'Ecografia addome', 'Esenzione 031', 'Certificato sportivo']);
    expect(await nomi('?q=ECOGRAFIA')).toEqual(['Ecografia addome']);
    expect(await nomi('?q=eco.pdf')).toEqual(['Ecografia addome']);
    expect(await nomi('?tipo=esenzione')).toEqual(['Esenzione 031']);
    expect(await nomi('?anno=2025')).toEqual(['Certificato sportivo']);
    expect(await nomi('?scadenza=1')).toEqual(['Certificato sportivo', 'Esenzione 031']);
    expect((await c.get(`/api/persone/${persona.id}/documenti?tipo=boh`)).status).toBe(400);
    expect((await c.get(`/api/persone/${persona.id}/documenti?anno=26`)).status).toBe(400);
    expect(b.sqlite.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE azione = 'lettura' AND risorsa = ?").get(`persone/${persona.id}/documenti`)).toEqual({ n: 6 }); // le richieste rifiutate non leggono
  });

  it('modifica: solo i campi inviati; spostarlo sotto una visita lo toglie dall\'impegno; mai sotto dati altrui', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, visita, impegno, doc } = await prepara(anna);
    const altra = await prepara(anna, 'Famiglia Rossi');
    const d = await doc(PDF, { tipo_doc: 'impegnativa', etichetta: 'Impegnativa', note: 'ricetta rossa' });
    const p1 = Documento.parse(await (await c.patch(`/api/allegati/${d.id}`, { scadenza_id: impegno.id })).json());
    expect(p1).toEqual({ ...d, scadenza_id: impegno.id });
    const p2 = Documento.parse(await (await c.patch(`/api/allegati/${d.id}`, { evento_id: visita.id, etichetta: 'Impegnativa ecografia' })).json());
    expect(p2).toEqual({ ...p1, evento_id: visita.id, scadenza_id: null, etichetta: 'Impegnativa ecografia' });
    expect((await c.patch(`/api/allegati/${d.id}`, { evento_id: visita.id, scadenza_id: impegno.id })).status).toBe(400);
    expect(await errore(await c.patch(`/api/allegati/${d.id}`, { evento_id: altra.visita.id }))).toBe('Evento non valido');
    expect(await errore(await c.patch(`/api/allegati/${d.id}`, { scadenza_id: altra.impegno.id }))).toBe('Impegno non valido');
    const p3 = Documento.parse(await (await c.patch(`/api/allegati/${d.id}`, { evento_id: null })).json());
    expect(p3).toMatchObject({ evento_id: null, scadenza_id: null, note: 'ricetta rossa' });
    expect((await c.patch(`/api/allegati/${d.id}`, {})).status).toBe(400);
  });

  it('eliminare la visita elimina i suoi documenti; un documento autonomo resta', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, visita, doc } = await prepara(anna);
    await c.carica(`/api/eventi/${visita.id}/allegati?nome=eco.pdf`, PDF);
    await doc(PDF, { etichetta: 'Tessera' });
    await c.del(`/api/eventi/${visita.id}`);
    await dopoGiorni(b, 31);   // il cestino tiene i file 30 giorni
    const resto = (await (await c.get(`/api/persone/${persona.id}/documenti`)).json()) as Documento[];
    expect(resto.map((d) => d.etichetta)).toEqual(['Tessera']);
    expect(b.file.size).toBe(1);
  });

  it('eliminando un documento con più versioni non ricompare quella di prima; dal cestino tornano tutte insieme', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, visita } = await prepara(anna);
    const v1 = await (await c.carica(`/api/eventi/${visita.id}/allegati?${qs({ nome: 'a.pdf', etichetta: 'Referto' })}`, PDF)).json() as { id: string };
    const v2 = await (await c.carica(`/api/allegati/${v1.id}/versione?nome=b.pdf`, PDF)).json() as { id: string };
    const v3 = await (await c.carica(`/api/allegati/${v2.id}/versione?nome=c.pdf`, PDF)).json() as { id: string };
    const ora = async () => ((await (await c.get(`/api/persone/${persona.id}/documenti`)).json()) as Documento[]).map((d) => [d.id, d.versione, d.evento_id]);
    /* solo l'ultima versione: torna quella di prima, al suo posto */
    await c.del(`/api/allegati/${v3.id}`);
    expect(await ora()).toEqual([[v2.id, 2, visita.id]]);
    const { cestino } = await (await c.del(`/api/allegati/${v2.id}?tutte=1`)).json() as { cestino: string };
    expect(await ora()).toEqual([]);
    expect(b.sqlite.prepare('SELECT COUNT(*) AS n FROM allegati').get()).toEqual({ n: 0 });
    expect((await c.post(`/api/cestino/${cestino}/rimetti`, {})).status).toBe(200);
    expect(await ora()).toEqual([[v2.id, 2, visita.id]]);
    expect(b.sqlite.prepare('SELECT sostituito_da FROM allegati WHERE id = ?').get(v1.id)).toEqual({ sostituito_da: v2.id });
    expect((await c.get(`/api/allegati/${v1.id}`)).status).toBe(200);
  });

  it('un lettore vede e scarica ma non carica ne\' modifica; un estraneo riceve 404', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, spazio, persona, doc } = await prepara(anna);
    const d = await doc(PDF, { etichetta: 'Tessera' });
    const { link } = InvitoCreato.parse(await (await c.post(`/api/spazi/${spazio.id}/inviti`, { email: 'lettore@esempio.it', ruolo: 'lettore' })).json());
    const l = client(b, (await entraConConsensi(b, 'lettore@esempio.it')).cookie);
    await l.post('/api/inviti/accetta', { token: link.split('#')[1] });
    expect((await l.get(`/api/persone/${persona.id}/documenti`)).status).toBe(200);
    expect((await l.get(`/api/allegati/${d.id}`)).status).toBe(200);
    expect((await l.carica(`/api/persone/${persona.id}/documenti`, PDF)).status).toBe(403);
    expect((await l.patch(`/api/allegati/${d.id}`, { etichetta: 'X' })).status).toBe(403);
    const e = client(b, (await entraConConsensi(b, 'estraneo@esempio.it')).cookie);
    for (const r of [await e.get(`/api/persone/${persona.id}/documenti`), await e.carica(`/api/persone/${persona.id}/documenti`, PDF), await e.patch(`/api/allegati/${d.id}`, { etichetta: 'X' }), await e.get(`/api/allegati/${d.id}`)]) {
      expect(r.status).toBe(404);
    }
  });
});

describe('titolo e categoria dei documenti', () => {
  it('un documento senza titolo non entra; sotto una visita eredita il suo', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, visita } = await prepara(anna);
    const r = await c.carica(`/api/persone/${persona.id}/documenti?${qs({ nome: 'scan_0034.pdf', tipo_doc: 'altro' })}`, PDF);
    expect(r.status).toBe(400);
    expect(await errore(r)).toContain('Serve un titolo');
    expect(b.file.size).toBe(0);
    const sotto = await c.carica(`/api/eventi/${visita.id}/allegati?${qs({ nome: 'scan_0035.pdf' })}`, PDF);
    expect(sotto.status).toBe(201);
    expect((await sotto.json() as { etichetta: string }).etichetta).toBe('Ecografia addome');
  });

  it('la categoria suggerita viene dal nome del file o dal posto, mai dal contenuto', async () => {
    const { suggerisciTipoDoc, sembraNomeFile, formatoFile } = await import('@quadro/shared');
    expect(suggerisciTipoDoc('Lettera_dimissione_ospedale.pdf')?.tipo).toBe('lettera_dimissione');
    expect(suggerisciTipoDoc('Visita_Neuropsicologica_pre_trattamento.docx')?.tipo).toBe('referto');
    expect(suggerisciTipoDoc('esenzione 031.jpg')?.tipo).toBe('esenzione');
    expect(suggerisciTipoDoc('Tessera Sanitaria fronte.jpg')?.tipo).toBe('documento_identita');
    expect(suggerisciTipoDoc('Certificato idoneità.pdf')?.tipo).toBe('certificato');
    expect(suggerisciTipoDoc('IMG_2041.jpg')).toBeNull();
    expect(suggerisciTipoDoc('IMG_2041.jpg', 'esame')).toEqual({ tipo: 'referto', perche: expect.any(String) });
    expect(suggerisciTipoDoc('IMG_2041.jpg', 'agenda')?.tipo).toBe('impegnativa');
    expect(sembraNomeFile('referto-agosto.pdf')).toBe(true);
    expect(sembraNomeFile('IMG_2041')).toBe(true);
    /* scritto da una persona, non dal file: è un titolo */
    expect(sembraNomeFile('IMG_2041', 'IMG_2041.jpg')).toBe(true);
    expect(sembraNomeFile('Documento 1 esenzione', 'IMG_2041.jpg')).toBe(false);
    expect(sembraNomeFile('Referto ecografia addome')).toBe(false);
    expect(formatoFile('x.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toBe('DOCX');
    expect(formatoFile('foto.heic', '')).toBe('HEIC');
  });
});

describe('versioni dei documenti (0041)', () => {
  it('la nuova prende il posto (elenco e collegamento), la vecchia resta dentro; togliendo la nuova torna quella di prima', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { c, persona, impegno } = await prepara(anna);
    const r0 = await c.carica(`/api/agenda/${impegno.id}/allegati?${qs({ nome: 'esenzione.pdf', tipo_doc: 'esenzione', etichetta: 'Esenzione 031', emesso_da: 'ASL di prova', valido_fino: '2026-12-31' })}`, PDF);
    expect(r0.status).toBe(201);
    const v1 = Documento.parse(await r0.json());
    expect(v1).toMatchObject({ versione: 1, sostituito_da: null, scadenza_id: impegno.id });
    const r1 = await c.carica(`/api/allegati/${v1.id}/versione?${qs({ nome: 'esenzione-2029.pdf', valido_fino: '2029-12-31' })}`, PDF);
    expect(r1.status).toBe(201);
    const v2 = Documento.parse(await r1.json());
    expect(v2).toMatchObject({ versione: 2, sostituito_da: null, etichetta: 'Esenzione 031', tipo_doc: 'esenzione', emesso_da: 'ASL di prova', valido_fino: '2029-12-31', scadenza_id: impegno.id });
    const elenco = Documento.array().parse(await (await c.get(`/api/persone/${persona.id}/documenti`)).json());
    expect(elenco.map((x) => x.id)).toEqual([v2.id]);
    const prima = Documento.array().parse(await (await c.get(`/api/allegati/${v2.id}/versioni`)).json());
    expect(prima).toHaveLength(1);
    expect(prima[0]).toMatchObject({ id: v1.id, sostituito_da: v2.id, valido_fino: '2026-12-31', scadenza_id: null });
    /* solo dalla versione in uso */
    expect((await c.carica(`/api/allegati/${v1.id}/versione?${qs({ nome: 'x.pdf' })}`, PDF)).status).toBe(409);
    /* togli la nuova: la vecchia torna in uso, attaccata all'impegno */
    expect((await c.del(`/api/allegati/${v2.id}`)).status).toBe(200);
    const dopo = Documento.array().parse(await (await c.get(`/api/persone/${persona.id}/documenti`)).json());
    expect(dopo).toHaveLength(1);
    expect(dopo[0]).toMatchObject({ id: v1.id, sostituito_da: null, scadenza_id: impegno.id });
  });

  it('un altro utente non vede né carica versioni', async () => {
    const anna = await entraConConsensi(b, 'anna@esempio.it');
    const { doc } = await prepara(anna);
    const d = await doc(PDF, { nome: 'a.pdf', etichetta: 'Piano terapeutico' });
    const e = client(b, (await entraConConsensi(b, 'estraneo@esempio.it')).cookie);
    expect((await e.get(`/api/allegati/${d.id}/versioni`)).status).toBe(404);
    expect((await e.carica(`/api/allegati/${d.id}/versione?${qs({ nome: 'b.pdf' })}`, PDF)).status).toBe(404);
  });
});
