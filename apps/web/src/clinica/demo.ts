/*
 * Profilo dimostrativo (regola 1: mai dati reali fuori da produzione).
 * Carica scripts/fixture-dimostrativa.json — un profilo INVENTATO nel vecchio
 * formato — su una persona vuota, passando dall'API come farebbe l'utente.
 * Disponibile solo in sviluppo e in prova (vedi `demoDisponibile`).
 */
import { chiama, post } from '../api';
import { z } from 'zod';

export const demoDisponibile = () => /(^localhost$|^127\.|quadro-dev\.|quadro-staging\.)/.test(location.hostname);

type Leg = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const Id = z.object({ id: z.string() }).passthrough();
const vuota = (s: unknown) => (typeof s === 'string' ? s : '');
/* 0020: il vecchio formato non ha questi campi; nel profilo dimostrativo si aggiungono qui (inventati) */
const IN_PIU: Record<string, Leg> = {
  'Prelievo di controllo': { note: 'controllo di colesterolo e zucchero, chiesto dal cardiologo',
    preparazione: 'A digiuno da 8 ore (si può bere acqua). Le medicine del mattino dopo il prelievo.',
    porta: 'Impegnativa\nTessera sanitaria\nLista delle medicine', indirizzo: 'Via di Prova 7, Milano', telefono: '02 0000007',
    codice: 'CUP 4F7-22-K', nre: '0801A4 12345', nreScade: '2027-04-08', accompagna: 'Marco, passa alle 7:30', costoCent: 3615 },
  'Controllo dal cardiologo': { porta: 'Referto del prelievo\nLista delle medicine\nEcocardiogramma di maggio',
    domande: 'Si può ridurre la dose del ramipril?', indirizzo: 'Via di Prova 1, Milano', telefono: '02 0000002', accompagna: 'Laura' },
  // ritirare un referto non è un'altra ecografia
  'Ritirare il CD dell’ecografia': { tipo: 'altro' },
};

async function aGruppi<T>(lista: T[], n: number, f: (x: T) => Promise<void>) {
  for (let i = 0; i < lista.length; i += n) await Promise.all(lista.slice(i, i + n).map(f));
}

