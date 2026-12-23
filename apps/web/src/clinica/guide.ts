/*
 * Le guide «Come si fa» (rifatte il 23/12/2026). Una guida per ogni AZIONE; se cambia da caso a caso si sceglie «In che
 * caso sei?». Ogni caso è un percorso solo, dall'inizio alla fine: ogni passo parte dalla schermata lasciata da quello
 * prima. I passi non si scrivono qui: li scrive scripts/guide-schermate.py in guide-passi.json, facendoli davvero uno
 * dopo l'altro con persone inventate (regola 1). Quello che NON è il passo dopo (un'altra strada, un'alternativa, dove
 * si vede il risultato) non ha un numero: sta in ACCANTO, sotto i passi.
 */
import type { Fenotipo } from '@quadro/shared';
import PASSI from './guide-passi.json';

/** `img`: la schermata. `tit`: il titolo della finestra in cui ci si trova (lo usa il test). */
export type Passo = { t: string; s?: string; img: string; tit?: string };
/** Una situazione dentro un'azione. `cerca`: altre parole con cui uno la cercherebbe. */
export type Caso = { id: string; ico: string; t: string; s: string; cerca?: string };
/** «Prova adesso»: apre il ＋ già al punto giusto (la stessa forma di Richiesta in Modulo.tsx) */
export type Prova = { cosa: string; id: null; tempo?: 'fatto' | 'dafare' };
export type Guida = {
  id: string; t: string; s: string; ico: string; gruppo: string; cerca?: string; casi?: Caso[]; prova?: Prova; nota?: string;
  /** una funzione che ancora non c'è per tutti: si vede, con lo stesso avviso del ＋ */ nonAttiva?: boolean;
};

export type TemaGuida = 'scuro' | 'chiaro';
/** La schermata vera, nel tema scelto dall'utente. */
export const schermata = (img: string, tema: TemaGuida) => `/guide/${tema}/${img}.webp`;
/** I passi di una guida in un caso, in fila. */
export const passiDi = (g: Guida, caso?: Caso): Passo[] => (PASSI as Record<string, Passo[]>)[caso ? `${g.id}/${caso.id}` : g.id] ?? [];

