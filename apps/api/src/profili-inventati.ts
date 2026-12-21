/*
 * Profili inventati per provare i fenotipi (19/12/2026), SOLO fuori da produzione: per ogni voce di «Chi segui?» una persona
 * con una storia che la fa riconoscere. NIENTE di vero (regola 1), date contate da oggi. I testi dicono cosa è successo,
 * mai cosa fare, e non giudicano valori (regola 5); dosi solo «come scritto dal medico».
 */
import type { Fenotipo } from '@quadro/shared';
import { ada, leo, type Attrezzi, type PersonaInventata } from './famiglia-inventata';

/** Marta, 58 anni: un tumore al seno, l'intervento, la chemioterapia in day hospital ogni tre settimane. */
function marta({ f, g, natoDa, apri, nuovoId }: Attrezzi): PersonaInventata {
  const m = apri({ nome: 'Marta', nato: natoDa(58, -200), sesso: 'F', gruppo_sanguigno: 'A Rh+', telefono: '06 0000011' }, 'madre');
  m.medico('Dott.ssa Giulia Ferri', 'Medico di base', { di_base: 1, orari: 'dal lunedì al venerdì 9–12' });
  const onco = m.medico('Dott. Marco Sala', 'Oncologia', { preferito: 1, struttura: 'Ospedale di prova', note: 'Day hospital al secondo piano.' });
  const chir = m.medico('Dott.ssa Laura Bassi', 'Chirurgia senologica', { struttura: 'Ospedale di prova' });
  const mx = m.evento(f(-150), 'imaging', 'Mammografia di controllo', ['cute'], { dove: 'Centro di prova', testo: 'Chiamata per un approfondimento.' });
  const bio = m.evento(f(-140), 'esame', 'Biopsia', ['cute'], { origine_id: mx, dove: 'Ospedale di prova' });
  const v1 = m.evento(f(-130), 'visita', 'Visita dalla chirurga', ['cute'], { origine_id: bio, medico_id: chir, modalita: 'presenza', testo: 'Spiegato l’intervento e i giorni di ricovero.' });
  m.guarda(v1, bio);
  const op = m.evento(f(-115), 'visita', 'Intervento al seno sinistro', ['cute'], { genere: 'intervento', origine_id: v1, dove: 'Ospedale di prova', data_fine: f(-112), testo: 'Tre giorni di ricovero.' });
  const v2 = m.evento(f(-100), 'visita', 'Prima visita dall’oncologo', ['cute'], { origine_id: op, medico_id: onco, modalita: 'presenza', testo: 'Deciso il piano: sei cicli, uno ogni tre settimane, con gli esami del sangue prima di ognuno.' });
  m.nome(mx, 'Tumore al seno');
  m.diagnosi('Tumore al seno sinistro', 'cute', f(-130), v1, { certezza: 'certo' }, [op, v2]);
  /* 0060: la terapia a cicli, con lo schema: quattro cicli fatti, il quinto in agenda, il sesto solo previsto */
  const te = nuovoId('te');
  m.metti('terapie', { id: te, persona_id: m.P, nome: 'Chemioterapia', genere: 'chemio', farmaci: 'Come scritto nella lettera del day hospital (nomi e dosi si ricopiano da lì).', ritmo: 'ogni', ogni: 21, cicli: 6, dal: g(-75),
    ora: '09:00', dove: 'Ospedale di prova', accompagna: 'Tu', medico_id: onco, origine_id: v2, creato: `${g(-100)}T10:00:00.000Z` });
  m.metti('terapia_prima', { id: nuovoId('tp'), persona_id: m.P, terapia_id: te, tit: 'Esami del sangue', tipo: 'esame', giorni: 2 });
  const seduta = (ciclo: number, data: string, x: Record<string, unknown> = {}) => m.metti('terapia_sedute', { id: nuovoId('se'), persona_id: m.P, terapia_id: te, ciclo, giorno: 1, data, ...x });
  [75, 54, 33, 12].forEach((n, i) => {
    const es = m.evento(g(-n - 2), 'esame', 'Esami del sangue', ['sangue'], { origine_id: v2, dove: 'Laboratorio di prova' });
    const ev = m.evento(g(-n), 'terapia', `Chemioterapia, ciclo ${i + 1}`, ['cute'], { origine_id: v2, medico_id: onco, dove: 'Ospedale di prova', testo: 'Seduta fatta. Riposo il giorno dopo.' });
    m.guarda(ev, es);
    m.metti('esiti_evento', { evento_id: es, persona_id: m.P, stato: 'ricevuto', segnato: `${g(-n - 1)}T10:00:00.000Z` });
    seduta(i + 1, g(-n), { evento_id: ev });
  });
  const nausea = m.cura('Medicina per la nausea', ['gastro'], { dose: '1 compressa', freq: 'ogni giorno', orari_json: '["08:00","20:00"]', dal: g(-75), font_id: v2 });
  m.metti('terapia_medicine', { id: nuovoId('tm'), persona_id: m.P, terapia_id: te, farmaco_id: nausea, dopo: 1, per: 3 });
  m.evento(g(-41), 'visita', 'Visita con l’oncologo', ['cute'], { origine_id: v2, medico_id: onco, modalita: 'presenza', testo: 'Ci ha chiesto come vanno i giorni dopo la seduta. Avanti con il piano.' });
  m.evento(g(-72), 'nota', 'Nausea', ['gastro'], { origine_id: v2, testo: 'Due giorni, soprattutto la mattina.' });
  m.evento(g(-10), 'nota', 'Stanchezza', ['generale'], { origine_id: v2, testo: 'Due giorni sul divano dopo la seduta. Annotato per dirlo all’oncologo.' });
  const c5 = m.impegno('Chemioterapia, ciclo 5', 'terapia', { data: g(9), ora: '09:00' }, ['cute'], { origine_id: v2, medico_id: onco, dove: 'Ospedale di prova', accompagna: 'Tu', porta: 'Esami del sangue\nTessera sanitaria' });
  m.impegno('Esami del sangue', 'esame', { data: g(7), ora: '08:00' }, ['sangue'], { origine_id: v2, per_id: c5, dove: 'Laboratorio di prova' });
  seduta(5, g(9), { scadenza_id: c5 });
  seduta(6, g(30));
  m.impegno('Visita di controllo dall’oncologo', 'visita', { entro: g(40) }, ['cute'], { origine_id: v2, medico_id: onco });
  return m.fine();
}