export async function caricaDemo(personaId: string, avanzamento: (s: string) => void): Promise<void> {
  const db = ((await import('../../../../scripts/fixture-dimostrativa.json')) as { default: Leg }).default;
  const P = `/api/persone/${personaId}`;
  const mappa = { ev: new Map<string, string>(), sc: new Map<string, string>(), an: new Map<string, string>(), med: new Map<string, string>(), fa: new Map<string, string>() };
  const prof = db.profilo ?? {};

  /* 0035: una scheda nuova è in bozza; il profilo dimostrativo (dati inventati, mai in produzione) ha un consenso finto */
  avanzamento('consenso');
  await chiama(z.unknown(), `${P}/consenso/dimostrativo`, post()).catch(() => undefined);
  avanzamento('profilo');
  await chiama(z.unknown(), `${P}/profilo`, { method: 'PATCH', body: JSON.stringify({
    riassunto: vuota(prof.riassunto), gruppo_sanguigno: vuota(prof.gruppo), allergie: vuota(prof.allergie),
    mdb_nome: vuota(prof.medicoInfo?.nome || prof.medicoDiBase), mdb_indirizzo: vuota(prof.medicoInfo?.indirizzo), mdb_telefono: vuota(prof.medicoInfo?.telefono),
  }) });

  avanzamento('medici');
  for (const m of db.medici ?? []) {
    const r = await chiama(Id, `${P}/medici`, post({ nome: m.nome, specialita: vuota(m.specialita), tel: vuota(m.tel), cell: vuota(m.cell), email: vuota(m.email),
      sito: vuota(m.sito), indirizzo: vuota(m.indirizzo), struttura: vuota(m.struttura), struttura_indirizzo: vuota(m.strutturaIndirizzo),
      struttura_tel: vuota(m.strutturaTel), orari: vuota(m.orari), note: vuota(m.note) }));
    mappa.med.set(m.id, r.id);
  }

  /* 0044: chi la segue e chi chiamare (tutto inventato) */
  await chiama(Id, `${P}/medici`, post({ nome: 'Dott. Carlo Mauri', specialita: 'Medico di base', di_base: true, tel: '06 0000000', cell: '333 0000001', email: 'studio@esempio.it',
    indirizzo: 'Via di Prova 3, Milano', orari: 'lunedì, mercoledì e venerdì 9–12\nmartedì e giovedì 16–19, su appuntamento', note: 'Le ricette si chiedono per email.' }));
  const cuore = (db.medici ?? []).find((m: Leg) => m.specialita === 'Cardiologia');
  if (cuore) await chiama(z.unknown(), `/api/medici/${mappa.med.get(cuore.id)}`, { method: 'PATCH', body: JSON.stringify({ preferito: true }) });
  await chiama(z.unknown(), `${P}/profilo`, { method: 'PATCH', body: JSON.stringify({ emergenza: [
    { nome: 'Luisa', legame: 'figlia', tel: '333 0000002', tel2: '02 0000009' }, { nome: 'Giorgio', legame: 'vicino', tel: '333 0000003' }] }) });

  avanzamento('parametri');
  await aGruppi<Leg>(db.analiti ?? [], 8, async (a) => {
    const r = await chiama(Id, `${P}/analiti`, post({ nome: a.n, comune: vuota(a.comune), spiega: vuota(a.spiega), aree: [a.area || 'generale'],
      disciplina: vuota(a.disciplina), tipo: a.tipo || 'numero', um: vuota(a.um), loinc: null }));
    mappa.an.set(a.n, r.id);
  });

  avanzamento('eventi');
  const eventi: Leg[] = [...(db.eventi ?? [])].sort((a, b) => (a.data < b.data ? -1 : 1));
  for (const e of eventi) {
    const r = await chiama(Id, `${P}/eventi`, post({ data: e.data, ora: vuota(e.ora), tipo: e.tipo, tit: vuota(e.tit), dove: vuota(e.dove), chi: vuota(e.chi),
      testo: vuota(e.testo), disciplina: vuota(e.disciplina), categoria: vuota(e.categoria), tipo_prestazione: vuota(e.tipoPrestazione),
      aree: e.aree ?? [], medico_id: mappa.med.get(e.medicoId) ?? null }));
    mappa.ev.set(e.id, r.id);
  }
  for (const e of eventi.filter((x) => x.origineId && mappa.ev.has(x.origineId))) {
    await chiama(z.unknown(), `/api/eventi/${mappa.ev.get(e.id)}`, { method: 'PATCH', body: JSON.stringify({ origine_id: mappa.ev.get(e.origineId) }) });
  }

  avanzamento('valori');
  const misure = (db.misure ?? []).filter((m: Leg) => mappa.an.has(m.analita)).map((m: Leg) => ({
    analita_id: mappa.an.get(m.analita), evento_id: mappa.ev.get(m.eventoId) ?? null, data: m.data, spec: vuota(m.spec),
    valore: typeof m.valore === 'number' ? m.valore : m.valore === '' || m.valore === null || m.valore === undefined ? null : Number(m.valore),
    testo: vuota(m.testo), um: vuota(m.um), min: typeof m.min === 'number' ? m.min : null, max: typeof m.max === 'number' ? m.max : null,
    lab: vuota(m.lab), nome_referto: '',
  }));
  for (let i = 0; i < misure.length; i += 300) await chiama(z.unknown(), `${P}/misure`, post({ misure: misure.slice(i, i + 300) }));

  avanzamento('pannelli');
  for (const p of db.pannelli ?? []) {
    const righe = (p.righe ?? []).filter((r: Leg) => mappa.an.has(r.analita)).map((r: Leg) => ({ analita_id: mappa.an.get(r.analita), spec: vuota(r.spec) }));
    if (righe.length) await chiama(Id, `${P}/pannelli`, post({ nome: p.n, umano: vuota(p.umano), area: p.area || 'generale', disciplina: vuota(p.disciplina), righe }));
  }

  avanzamento('condizioni e apparecchi');
  const cond = new Map<string, string>();
  for (const p of db.problemi ?? []) {
    const r = await chiama(Id, `${P}/condizioni`, post({ nome: p.n, area: p.area || 'generale', disciplina: vuota(p.disciplina), dal: vuota(p.dal), stato: p.stato || 'attivo',
      tipo_esito: vuota(p.tipoEsito), note: vuota(p.note), origine_id: mappa.ev.get(p.fontId) ?? null }));
    cond.set(p.n, r.id);
  }
  /* 0024: nel profilo dimostrativo alcune diagnosi seguono un valore e hanno già i loro referti;
     il resto resta da confermare, così si vedono le proposte */
  const segue: [string, string, boolean][] = [['Colesterolo alto', 'Colesterolo LDL', false], ['Vitamina D bassa', 'Vitamina D', true], ['Pressione alta', 'Pressione sistolica', true]];
  for (const [n, a, collega] of segue) {
    const id = cond.get(n), an = mappa.an.get(a);
    if (!id || !an) continue;
    await chiama(z.unknown(), `/api/condizioni/${id}`, { method: 'PATCH', body: JSON.stringify({ analita_id: an }) });
    if (!collega) continue;
    const eventi = [...new Set(misure.filter((m: { analita_id: string; evento_id: string | null }) => m.analita_id === an && m.evento_id).map((m: { evento_id: string | null }) => m.evento_id!))];
    for (const e of eventi) await chiama(z.unknown(), `/api/condizioni/${id}/referti/${e}`, { method: 'PUT', body: '{}' });
  }
  for (const p of db.presidi ?? []) {
    await chiama(Id, `${P}/presidi`, post({ nome: p.n, tipo: vuota(p.tipo), lato: vuota(p.lato), dal: vuota(p.dal), garanzia: vuota(p.garanzia),
      fornitore: vuota(p.fornitore), note: vuota(p.note), area: p.aree?.[0] ?? null }));
  }

  avanzamento('agenda');
  for (const s0 of db.scadenze ?? []) {
    const s = { ...s0, ...(IN_PIU[s0.tit] ?? {}) };
    const r = await chiama(Id, `${P}/agenda`, post({ tit: s.tit || 'Impegno', tipo: s.tipo || 'altro', disciplina: vuota(s.disciplina),
      data: s.data || null, entro: s.data ? null : s.entro || null, ora: vuota(s.ora), dove: vuota(s.dove), chi: vuota(s.chi), note: vuota(s.note),
      porta: vuota(s.porta), domande: vuota(s.domande), aree: s.aree ?? [], origine_id: mappa.ev.get(s.origineId) ?? null, medico_id: mappa.med.get(s.medicoId) ?? null,
      // 0020: cio' che serve per andarci (nel profilo dimostrativo, tutto inventato)
      preparazione: vuota(s.preparazione), indirizzo: vuota(s.indirizzo), telefono: vuota(s.telefono), codice: vuota(s.codice),
      nre: vuota(s.nre), nre_scade: s.nreScade || null, accompagna: vuota(s.accompagna), costo_cent: typeof s.costoCent === 'number' ? s.costoCent : null }));
    mappa.sc.set(s.id, r.id);
  }
  for (const s of db.scadenze ?? []) {
    const id = mappa.sc.get(s.id)!;
    if (s.perId && mappa.sc.has(s.perId)) await chiama(z.unknown(), `/api/agenda/${id}`, { method: 'PATCH', body: JSON.stringify({ per_id: mappa.sc.get(s.perId) }) });
    if (s.fatto) await chiama(z.unknown(), `/api/agenda/${id}/fatto`, post({ evento_id: mappa.ev.get(s.eventoId) ?? null }));
  }

  avanzamento('medicine');
  for (const f of db.farmaci ?? []) {
    const r = await chiama(Id, `${P}/farmaci`, post({ nome: f.n, principio: vuota(f.pa), perche: vuota(f.perche), dose: vuota(f.dose), freq: vuota(f.freq),
      orari: f.orari ?? [], sett: vuota(f.sett), nota: vuota(f.nota), dal: vuota(f.dal), fine: vuota(f.fine), trattamento: vuota(f.trattamento),
      unita: vuota(f.unita), aree: f.aree ?? [], origine_id: mappa.ev.get(f.fontId) ?? null,
      scorta_quantita: f.conteggio?.q ?? null, scorta_data: vuota(f.conteggio?.data) }));
    mappa.fa.set(f.n, r.id);
    for (const fa of f.fasi ?? []) await chiama(Id, `/api/farmaci/${r.id}/fasi`, post({ dal: fa.dal, dose: vuota(fa.dose), freq: vuota(fa.freq), nota: vuota(fa.nota),
      origine_id: mappa.ev.get(fa.fontId) ?? null, sospesa: Boolean(fa.sospesa), causa: vuota(fa.causa) }));
    if (f.sospeso?.data) await chiama(z.unknown(), `/api/farmaci/${r.id}/sospendi`, post({ data: f.sospeso.data, motivo: vuota(f.sospeso.motivo) }));
    const per = ({ Ramipril: 'Pressione alta', Atorvastatina: 'Colesterolo alto', Colecalciferolo: 'Vitamina D bassa' } as Record<string, string>)[f.n];
    if (per && cond.has(per)) await chiama(z.unknown(), `/api/farmaci/${r.id}`, { method: 'PATCH', body: JSON.stringify({ condizione_id: cond.get(per) }) });
  }
  const prese = Object.keys(db.log ?? {}).map((k) => k.split('|')).filter(([, n]) => mappa.fa.has(n!));
  await aGruppi(prese, 8, async ([g, n, slot]) => {
    await chiama(z.unknown(), `/api/farmaci/${mappa.fa.get(n!)}/dosi`, post({ giorno: g, slot })).catch(() => undefined); // le date future vengono rifiutate: si saltano
  });
  await curaAScalare(P);
  avanzamento('fatto');
}