/** Ciò che sta accanto ai passi, senza numero. `vai`: un'altra guida. */
export type Accanto = { dove: 'dopo' | 'anche' | 'invece'; t: string; s?: string; vai?: string };
export const TITOLI_ACCANTO: Record<Accanto['dove'], string> = { dopo: 'Dopo', anche: 'Ci arrivi anche così', invece: 'Se invece…' };
const dopo = (t: string, s = '', vai?: string): Accanto => ({ dove: 'dopo', t, s, ...(vai ? { vai } : {}) });
const anche = (t: string, s = '', vai?: string): Accanto => ({ ...dopo(t, s, vai), dove: 'anche' });
const invece = (t: string, s = '', vai?: string): Accanto => ({ ...dopo(t, s, vai), dove: 'invece' });
const OSPEDALE = invece('Si fa in ospedale, a cicli', 'per esempio la chemio', 'ospedale');
/** Per «guida» (vale per tutti i suoi casi) o per «guida/caso». */
const ACCANTO: Record<string, Accanto[]> = {
  'persona/email': [invece('Non ha una email', 'firma col dito sul tuo telefono', 'persona/firma'), invece('Non decide da sé', 'serve la nomina del giudice', 'persona/tutore')],
  segui: [dopo('Nel ＋ le voci che ti servono vengono prima', 'le altre restano tutte, più sotto')],
  'segui/cicli': [dopo('Il giorno del ciclo compare in cima a Oggi', 'quando nella scheda c’è una terapia a cicli'), invece('La terapia non è ancora scritta', '', 'ospedale')],
  'visita/ambulatorio': [invece('Era già segnata fra le cose da fare', 'non serve scriverla di nuovo', 'andata/fatta')],
  visitadafare: [dopo('La trovi in Oggi, sulla linea')],
  'visitadafare/fissata': [invece('L’avevi già scritta, da prenotare', '', 'visitadafare/prenotata')],
  'visitadafare/prenotare': [dopo('Quando hai il giorno', '', 'visitadafare/prenotata')],
  esame: [dopo('Quando è stato fatto', '', 'andata/fatta')],
  'esame/analisi': [invece('Va fatto prima di una visita', 'così restano legati', 'esame/porta')],
  'esame/strumentale': [invece('Va fatto prima di una visita', 'così restano legati', 'esame/porta')],
  andata: [anche('Tieni premuto sulla cosa, in Oggi', 'poi tocca «Com’è andata?»')],
  'esito/referto': [anche('Dal ＋, con «Un documento»', '', 'documento/referto'), invece('L’esame non c’è ancora in Quadro', '', 'esito/nuovo')],
  'esito/valori': [invece('L’esame non c’è ancora in Quadro', '', 'esito/nuovo')],
  medicina: [OSPEDALE],
  'cambiamedicina/dose': [invece('Era scritta male fin dall’inizio', 'si corregge e basta', 'cambiamedicina/errore')],
  'cambiamedicina/errore': [invece('La dose è cambiata davvero', 'quella di prima resta nella storia', 'cambiamedicina/dose')],
  ospedale: [dopo('Se una seduta viene rinviata', '', 'rinvio')],
  'sintomo/corso': [dopo('Aggiornare come va', '', 'sintomo/come'), dopo('Quando è passato', '', 'sintomo/chiudi')],
  percorsi: [dopo('Per collegare, spostare, unire o chiudere', '', 'cambiapercorso')],
  'documento/referto': [anche('Dalla scheda dell’esame', 'è già collegato', 'esito/referto')],
  'valore/uno': [invece('È scritto in un referto', '', 'valore/referto')],
  'diagnosi/medicine': [dopo('Collegare una visita o un esame', '', 'diagnosi/referti')],
  'diagnosi/referti': [dopo('Collegare una medicina', '', 'diagnosi/medicine')],
  famiglia: [dopo('Per cambiare o togliere un accesso', '', 'accessi')],
  'emergenza/stampare': [invece('Manca qualcosa', '', 'emergenza/completare')],
  'dispositivo/attiva': [dopo('Entrare da un altro dispositivo', '', 'dispositivo/conferma')],
  'dispositivo/conferma': [invece('Non sei tu', 'sul telefono di sempre tocca «No, bloccalo»'), invece('Non hai più quel telefono', '', 'dispositivo/riserva')],
  'dispositivo/riserva': [invece('Non hai neanche il codice', '', 'dispositivo/tutto')],
  'dati/elimina': [invece('Vuoi prima una copia', '', 'dati/scheda')],
  'cestino/cosa': [invece('Non la trovi', 'riporta la scheda a un giorno', 'cestino/giorno')],
};
export const accantoA = (g: Guida, caso?: Caso): Accanto[] => [...(caso ? ACCANTO[`${g.id}/${caso.id}`] ?? [] : []), ...(ACCANTO[g.id] ?? [])];