/** Tommaso, 24 anni: una disabilità motoria dalla nascita; fisioterapia, ausili, certificati da rinnovare. */
function tommaso({ f, g, natoDa, apri }: Attrezzi): PersonaInventata {
  const t = apri({ nome: 'Tommaso', nato: natoDa(24, -80), sesso: 'M', telefono: '06 0000012' }, 'figlio');
  t.medico('Dott. Luca Neri', 'Medico di base', { di_base: 1 });
  const neuro = t.medico('Dott.ssa Sara Villa', 'Neurologia', { preferito: 1, struttura: 'Ospedale di prova' });
  const fisio = t.medico('Centro di riabilitazione di prova', 'Fisioterapia', { note: 'Martedì e venerdì alle 15.' });
  const v = t.evento(f(-400), 'visita', 'Controllo dalla neurologa', ['neuro'], { medico_id: neuro, modalita: 'presenza', testo: 'Situazione come l’anno scorso. Continuare la fisioterapia.' });
  t.nome(v, 'Movimento e autonomia');
  t.diagnosi('Paralisi cerebrale infantile', 'neuro', natoDa(24, -80).slice(0, 10), v, { stato: 'cronico', certezza: 'certo' });
  for (let n = 1; n <= 8; n++) t.evento(f(-n * 7), 'visita', 'Fisioterapia', ['ossa'], { genere: 'fisioterapia', medico_id: fisio, modalita: 'presenza' });
  const cert = t.evento(f(-300), 'visita', 'Visita per l’invalidità civile', ['certif'], { genere: 'certificato', dove: 'Commissione di prova', testo: 'Verbale arrivato per posta dopo un mese.' });
  t.evento(f(-60), 'visita', 'Prescrizione della carrozzina nuova', ['ossa'], { genere: 'certificato', medico_id: neuro, testo: 'Domanda portata all’ufficio ausili.' });
  t.impegno('Ritirare la carrozzina nuova', 'altro', { entro: g(20) }, ['ossa'], { note: 'Chiamare prima l’ufficio ausili.' });
  t.impegno('Rinnovo del verbale di invalidità', 'certificato', { entro: g(70) }, ['certif'], { origine_id: cert });
  t.impegno('Controllo dalla neurologa', 'visita', { data: f(35), ora: '10:00' }, ['neuro'], { origine_id: v, medico_id: neuro });
  t.impegno('Fisioterapia', 'terapia', { data: g(2), ora: '15:00' }, ['ossa'], { medico_id: fisio });
  return t.fine();
}