/*
 * 13/12/2026: una visita con sei cure decise insieme (mockup Dose1–Dose6; nomi inventati, regola 1), con date relative a oggi così
 * la discesa a scalini ha sempre un passo «adesso» e passi futuri. Tutto inventato (regola 1).
 */
async function curaAScalare(P: string) {
  const piu = (n: number) => { const t = new Date(); t.setDate(t.getDate() + n); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
  const med = await chiama(Id, `${P}/medici`, post({ nome: 'Dott.ssa Elena Prova', specialita: 'Ortopedia', struttura: 'Ambulatorio di prova', indirizzo: 'Via di Prova 9, Milano' }));
  const visita = await chiama(Id, `${P}/eventi`, post({ tipo: 'visita', data: piu(-10), tit: 'Visita ortopedica di prova', aree: ['ossa'], medico_id: med.id,
    testo: 'Cura inventata per il profilo dimostrativo; una delle medicine si scala piano.' }));
  const nuova = (c: Record<string, unknown>) => chiama(Id, `${P}/farmaci`, post({ dal: piu(-10), aree: ['ossa'], origine_id: visita.id, unita: 'compresse', ...c }));
  const reuma = await nuova({ nome: 'Artrivol', dose: '1 iniezione sottocute (10 mg)', modo: 'giorni', giorni: ['mar'], orari: ['09:00'], unita: 'iniezioni' });
  await nuova({ nome: 'Folidex', dose: '1 compressa (5 mg)', modo: 'dopo', dopo_id: reuma.id, orari: ['09:00'] });
  await nuova({ nome: 'Clorinal', dose: '1 compressa', orari: ['20:00'] });
  await nuova({ nome: 'Vitadrop', dose: '1 capsula', modo: 'mese', giorno_mese: 1, orari: ['09:00'], unita: 'capsule' });
  await nuova({ nome: 'Dolorid', dose: '1 bustina', modo: 'bisogno', orari: [], bisogno_se: 'ha dolore alle articolazioni', bisogno_max: 2, bisogno_per: 'giorno', bisogno_ore: 8, unita: 'bustine' });
  const delta = await nuova({ nome: 'Cortisan', dose: '1 compressa (25 mg)', freq: 'ogni mattina', orari: ['08:00'] });
  await chiama(z.unknown(), `/api/farmaci/${delta.id}/programma`, post({ origine_id: visita.id, fine: piu(18), passi: [
    { dal: piu(-3), dose: '¾ compressa', freq: 'ogni mattina' }, { dal: piu(4), dose: '½ compressa', freq: 'ogni mattina' }, { dal: piu(11), dose: '¼ compressa', freq: 'ogni mattina' }] }));
}