export const GUIDE: Guida[] = [
  /* ------------------------------------------------------------ per cominciare */
  { id: 'persona', t: 'Aggiungere una persona', s: 'e avere il suo permesso', ico: '👤', gruppo: 'Per cominciare', cerca: 'nuova scheda permesso consenso bozza genitore madre padre',
    casi: [
      { id: 'io', ico: '🙂', t: 'Sono io', s: 'la mia scheda' },
      { id: 'email', ico: '📧', t: 'Decide da sé, e ha una email', s: 'conferma con un codice', cerca: 'mamma papà nonna moglie marito' },
      { id: 'firma', ico: '✍️', t: 'Decide da sé, senza email', s: 'firma col dito sul tuo telefono', cerca: 'anziano documento identità' },
      { id: 'modulo', ico: '📄', t: 'Decide da sé, ma è lontano', s: 'firma un modulo su carta', cerca: 'stampare carta' },
      { id: 'figlio', ico: '🧒', t: 'Mio figlio minorenne', s: 'decidi tu, come genitore', cerca: 'bambino bambina figlia' },
      { id: 'tutore', ico: '⚖️', t: 'Sono tutore o amministratore di sostegno', s: 'serve la nomina del giudice', cerca: 'tribunale decreto rappresentante legale demenza' },
    ] },
  { id: 'segui', t: 'Dire chi segui', s: 'così le voci utili vengono prima', ico: '🧭', gruppo: 'Per cominciare', cerca: 'profilo situazione fenotipo tipo di paziente',
    casi: [
      { id: 'anziana', ico: '👵', t: 'Una persona anziana', s: 'visite, medicine, chi la aiuta' },
      { id: 'tumore', ico: '🎗️', t: 'In cura per un tumore', s: 'terapie, day hospital, controlli', cerca: 'chemio oncologia' },
      { id: 'bambino', ico: '🧒', t: 'Un bambino o una bambina', s: 'vaccini, visite, scuola', cerca: 'figlio pediatra' },
      { id: 'disabilita', ico: '♿', t: 'Disabilità o bisogni complessi', s: 'ausili, terapie, certificati', cerca: 'invalidità 104' },
      { id: 'cronico', ico: '🔁', t: 'Una malattia che dura nel tempo', s: 'controlli e medicine ogni giorno', cerca: 'cronica diabete pressione' },
      { id: 'cicli', ico: '🔄', t: 'Terapie a cicli', s: 'a che giorno del ciclo siete' },
      { id: 'cambiare', ico: '✎', t: 'Più di una, o toglierne una', s: 'quando la situazione cambia', cerca: 'spegnere cambiare' },
    ] },
  { id: 'oggi', t: 'Leggere «Oggi»', s: 'cosa c’è da fare e quando', ico: '🏠', gruppo: 'Per cominciare', cerca: 'calendario agenda ritardo home',
    casi: [
      { id: 'leggere', ico: '👀', t: 'Cosa c’è da fare', s: 'in ritardo, oggi, nei prossimi giorni' },
      { id: 'veloce', ico: '👆', t: 'Fare prima, tenendo premuto', s: 'le azioni veloci' },
      { id: 'calendario', ico: '🗓️', t: 'Vedere il mese intero', s: 'giorno per giorno' },
    ] },
  { id: 'ai', t: 'Leggere un documento con l’AI', s: '', ico: '✨', gruppo: 'Per cominciare', nonAttiva: true, cerca: 'intelligenza artificiale foto referto' },

  /* ------------------------------------------------------------ visite ed esami */
  { id: 'visita', t: 'Scrivere una visita già fatta', s: 'anche al telefono, o in ospedale', ico: '🩺', gruppo: 'Visite ed esami', prova: { cosa: 'scegli', id: null, tempo: 'fatto' }, cerca: 'controllo medico specialista passata',
    casi: [
      { id: 'ambulatorio', ico: '🩺', t: 'Una visita dal medico', s: 'con quello che ha detto e deciso' },
      { id: 'mese', ico: '🗓️', t: 'Non ricordo il giorno', s: 'basta il mese', cerca: 'data vecchia' },
      { id: 'telefono', ico: '📞', t: 'L’ho sentito al telefono', s: 'o con un messaggio, per email, in video', cerca: 'chiamata whatsapp' },
      { id: 'ospedale', ico: '🚑', t: 'Pronto soccorso, ricovero o intervento', s: '', cerca: 'operazione dimissione 118' },
    ] },
  { id: 'visitadafare', t: 'Una visita da fare', s: 'prenotata o da prenotare', ico: '📅', gruppo: 'Visite ed esami', prova: { cosa: 'scegli', id: null, tempo: 'dafare' }, cerca: 'appuntamento prenotazione cup controllo promemoria',
    casi: [
      { id: 'fissata', ico: '📍', t: 'Ho già il giorno', s: 'con l’ora e il posto' },
      { id: 'prenotare', ico: '⏳', t: 'Devo ancora prenotarla', s: 'entro una data, o fra qualche mese', cerca: 'controllo fra sei mesi' },
      { id: 'nonso', ico: '🤷', t: 'Non si sa ancora quando', s: 'per esempio dopo gli esami' },
      { id: 'prenotata', ico: '📌', t: 'Era da prenotare, ora ho il giorno', s: '' },
    ] },
  { id: 'esame', t: 'Un esame da fare', s: 'con la ricetta e la preparazione', ico: '🩸', gruppo: 'Visite ed esami', prova: { cosa: 'scegli', id: null, tempo: 'dafare' }, cerca: 'impegnativa analisi prelievo ecografia tac risonanza digiuno',
    casi: [
      { id: 'analisi', ico: '🩸', t: 'Analisi del sangue o delle urine', s: '' },
      { id: 'strumentale', ico: '🧪', t: 'Ecografia, radiografia, TAC…', s: 'un esame strumentale', cerca: 'risonanza mammografia' },
      { id: 'porta', ico: '🎒', t: 'Va fatto prima di una visita', s: 'per portarlo al medico' },
    ] },
  { id: 'andata', t: 'Com’è andata?', s: 'fatta, rimandata, annullata', ico: '✅', gruppo: 'Visite ed esami', cerca: 'spostare annullare rinviare saltato disdetta',
    casi: [
      { id: 'fatta', ico: '✅', t: 'È stata fatta', s: '' },
      { id: 'rimandata', ico: '⏭️', t: 'È stata rimandata', s: 'con o senza il giorno nuovo' },
      { id: 'mai', ico: '⊘', t: 'Non si farà più', s: 'resta nella storia, con il motivo' },
      { id: 'sbaglio', ico: '🗑️', t: 'L’avevo scritta per sbaglio', s: 'si elimina' },
    ] },
  { id: 'esito', t: 'L’esito di un esame', s: 'il referto, i valori, o niente', ico: '📄', gruppo: 'Visite ed esami', cerca: 'referto risultato analisi arrivato portale fascicolo',
    casi: [
      { id: 'referto', ico: '📷', t: 'Ho il referto', s: 'una foto o un PDF' },
      { id: 'valori', ico: '📊', t: 'Voglio scrivere i valori', s: 'uno per uno, dal referto', cerca: 'glicemia colesterolo emoglobina' },
      { id: 'parole', ico: '💬', t: 'Mi basta la conclusione', s: 'due righe, senza file' },
      { id: 'portale', ico: '✓', t: 'L’ho letto sul portale', s: 'non ho niente da caricare' },
      { id: 'mai', ico: '✕', t: 'Non arriverà', s: 'perso, o esame annullato' },
      { id: 'nuovo', ico: '＋', t: 'L’esame non c’è ancora in Quadro', s: 'è già stato fatto', cerca: 'analisi fatte vecchie' },
    ] },
  { id: 'prepararsi', t: 'Prepararsi a una visita', s: 'cosa portare, cosa chiedere', ico: '🎒', gruppo: 'Visite ed esami', cerca: 'domande accompagna riepilogo foglio stampare',
    casi: [
      { id: 'portare', ico: '🎒', t: 'Cosa portare', s: 'documenti, esami, tessera' },
      { id: 'domande', ico: '❓', t: 'Le domande da fare', s: 'per non dimenticarle' },
      { id: 'accompagna', ico: '🚗', t: 'Chi accompagna', s: '' },
      { id: 'digiuno', ico: '🍽️', t: 'Digiuno e preparazione', s: '' },
      { id: 'foglio', ico: '🖨️', t: 'Un foglio da stampare', s: 'con tutto quello che serve' },
      { id: 'riepilogo', ico: '🏥', t: 'Il riepilogo per il medico', s: 'diagnosi, medicine, ultimi 30 giorni' },
    ] },

  /* ------------------------------------------------------------ medicine e cure */
  { id: 'medicina', t: 'Aggiungere una medicina', s: 'ogni giorno, a cicli, al bisogno…', ico: '💊', gruppo: 'Medicine e cure', prova: { cosa: 'scegli', id: null }, cerca: 'farmaco pastiglia compressa gocce pomata cerotto puntura insulina terapia medicazione',
    casi: [
      { id: 'giorno', ico: '☀️', t: 'Ogni giorno', s: 'anche più volte al giorno' },
      { id: 'giorni', ico: '📆', t: 'Alcuni giorni della settimana', s: 'per esempio lunedì e giovedì' },
      { id: 'settimana', ico: '7️⃣', t: 'Una volta a settimana', s: '' },
      { id: 'tot', ico: '⏳', t: 'Ogni tot giorni', s: 'ogni 2, ogni 3, ogni 10' },
      { id: 'cicli', ico: '🔄', t: 'A cicli', s: 'giorni sì e giorni no', cerca: 'ciclica pausa 21 7' },
      { id: 'mese', ico: '🗓️', t: 'Una volta al mese', s: '' },
      { id: 'legata', ico: '🔗', t: 'Legata a un’altra cura', s: 'per esempio il giorno dopo un’altra' },
      { id: 'volta', ico: '1️⃣', t: 'Una volta sola', s: 'in un giorno preciso' },
      { id: 'bisogno', ico: '🙋', t: 'Solo al bisogno', s: 'se ha dolore, se ha la febbre' },
    ] },
  { id: 'cambiamedicina', t: 'Cambiare una medicina', s: 'la dose, gli orari, o smetterla', ico: '✎', gruppo: 'Medicine e cure', cerca: 'aumentare diminuire scalare sospendere interrompere modificare farmaco',
    casi: [
      { id: 'dose', ico: '💧', t: 'È cambiata la dose', s: 'quella di prima resta nella storia' },
      { id: 'ritmo', ico: '🔁', t: 'Sono cambiati i giorni o gli orari', s: '' },
      { id: 'smette', ico: '⏸️', t: 'Ha smesso di prenderla', s: '' },
      { id: 'errore', ico: '✏️', t: 'Era scritta male', s: 'si corregge senza lasciare traccia', cerca: 'sbagliato correggere' },
    ] },
  { id: 'dose', t: 'Segnare una dose presa', s: 'e annullare se è sbagliata', ico: '☑️', gruppo: 'Medicine e cure', cerca: 'presa dimenticata' },
  { id: 'ospedale', t: 'Una terapia in ospedale, a cicli', s: 'chemio, radio, infusioni', ico: '🏥', gruppo: 'Medicine e cure', prova: { cosa: 'scegli', id: null }, cerca: 'chemioterapia immunoterapia radioterapia day hospital flebo sedute biologico ferro',
    casi: [
      { id: 'uno', ico: '🔁', t: 'Un giorno ogni tanto', s: 'per esempio ogni 21 giorni' },
      { id: 'piu', ico: '📆', t: 'Più giorni in ogni ciclo', s: 'per esempio il giorno 1 e il giorno 8' },
      { id: 'feriali', ico: '🗓️', t: 'Tutti i giorni feriali', s: 'di solito la radioterapia' },
      { id: 'volta', ico: '❔', t: 'Lo decidono di volta in volta', s: '' },
    ] },
  { id: 'rinvio', t: 'Una seduta è stata rinviata', s: 'e cosa succede al resto', ico: '↪️', gruppo: 'Medicine e cure', cerca: 'chemio spostata rimandata ciclo globuli bianchi',
    casi: [
      { id: 'so', ico: '📅', t: 'So il giorno nuovo', s: '' },
      { id: 'nonso', ico: '⏳', t: 'Non lo so ancora', s: 'resta da fissare' },
    ] },
  { id: 'sintomo', t: 'Un sintomo o un episodio', s: 'scriverlo, seguirlo, chiuderlo', ico: '⚡', gruppo: 'Medicine e cure', prova: { cosa: 'scegli', id: null, tempo: 'fatto' }, cerca: 'dolore febbre caduta nausea vertigini diario mal di testa',
    casi: [
      { id: 'finito', ico: '📝', t: 'È successo, ed è passato', s: '' },
      { id: 'corso', ico: '▶️', t: 'È ancora in corso', s: '' },
      { id: 'medicina', ico: '💊', t: 'Ha preso una medicina per questo', s: 'una sua, o una nuova' },
      { id: 'come', ico: '📈', t: 'Aggiornare come va', s: 'meglio, uguale, peggio' },
      { id: 'chiudi', ico: '✅', t: 'Ora è passato', s: 'chiuderlo' },
    ] },

  /* ------------------------------------------------------------ percorsi */
  { id: 'percorsi', t: 'Capire i percorsi', s: 'ogni linea è una storia', ico: '🛤️', gruppo: 'Percorsi', cerca: 'linea fermata metro storia' },
  { id: 'cambiapercorso', t: 'Cambiare un percorso', s: 'collegare, spostare, unire, chiudere', ico: '🔀', gruppo: 'Percorsi', cerca: 'staccare separare concludere riaprire sbagliato fusione',
    casi: [
      { id: 'collegare', ico: '🔗', t: 'Collegare una cosa a un’altra', s: 'resta dov’è, e aggiungi un legame', cerca: 'due percorsi' },
      { id: 'spostare', ico: '↪️', t: 'È nel percorso sbagliato', s: 'spostarla' },
      { id: 'staccare', ico: '✂️', t: 'Non c’entra con quello prima', s: 'staccarla' },
      { id: 'comune', ico: '🔀', t: 'Un passo vale per due percorsi', s: 'per esempio un esame chiesto da due medici' },
      { id: 'unire', ico: '🧩', t: 'Due percorsi sono lo stesso', s: 'unirli' },
      { id: 'chiudere', ico: '✓', t: 'È finito', s: 'chiuderlo' },
      { id: 'riaprire', ico: '↺', t: 'Riaprire un percorso chiuso', s: '' },
    ] },
  { id: 'doppione', t: 'La stessa cosa scritta due volte', s: 'unire due registrazioni', ico: '⧉', gruppo: 'Percorsi', cerca: 'doppione duplicato copia' },

  /* ------------------------------------------------------------ documenti e valori */
  { id: 'documento', t: 'Caricare un documento', s: 'referto, ricetta, esenzione', ico: '📷', gruppo: 'Documenti e valori', prova: { cosa: 'documento', id: null }, cerca: 'foto pdf file allegare scansione',
    casi: [
      { id: 'referto', ico: '📄', t: 'Un referto', s: 'di una visita o di un esame', cerca: 'lettera dimissione' },
      { id: 'ricetta', ico: '📝', t: 'Un’impegnativa o una ricetta', s: '', cerca: 'prescrizione' },
      { id: 'tessera', ico: '🪪', t: 'Una tessera o un’esenzione', s: 'con la scadenza', cerca: 'invalidità 104 certificato tessera sanitaria' },
    ] },
  { id: 'cambiadocumento', t: 'Cambiare un documento', s: 'nome, posto, file, o toglierlo', ico: '🗂️', gruppo: 'Documenti e valori', cerca: 'rinominare titolo rinnovo scaduto sostituire eliminare modificare',
    casi: [
      { id: 'nome', ico: '✎', t: 'Il nome, il tipo o la data', s: '' },
      { id: 'diche', ico: '🔗', t: 'È della visita o dell’esame sbagliato', s: '' },
      { id: 'file', ico: '⟳', t: 'È il file sbagliato, o si è rinnovato', s: '' },
      { id: 'elimina', ico: '🗑️', t: 'Non serve più', s: 'eliminarlo' },
    ] },
  { id: 'valore', t: 'Un valore', s: 'pressione, peso, glicemia…', ico: '📊', gruppo: 'Documenti e valori', prova: { cosa: 'valore', id: null }, cerca: 'misura temperatura febbre saturazione ossigeno grafico numero',
    casi: [
      { id: 'uno', ico: '🩺', t: 'L’ho misurato io', s: 'a casa, in farmacia, dal medico' },
      { id: 'referto', ico: '📄', t: 'Più valori da un referto', s: '', cerca: 'analisi del sangue' },
      { id: 'correggere', ico: '✎', t: 'Un numero è sbagliato', s: 'correggerlo' },
    ] },
  { id: 'diagnosi', t: 'Una diagnosi', s: 'aggiungerla, collegarla, chiuderla', ico: '🏷️', gruppo: 'Documenti e valori', prova: { cosa: 'condizioni', id: null }, cerca: 'malattia patologia condizione guarito quadro clinico',
    casi: [
      { id: 'nuova', ico: '＋', t: 'Una diagnosi già nota', s: 'quelle nuove si scrivono con la visita' },
      { id: 'medicine', ico: '💊', t: 'Collegare una medicina', s: 'quella che si prende per questo' },
      { id: 'referti', ico: '📄', t: 'Collegare una visita o un esame', s: 'così stanno insieme' },
      { id: 'passata', ico: '✔️', t: 'È passata', s: 'resta nella storia' },
    ] },

  /* ------------------------------------------------------------ con la famiglia */
  { id: 'famiglia', t: 'Far entrare qualcuno', s: 'un familiare, un medico…', ico: '👥', gruppo: 'Con la famiglia', cerca: 'invitare invito condividere badante sorella fratello',
    casi: [
      { id: 'amico', ico: '👪', t: 'Un familiare o un amico', s: 'aiuta, o guarda soltanto' },
      { id: 'medico', ico: '🩺', t: 'Un medico o chi la cura', s: 'di solito guarda soltanto', cerca: 'infermiere fisioterapista' },
      { id: 'emergenze', ico: '🆘', t: 'Qualcuno solo per le emergenze', s: 'un vicino, la scuola' },
      { id: 'lei', ico: '👤', t: 'La persona stessa', s: 'avrà il suo accesso e deciderà su tutti' },
      { id: 'rappresentante', ico: '⚖️', t: 'Il suo rappresentante legale', s: 'tutore, amministratore, l’altro genitore' },
    ] },
  { id: 'accessi', t: 'Cambiare chi vede la scheda', s: 'di più, di meno, o niente', ico: '👁️', gruppo: 'Con la famiglia', cerca: 'togliere accesso delegato permessi registro guardato uscire',
    casi: [
      { id: 'puo', ico: '✍️', t: 'Cosa può fare qualcuno', s: 'aiutare, guardare, decidere' },
      { id: 'togliere', ico: '🔒', t: 'Togliere qualcuno', s: 'non la vede più' },
      { id: 'uscire', ico: '🚪', t: 'Uscire io', s: '' },
      { id: 'guardato', ico: '🕘', t: 'Sapere chi l’ha guardata', s: 'ogni lettura resta scritta' },
    ] },
  { id: 'emergenza', t: 'Il foglio per le emergenze', s: 'allergie, medicine, chi chiamare', ico: '🚨', gruppo: 'Con la famiglia', cerca: '118 ambulanza gruppo sanguigno',
    casi: [
      { id: 'stampare', ico: '🖨️', t: 'Stamparlo o mostrarlo', s: '' },
      { id: 'completare', ico: '✎', t: 'Manca qualcosa', s: 'allergie, gruppo, telefoni' },
    ] },

  /* ------------------------------------------------------------ account e sicurezza */
  { id: 'dispositivo', t: 'Entrare da un altro dispositivo', s: 'o se hai perso il telefono', ico: '📱', gruppo: 'Account e sicurezza', cerca: 'computer telefono nuovo rubato perso codice riserva face id accesso password',
    casi: [
      { id: 'attiva', ico: '🔐', t: 'Prima: attivare Face ID', s: 'una volta sola, dal tuo telefono', cerca: 'impronta' },
      { id: 'conferma', ico: '✅', t: 'Ho ancora il mio telefono', s: 'confermi da lì' },
      { id: 'riserva', ico: '🗝️', t: 'Ho perso il telefono', s: 'ma ho il codice di riserva' },
      { id: 'tutto', ico: '⏳', t: 'Ho perso anche il codice', s: 'si rientra in tre giorni' },
    ] },
  { id: 'dati', t: 'Scaricare o cancellare i dati', s: 'una scheda, tutto, l’account', ico: '⬇️', gruppo: 'Account e sicurezza', cerca: 'esportare zip copia privacy eliminare chiudere',
    casi: [
      { id: 'scheda', ico: '⬇️', t: 'Scaricare una scheda', s: 'con i documenti originali' },
      { id: 'tutto', ico: '📦', t: 'Scaricare tutto', s: 'l’account e le tue schede' },
      { id: 'elimina', ico: '🗑️', t: 'Eliminare una scheda', s: '' },
      { id: 'account', ico: '🚪', t: 'Chiudere il mio account', s: '' },
    ] },
  { id: 'cestino', t: 'Rimettere una cosa tolta', s: 'per 30 giorni', ico: '↩️', gruppo: 'Account e sicurezza', cerca: 'cestino eliminato recuperare annullare sbaglio',
    casi: [
      { id: 'cosa', ico: '↩️', t: 'Una cosa sola', s: 'una visita, una medicina, un documento…' },
      { id: 'giorno', ico: '🕘', t: 'Tutta la scheda, com’era un giorno', s: 'se sono cambiate tante cose' },
    ] },
  { id: 'aiuto', t: 'Chiedere aiuto', s: 'a chi gestisce Quadro', ico: '🛟', gruppo: 'Account e sicurezza', cerca: 'assistenza problema errore supporto segnalare',
    casi: [
      { id: 'segnala', ico: '🐞', t: 'Segnalare un problema', s: 'o un’idea' },
      { id: 'assistenza', ico: '🧑‍🔧', t: 'Far vedere una cosa all’assistenza', s: 'decidi tu cosa e per quanto' },
    ] },
];
export const GRUPPI_GUIDE = ['Per cominciare', 'Visite ed esami', 'Medicine e cure', 'Percorsi', 'Documenti e valori', 'Con la famiglia', 'Account e sicurezza'];