/** Paolo, 52 anni: il diabete, una medicina ogni giorno, gli esami ogni tre mesi. */
function paolo({ f, g, natoDa, apri }: Attrezzi): PersonaInventata {
  const p = apri({ nome: 'Paolo', nato: natoDa(52, -30), sesso: 'M', gruppo_sanguigno: 'B Rh+', telefono: '06 0000013' }, 'padre');
  p.medico('Dott. Andrea Gatti', 'Medico di base', { di_base: 1 });
  const dia = p.medico('Dott.ssa Chiara Russo', 'Diabetologia', { preferito: 1, struttura: 'Centro antidiabetico di prova' });
  const v1 = p.evento(f(-380), 'visita', 'Prima visita dalla diabetologa', ['metab'], { medico_id: dia, modalita: 'presenza', testo: 'Spiegato come misurare la glicemia a casa.' });
  p.nome(v1, 'Diabete');
  const d = p.diagnosi('Diabete di tipo 2', 'metab', f(-380), v1, { stato: 'cronico', certezza: 'certo' });
  const esami: [string, string][] = [];
  let ultima = v1;
  for (const n of [365, 270, 180, 90]) {
    const e = p.evento(f(-n), 'esame', 'Esami del sangue di controllo', ['metab'], { origine_id: ultima, dove: 'Laboratorio di prova' });
    esami.push([f(-n), e]);
    ultima = p.evento(f(-n + 10), 'visita', 'Controllo dalla diabetologa', ['metab'], { origine_id: e, medico_id: dia, modalita: 'presenza' });
    p.guarda(ultima, e);
  }
  p.valore('Emoglobina glicata', 'hba1c', 'metab', 'mmol/mol', 20, 42, esami.map(([data, e], i) => [data, e, [58, 54, 51, 49][i]!]));
  p.valore('Glicemia', 'glicemia', 'metab', 'mg/dL', 70, 100, esami.map(([data, e], i) => [data, e, [142, 131, 126, 122][i]!]));
  const met = p.cura('Metformina', ['metab'], { dose: '1 compressa', freq: 'due volte al giorno', orari_json: '["08:00","20:00"]', unita: 'compresse', dal: f(-380), font_id: v1, problema_id: d });
  for (let n = 1; n <= 10; n++) for (const h of ['08:00', '20:00']) p.metti('dosi_prese', { farmaco_id: met, giorno: g(-n), slot: h, ts: `${g(-n)}T${h === '08:00' ? '07:20' : '19:30'}:00.000Z` });
  p.impegno('Esami del sangue di controllo', 'esame', { data: f(5), ora: '07:45' }, ['metab'], { origine_id: ultima, dove: 'Laboratorio di prova', preparazione: 'A digiuno, come scritto sul foglio del laboratorio.' });
  p.impegno('Visita dall’oculista per il fondo dell’occhio', 'visita', { entro: g(50) }, ['vista'], { note: 'Si fa una volta l’anno: l’ha chiesto la diabetologa.' });
  return p.fine();
}

/** La persona inventata che fa riconoscere un fenotipo. «cicli» è Marta, con le sedute a cicli. */
export function profiloInventato(fenotipo: Fenotipo, s: Attrezzi): PersonaInventata {
  switch (fenotipo) {
    case 'anziano': return ada(s);
    case 'bambino': return leo(s);
    case 'oncologico': case 'cicli': return marta(s);
    case 'disabilita': return tommaso(s);
    case 'cronico': return paolo(s);
  }
}
