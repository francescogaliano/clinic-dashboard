/*
 * La famiglia inventata: Ada, 78 anni, e Leo, 6 anni. NIENTE di vero (regola 1): nomi, medici, strutture, valori e storie sono inventati,
 * e le date si contano da oggi. I testi dicono cosa è successo, mai cosa fare; per Leo niente dosi: «come scritto dalla pediatra».
 *
 * Ada: un percorso aperto che va avanti da mesi, uno finito anni fa, medicine di ogni giorno. Leo: i bilanci di salute, i vaccini,
 * un'allergia scoperta per gradi, la scuola.
 */
export type Riga = Record<string, string | number | null>;
export type PersonaInventata = { persona: Riga; relazione: string; righe: [tabella: string, riga: Riga][] };

const COGNOME = 'Esempio';

/** Gli attrezzi per scrivere una persona inventata, con le date contate da oggi (usati anche da profili-inventati.ts). */
export function attrezzi(oggi: string, nuovoId: (prefisso: string) => string) {
  const g = (n: number) => { const t = new Date(`${oggi}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  /* visite ed esami non cadono di sabato o domenica */
  const f = (n: number) => { const s = new Date(`${g(n)}T12:00:00Z`).getUTCDay(); return g(n + (s === 6 ? 2 : s === 0 ? 1 : 0)); };
  const natoDa = (anni: number, giorni: number) => `${Number(g(giorni).slice(0, 4)) - anni}${g(giorni).slice(4).replace('-02-29', '-02-28')}`;

  const apri = (persona: Riga, relazione: string) => {
    const P = nuovoId('p'), righe: [string, Riga][] = [];
    const metti = (t: string, r: Riga) => { righe.push([t, r]); return String(r.id ?? ''); };
    const aree = (t: string, col: string, id: string, l: string[]) => l.forEach((a, i) => metti(t, { [col]: id, persona_id: P, area_id: a, ordine: i }));
    const medico = (nome: string, specialita: string, x: Riga = {}) => metti('medici', { id: nuovoId('med'), persona_id: P, nome, specialita, struttura: 'Ambulatorio di prova', tel: '06 0000000', ...x });
    const evento = (data: string, tipo: string, tit: string, l: string[], x: Riga = {}) => { const id = metti('eventi', { id: nuovoId('ev'), persona_id: P, data, tipo, tit, ...x }); aree('eventi_aree', 'evento_id', id, l); return id; };
    const impegno = (tit: string, tipo: string, quando: { data: string; ora?: string } | { entro: string }, l: string[], x: Riga = {}) => {
      const id = metti('scadenze', { id: nuovoId('sc'), persona_id: P, tit, tipo, creato: `${g(-5)}T09:00:00.000Z`, ...quando, ...x }); aree('scadenze_aree', 'scadenza_id', id, l); return id; };
    const diagnosi = (nome: string, area: string, dal: string, origine: string | null, x: Riga = {}, altri: string[] = []) => {
      const id = metti('problemi', { id: nuovoId('pr'), persona_id: P, nome, area_id: area, dal, font_id: origine, ...x });
      for (const e of [...(origine ? [origine] : []), ...altri]) metti('problemi_eventi', { persona_id: P, problema_id: id, evento_id: e }); return id; };
    const cura = (nome: string, l: string[], x: Riga) => { const id = metti('farmaci', { id: nuovoId('fa'), persona_id: P, nome, ...x }); aree('farmaci_aree', 'farmaco_id', id, l); return id; };
    const valore = (nome: string, catalogo: string, area: string, um: string, min: number | null, max: number | null, misure: [string, string, number][]) => {
      const a = metti('analiti', { id: nuovoId('an'), persona_id: P, nome, area_id: area, tipo: 'numero', um, catalogo }); metti('analiti_aree', { analita_id: a, persona_id: P, area_id: area, ordine: 0 });
      for (const [data, e, v] of misure) metti('misure', { id: nuovoId('mis'), persona_id: P, analita_id: a, evento_id: e, data, valore: v, um, min, max, lab: 'Laboratorio di prova' }); };
    const nome = (radice: string, n: string) => metti('nomi_percorso', { radice_id: radice, persona_id: P, nome: n, modificato: `${oggi}T00:00:00.000Z` });
    /* la visita che ha guardato un esame nasce «anche» da lui */
    const guarda = (visita: string, esame: string) => metti('provenienze', { persona_id: P, da_id: esame, evento_id: visita });
    return { P, righe, metti, medico, evento, impegno, diagnosi, cura, valore, nome, guarda, fine: (): PersonaInventata => ({ persona: { id: P, cognome: COGNOME, ...persona }, relazione, righe }) };
  };
  return { g, f, natoDa, apri, nuovoId, oggi };
}
export type Attrezzi = ReturnType<typeof attrezzi>;

export function famigliaInventata(oggi: string, nuovoId: (prefisso: string) => string): PersonaInventata[] {
  const s = attrezzi(oggi, nuovoId);
  return [ada(s), leo(s)];
}

export function ada({ f, g, natoDa, apri, nuovoId }: Attrezzi): PersonaInventata {

  /* ------------------------------------------------------------------ Ada */
  const a = apri({ nome: 'Ada', nato: natoDa(78, -120), sesso: 'F', gruppo_sanguigno: '0 Rh+', allergie: 'Penicillina (scritta dal medico di base)', telefono: '06 0000001' }, 'madre');
  a.medico('Dott. Carlo Mauri', 'Medico di base', { di_base: 1, orari: 'lunedì, mercoledì e venerdì 9–12', note: 'Le ricette si chiedono per email.' });
  const conti = a.medico('Dott.ssa Elena Conti', 'Cardiologia', { preferito: 1, struttura: 'Ospedale di prova' }), riva = a.medico('Dott. Paolo Riva', 'Ortopedia');
  a.metti('contatti_emergenza', { id: nuovoId('em'), persona_id: a.P, ordine: 0, nome: 'Giorgio', legame: 'vicino', tel: '333 0000003', tel2: '' });

  const v1 = a.evento(f(-272), 'visita', 'Prima visita dal cardiologo', ['cardio'], { medico_id: conti, modalita: 'presenza', dove: 'Ospedale di prova', testo: 'Ci ha chiesto di misurare la pressione a casa per due settimane, di fare gli esami del sangue e un’ecografia del cuore.' });
  const s1 = a.evento(f(-255), 'esame', 'Esami del sangue', ['cardio', 'metab'], { origine_id: v1, dove: 'Laboratorio di prova' });
  const eco = a.evento(f(-248), 'imaging', 'Ecografia del cuore', ['cardio'], { origine_id: v1, dove: 'Ospedale di prova', testo: 'Referto ritirato e portato al controllo.' });
  const v2 = a.evento(f(-236), 'visita', 'Controllo dal cardiologo', ['cardio'], { origine_id: v1, medico_id: conti, modalita: 'presenza', dove: 'Ospedale di prova', testo: 'Ha guardato esami ed ecografia. Aggiunta l’atorvastatina la sera. Ci rivediamo con un prelievo nuovo.' });
  for (const e of [s1, eco]) a.guarda(v2, e);
  const s2 = a.evento(f(-44), 'esame', 'Prelievo di controllo', ['cardio', 'metab'], { origine_id: v2, dove: 'Laboratorio di prova' });
  a.evento(f(-38), 'nota', 'Giramento di testa', ['cardio'], { ora: '10:30', testo: 'Durata: pochi minuti. Alzandosi dalla poltrona. Annotato per dirlo al cardiologo.' });
  const v3 = a.evento(f(-30), 'visita', 'Controllo dal cardiologo', ['cardio'], { origine_id: s2, medico_id: conti, modalita: 'presenza', dove: 'Ospedale di prova', testo: 'Gli abbiamo raccontato del giramento di testa. Ha cambiato la dose del ramipril. Prelievo e controllo fra qualche mese.' });
  a.nome(v1, 'Cuore e pressione');
  const ctrl = a.impegno('Controllo dal cardiologo', 'visita', { data: f(38), ora: '11:00' }, ['cardio'], { origine_id: v3, medico_id: conti, dove: 'Ospedale di prova', accompagna: 'Tu', porta: 'Referto del prelievo\nLista delle medicine' });
  a.impegno('Prelievo di controllo', 'esame', { data: f(24), ora: '08:15' }, ['cardio', 'metab'], { origine_id: v3, per_id: ctrl, dove: 'Laboratorio di prova', preparazione: 'A digiuno, come scritto sul foglio del laboratorio.', porta: 'Impegnativa\nTessera sanitaria' });
  const press = a.diagnosi('Pressione alta', 'cardio', f(-272), v1, { stato: 'cronico', certezza: 'certo' }, [v2, v3]), col = a.diagnosi('Colesterolo alto', 'metab', f(-236), v2, { certezza: 'certo' });
  a.valore('Colesterolo LDL', 'ldl', 'metab', 'mg/dL', null, 116, [[f(-255), s1, 162], [f(-44), s2, 104]]);
  a.valore('Glicemia', 'glicemia', 'metab', 'mg/dL', 70, 100, [[f(-255), s1, 96], [f(-44), s2, 93]]);
  a.valore('Creatinina', 'creatinina', 'ureno', 'mg/dL', 0.5, 1.1, [[f(-255), s1, 0.9], [f(-44), s2, 0.9]]);
  const ram = a.cura('Ramipril', ['cardio'], { dose: '1 compressa (2,5 mg)', freq: 'ogni giorno', orari_json: '["08:00"]', unita: 'compresse', dal: f(-272), font_id: v1, problema_id: press, conteggio_q: 52, conteggio_data: g(-6) });
  a.metti('farmaci_fasi', { id: nuovoId('fas'), farmaco_id: ram, dal: f(-30), dose: '2 compresse (5 mg)', freq: 'ogni giorno', font_id: v3 });
  const ato = a.cura('Atorvastatina', ['metab'], { dose: '1 compressa (10 mg)', freq: 'ogni sera', orari_json: '["20:00"]', unita: 'compresse', dal: f(-236), font_id: v2, problema_id: col, conteggio_q: 12, conteggio_data: g(-6) });
  for (let n = 1; n <= 12; n++) for (const [m, h] of [[ram, '08:00'], [ato, '20:00']] as const) if (!(n === 5 && m === ato)) a.metti('dosi_prese', { farmaco_id: m, giorno: g(-n), slot: h, ts: `${g(-n)}T${h === '08:00' ? '07:10' : '19:05'}:00.000Z` });
  a.impegno('Rinnovare la ricetta dell’atorvastatina', 'altro', { entro: g(4) }, ['metab'], { note: 'Si chiede per email al medico di base.' });
  a.impegno('Visita dall’oculista', 'visita', { entro: g(45) }, ['vista'], { note: 'Da prenotare: l’ultima è di due anni fa.' });

  /* una storia finita: si ritrova anni dopo, con il giorno in cui è finita */
  const ps = a.evento(f(-1010), 'visita', 'Pronto soccorso: caduta in casa', ['ossa'], { genere: 'pronto_soccorso', dove: 'Ospedale di prova', testo: 'Scivolata in cucina, male al polso destro.' });
  const rx = a.evento(f(-1010), 'imaging', 'Radiografia del polso destro', ['ossa'], { origine_id: ps, dove: 'Ospedale di prova' });
  const o1 = a.evento(f(-1001), 'visita', 'Visita dall’ortopedico', ['ossa'], { origine_id: ps, medico_id: riva, modalita: 'presenza', testo: 'Gesso per quattro settimane, poi fisioterapia.' });
  a.guarda(o1, rx);
  const o2 = a.evento(f(-930), 'visita', 'Controllo dall’ortopedico', ['ossa'], { origine_id: o1, medico_id: riva, modalita: 'presenza', testo: 'Finita la fisioterapia: non servono altri controlli.' });
  a.nome(ps, 'Polso destro');
  a.metti('percorsi_conclusi', { radice_id: ps, persona_id: a.P, concluso: `${f(-930)}T00:00:00.000Z` });
  a.diagnosi('Frattura del polso destro', 'ossa', f(-1010), ps, { stato: 'risolto', risolta_il: f(-930), certezza: 'certo' }, [o1, o2]);

  return a.fine();
}

export function leo({ f, g, natoDa, apri, nuovoId }: Attrezzi): PersonaInventata {
  /* ------------------------------------------------------------------ Leo */
  const l = apri({ nome: 'Leo', nato: natoDa(6, -40), sesso: 'M', allergie: 'Pollini (visita dall’allergologa)' }, 'figlio');
  const serra = l.medico('Dott.ssa Anna Serra', 'Pediatria', { di_base: 1, preferito: 1, orari: 'martedì e giovedì 16–19, su appuntamento', note: 'Per le cose veloci si può scrivere un messaggio.' }), neri = l.medico('Dott.ssa Marta Neri', 'Allergologia', { struttura: 'Ospedale di prova' });
  l.metti('contatti_emergenza', { id: nuovoId('em'), persona_id: l.P, ordine: 0, nome: 'Ada', legame: 'nonna', tel: '06 0000001', tel2: '' });
  l.evento(f(-1500), 'visita', 'Bilancio di salute', ['generale'], { medico_id: serra, modalita: 'presenza', testo: 'Peso e altezza scritti sul libretto.' });
  const var1 = l.evento(f(-745), 'visita', 'Varicella', ['cute'], { medico_id: serra, modalita: 'telefono', testo: 'Sentita la pediatra al telefono. Sei giorni a casa dall’asilo.' });
  const bil = l.evento(f(-410), 'visita', 'Bilancio di salute', ['generale'], { medico_id: serra, modalita: 'presenza', testo: 'Controllati vista e udito. Segnato il prossimo bilancio.' });
  l.evento(f(-2050), 'visita', 'Vaccino: prima dose', ['generale'], { genere: 'vaccino', dove: 'Centro vaccinale di prova' });
  l.evento(f(-1830), 'visita', 'Vaccino: richiamo', ['generale'], { genere: 'vaccino', dove: 'Centro vaccinale di prova' });
  const p1 = l.evento(f(-235), 'visita', 'Dalla pediatra: tosse e naso chiuso', ['polmoni'], { medico_id: serra, modalita: 'presenza', testo: 'Succede ogni primavera, soprattutto al parco. Ha chiesto una visita dall’allergologa.' });
  const al1 = l.evento(f(-205), 'visita', 'Prima visita dall’allergologa', ['polmoni'], { origine_id: p1, medico_id: neri, modalita: 'presenza', dove: 'Ospedale di prova' });
  const test = l.evento(f(-205), 'esame', 'Test per le allergie sulla pelle', ['polmoni', 'cute'], { origine_id: al1, dove: 'Ospedale di prova' });
  const al2 = l.evento(f(-190), 'visita', 'Controllo dall’allergologa', ['polmoni'], { origine_id: al1, medico_id: neri, modalita: 'presenza', dove: 'Ospedale di prova', testo: 'Ci ha dato il foglio con cosa fare in primavera e quello per la scuola.' });
  l.guarda(al2, test);
  l.nome(p1, 'Allergia di primavera');
  const poll = l.diagnosi('Allergia ai pollini', 'polmoni', f(-190), al2, { certezza: 'certo' }, [al1]);
  l.diagnosi('Varicella', 'cute', f(-745), var1, { stato: 'risolto', risolta_il: f(-738), certezza: 'certo' });
  l.cura('Sciroppo per l’allergia', ['polmoni'], { dose: 'come scritto dalla pediatra', modo: 'bisogno', bisogno_se: 'ha tosse o naso chiuso in primavera', dal: f(-190), font_id: al2, problema_id: poll });
  l.evento(g(-19), 'nota', 'Febbre', ['generale'], { ora: '19:40', testo: 'Durata: due giorni. A casa da scuola lunedì e martedì.' });
  l.impegno('Portare a scuola il foglio per le medicine', 'certificato', { entro: g(6) }, ['polmoni', 'certif'], { origine_id: al2, note: 'Firmato dalla pediatra, con la confezione nuova. Si rifà ogni anno.' });
  l.impegno('Bilancio di salute dei 6 anni', 'visita', { data: f(13), ora: '16:30' }, ['generale'], { origine_id: bil, medico_id: serra, porta: 'Libretto\nTessera sanitaria', domande: 'Può ricominciare nuoto?' });
  l.impegno('Vaccino: richiamo', 'vaccino', { entro: g(60) }, ['generale'], { note: 'È arrivata la lettera del centro vaccinale: da prenotare.' });
  l.impegno('Certificato per il nuoto', 'certificato', { entro: g(28) }, ['certif']);
  return l.fine();
}