/** Le guide che servono di più a chi segue qualcuno così: vengono in cima, sotto «Per chi segui». */
const PRIMA: Record<Fenotipo, string[]> = {
  anziano: ['medicina', 'emergenza', 'prepararsi'],
  oncologico: ['ospedale', 'rinvio', 'sintomo'],
  bambino: ['famiglia', 'visita', 'emergenza'],
  disabilita: ['documento', 'accessi', 'prepararsi'],
  cronico: ['medicina', 'valore', 'visitadafare'],
  cicli: ['ospedale', 'rinvio', 'medicina'],
};
export function guidePerChi(voci: Fenotipo[]): Guida[] {
  const id = [...new Set(voci.flatMap((v) => PRIMA[v] ?? []))].slice(0, 4);
  return id.map((x) => GUIDE.find((g) => g.id === x)!).filter(Boolean);
}

/* ---- la ricerca: per parole, in ogni ordine, senza badare ad accenti e maiuscole */
const piano = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ');
export type Trovata = { g: Guida; caso?: Caso };
/** «cicli» trova «Aggiungere una medicina › A cicli», «Una terapia in ospedale, a cicli»… Prima chi l'ha nel titolo. */
export function cercaGuide(testo: string): Trovata[] {
  const parole = piano(testo).split(/\s+/).filter((x) => x.length > 1);
  if (!parole.length) return [];
  const fuori: (Trovata & { voto: number })[] = [];
  const voto = (forte: string, debole: string) => {
    const f = piano(forte), d = `${f} ${piano(debole)}`;
    if (!parole.every((x) => d.includes(x))) return 0;
    return parole.every((x) => f.includes(x)) ? 2 : 1;
  };
  for (const g of GUIDE) {
    const v = voto(g.t, `${g.s} ${g.cerca ?? ''}`);
    if (v) fuori.push({ g, voto: v + 0.5 });
    for (const caso of g.casi ?? []) {
      const c = voto(caso.t, `${caso.s} ${caso.cerca ?? ''} ${g.t} ${g.cerca ?? ''}`), daSolo = voto(caso.t, `${caso.s} ${caso.cerca ?? ''}`);
      if (c && (daSolo || !v)) fuori.push({ g, caso, voto: Math.max(c, daSolo) });
    }
  }
  return fuori.sort((a, b) => b.voto - a.voto).slice(0, 12).map(({ g, caso }) => (caso ? { g, caso } : { g }));
}

/** Da «guida» o «guida/caso» (così si scrive nei «?» dell'app) alla guida giusta, già sul caso giusto. */
export function trovaGuida(id: string): Trovata | undefined {
  const [a, b] = id.split('/'), g = GUIDE.find((x) => x.id === a), caso = g?.casi?.find((x) => x.id === b);
  return g ? (caso ? { g, caso } : { g }) : undefined;
}

/* ---- il «?» di ogni schermata: quale guida serve QUI */
/** Da un modulo aperto (`cosa` di Richiesta). Vuoto = nessun «?» (le guide stesse, il ＋ che ha il suo). */
export function guidaDelModulo(cosa: string, id: string | null): string {
  const [base = '', sotto = ''] = cosa.split(':');
  if (['guide', 'scegli'].includes(base)) return '';
  if (id !== null) {
    const m: Record<string, string> = { collega: 'cambiapercorso', documento: 'cambiadocumento', farmaci: 'cambiamedicina/errore', condizioni: 'diagnosi', analiti: 'valore', pannelli: 'valore', misure: 'valore/correggere', prescrizioni: 'visita/ambulatorio', fasi: 'cambiamedicina', terapie: 'ospedale',
      agenda: 'andata' };
    if (base === 'eventi') return sotto === 'valori' ? 'esito/valori' : sotto === 'fatto' ? 'sintomo/medicina' : 'cambiapercorso';
    return m[base] ?? '';
  }
  if (/^farmaci:terapia/.test(cosa) || base === 'terapie') return 'ospedale';
  if (/^(nota|fatta-nota)/.test(base)) return 'sintomo';
  if (/^(sentito|sentire|fatta-sentito|dafare-sentito)/.test(base)) return base.startsWith('senti') && base !== 'sentire' ? 'visita/telefono' : base === 'fatta-sentito' ? 'visita/telefono' : 'visitadafare';
  if (/^(fatta-(ps|pronto|ricovero|intervento))/.test(base)) return 'visita/ospedale';
  if (/^(da-esame|esame-da)/.test(base)) return 'esame/analisi';
  if (/^imaging-da/.test(base)) return 'esame/strumentale';
  if (/^(da-visita|visita-da|dafare-|promemoria)/.test(base)) return 'visitadafare';
  if (/^(esame|imaging)/.test(base)) return 'esito/nuovo';
  if (/^(visita|racconta|fatta-)/.test(base)) return 'visita';
  const n: Record<string, string> = { farmaci: 'medicina', documento: 'documento', valore: 'valore/uno', condizioni: 'diagnosi/nuova', andata: 'andata', prepararsi: 'prepararsi', foglio: 'prepararsi/foglio', seduta: 'rinvio', decidi: 'rinvio', primadopo: 'esame/porta', riunisci: 'cambiapercorso',
    'chi-segui': 'segui', 'cosa-segui': 'segui', emergenza: 'emergenza', profilo: 'emergenza/completare', segnala: 'aiuto/segnala', assistenza: 'aiuto/assistenza' };
  return n[base] ?? '';
}
/** Da un pannello aperto (la scheda di una cosa). `tipo`: che evento è. */
export function guidaDelPannello(cosa: string, tipo = ''): string {
  if (cosa === 'evento') return tipo === 'esame' || tipo === 'imaging' ? 'esito' : tipo === 'nota' ? 'sintomo/come' : 'cambiapercorso';
  const m: Record<string, string> = { impegno: 'andata', percorso: 'cambiapercorso', collega: 'cambiapercorso', valore: 'valore/correggere', farmaco: 'cambiamedicina', quadro: 'diagnosi', condizione: 'diagnosi', terapia: 'rinvio', riepilogo: 'prepararsi/riepilogo', cronologia: 'cestino' };
  return m[cosa] ?? '';
}
