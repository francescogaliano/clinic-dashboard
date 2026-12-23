/*
 * Le guide «Come si fa» (rifatte il 23/12/2026). Una guida per ogni AZIONE; se cambia da caso a caso si sceglie «In che
 * caso sei?» e cambiano solo i passi di quel caso: quelli in comune sono scritti una volta (`prima` e `dopo`).
 * Ogni passo ha la schermata vera, scura e chiara, con il riquadro rosso su ciò che si tocca: le scatta
 * scripts/guide-schermate.py, che FA davvero i passi con persone inventate (regola 1).
 * Quando cambia un percorso guidato cambia anche la sua guida: test/guide.test.ts controlla che le schermate ci siano
 * tutte e che le voci citate fra «» esistano nell'app.
 */
import type { Fenotipo } from '@quadro/shared';

export type Passo = { t: string; s: string; img: string };
/** Una situazione dentro un'azione. `cerca`: altre parole con cui uno la cercherebbe. */
export type Caso = { id: string; ico: string; t: string; s: string; passi: Passo[]; cerca?: string; /** senza i passi in comune dopo */ finisceQui?: boolean };
/** «Prova adesso»: apre il ＋ già al punto giusto (la stessa forma di Richiesta in Modulo.tsx) */
export type Prova = { cosa: string; id: null; tempo?: 'fatto' | 'dafare' };
export type Guida = {
  id: string; t: string; s: string; ico: string; gruppo: string; cerca?: string;
  prima: Passo[]; casi?: Caso[]; dopo?: Passo[]; prova?: Prova; nota?: string;
  /** una funzione che ancora non c'è per tutti: si vede, con lo stesso avviso del ＋ */ nonAttiva?: boolean;
};

export type TemaGuida = 'scuro' | 'chiaro';
/** La schermata vera, nel tema scelto dall'utente. */
export const schermata = (img: string, tema: TemaGuida) => `/guide/${tema}/${img}.webp`;
/** Tutti i passi di una guida in un caso, in fila. */
export const passiDi = (g: Guida, caso?: Caso): Passo[] => [...g.prima, ...(caso?.passi ?? []), ...(caso?.finisceQui ? [] : g.dopo ?? [])];

const p = (t: string, s: string, img: string): Passo => ({ t, s, img });

/* i passi che tornano in tante guide */
const PIU = p('Tocca ＋ in basso', 'c’è in ogni schermata', 'piu');
const SUCCESSO = p('Tocca «È già successo»', 'quello che è fatto e quello da fare stanno separati', 'gia-successo');
const DA_FARE = p('Tocca «C’è da fare»', 'prenotato, o ancora da prenotare', 'da-fare');
const SCHEDA = p('Tocca «Qualcosa per la sua scheda»', 'documenti, valori, diagnosi', 'per-la-scheda');
const MEDICINA = p('Tocca «Una medicina o una medicazione»', '', 'medicina');
const NOME = p('Tocca il nome in alto', 'si apre il menu della persona', 'nome');
const ARCHIVIO = p('Tocca «Archivio» in basso', '', 'archivio');
const CURE = p('Tocca «Cure» in basso', '', 'cure');
const ACCOUNT = p('Tocca il tuo cerchio in alto a destra', 'è il tuo account', 'account');
const APRI = p('Tocca «Apri ›»', '', 'apri');
const APRI_CAMBIA = p('In fondo, tocca «Apri e cambia»', '', 'apri-cambia');
const PRIVACY = p('Tocca «Privacy» in basso', '', 'privacy');

export const GUIDE: Guida[] = [
  /* ------------------------------------------------------------ per cominciare */
  { id: 'persona', t: 'Aggiungere una persona', s: 'e avere il suo permesso', ico: '👤', gruppo: 'Per cominciare', cerca: 'nuova scheda permesso consenso bozza genitore madre padre',
    prima: [NOME, p('Tocca «Segui un’altra persona»', '', 'persona-1')],
    casi: [
      { id: 'io', ico: '🙂', t: 'Sono io', s: 'la mia scheda', passi: [
        p('Scegli «Per me»', '', 'persona-io'), p('Scrivi i tuoi dati', 'con il codice fiscale la data di nascita arriva da sola', 'persona-io-dati'), p('Metti la spunta e tocca «Aggiungi»', '', 'persona-io-ok'),
        p('Tocca «Chiedi il permesso»', 'anche per te stesso: così resta scritto', 'permesso-io'), p('Leggi, poi «Ho letto: avanti»', 'dice cosa conserva Quadro, dove, e chi lo vede', 'permesso-leggi'),
        p('Tocca «Mandami il codice»', 'arriva alla tua email', 'permesso-io-codice'), p('Scrivi le 6 cifre', '', 'permesso-codice'), p('Tocca «Do il permesso»', 'da qui la scheda è attiva', 'permesso-do')] },
      { id: 'email', ico: '📧', t: 'Decide da sé, e ha una email', s: 'conferma con un codice', cerca: 'mamma papà nonna moglie marito', passi: [
        p('Scegli «Per un familiare che decide da sé»', '', 'persona-dase'), p('Scrivi i suoi dati', 'e chi è per te', 'persona-dase-dati'), p('Metti la spunta e tocca «Aggiungi»', '', 'persona-dase-ok'),
        p('Tocca «Chiedi il permesso»', 'finché non c’è, puoi scrivere solo i dati anagrafici', 'permesso-dase'), p('Scegli che decide da sé', 'poi Avanti', 'permesso-chi'),
        p('Scegli «Con un codice sulla sua email»', 'poi passagli il telefono: legge lui, con calma', 'permesso-email'), p('Scrivi la sua email', 'il codice arriva a lui, non a te', 'permesso-email-2'), p('Scrive il codice e dà il permesso', 'la scheda si attiva subito', 'permesso-codice')] },
      { id: 'firma', ico: '✍️', t: 'Decide da sé, senza email', s: 'firma col dito sul tuo telefono', cerca: 'anziano documento identità', passi: [
        p('Scegli «Per un familiare che decide da sé»', '', 'persona-dase'), p('Scrivi i suoi dati', 'e chi è per te', 'persona-dase-dati'), p('Metti la spunta e tocca «Aggiungi»', '', 'persona-dase-ok'),
        p('Tocca «Chiedi il permesso»', '', 'permesso-dase'), p('Scegli «Firmando col dito, qui con te»', 'poi legge, con te accanto', 'permesso-firma'), p('Firma nel riquadro', 'se viene male, «cancella» e rifà', 'permesso-firma-2'), p('Fotografa la sua carta d’identità', 'poi la spunta e «Salva il permesso»', 'permesso-firma-3')] },
      { id: 'modulo', ico: '📄', t: 'Decide da sé, ma è lontano', s: 'firma un modulo su carta', cerca: 'stampare carta', passi: [
        p('Scegli «Per un familiare che decide da sé»', '', 'persona-dase'), p('Scrivi i suoi dati', 'e chi è per te', 'persona-dase-dati'), p('Metti la spunta e tocca «Aggiungi»', '', 'persona-dase-ok'),
        p('Tocca «Chiedi il permesso»', '', 'permesso-dase'), p('Scegli «Con il modulo firmato»', '', 'permesso-modulo'), p('Scarica e stampa il modulo', 'il nome è già scritto, lui firma a penna', 'permesso-modulo-2'), p('Quando torna firmato, fotografalo', 'poi la spunta e «Salva il permesso»', 'permesso-modulo-3')] },
      { id: 'figlio', ico: '🧒', t: 'Mio figlio minorenne', s: 'decidi tu, come genitore', cerca: 'bambino bambina figlia', passi: [
        p('Scegli «Per mio figlio minorenne»', '', 'persona-figlio'), p('Scrivi i suoi dati', '', 'persona-figlio-dati'), p('Metti la spunta e tocca «Aggiungi»', 'dichiari di essere il genitore', 'persona-figlio-ok'),
        p('Tocca «Chiedi il permesso»', '', 'permesso-figlio'), p('Scegli «Un rappresentante legale»', 'sei tu', 'permesso-rapp-chi'), p('Metti la spunta «Sono il genitore di un minore»', 'poi stampi il modulo, lo firmi e lo fotografi', 'permesso-genitore')] },
      { id: 'tutore', ico: '⚖️', t: 'Sono tutore o amministratore di sostegno', s: 'serve la nomina del giudice', cerca: 'tribunale decreto rappresentante legale demenza', passi: [
        p('Scegli «Per chi rappresento legalmente»', '', 'persona-rapp'), p('Scrivi i suoi dati', 'e chi è per te', 'persona-rapp-dati'), p('Scrivi gli estremi della nomina', 'tribunale, numero e anno', 'persona-rapp-nomina'), p('Metti la spunta e tocca «Aggiungi»', '', 'persona-rapp-ok'),
        p('Tocca «Chiedi il permesso»', '', 'permesso-rapp'), p('Aggiungi la copia della nomina', 'e il modulo firmato da te', 'permesso-nomina')] },
    ] },
  { id: 'segui', t: 'Dire chi segui', s: 'così le voci utili vengono prima', ico: '🧭', gruppo: 'Per cominciare', cerca: 'profilo situazione fenotipo tipo di paziente',
    prima: [NOME, p('Tocca «Cosa segui»', '', 'segui-1')],
    casi: [
      { id: 'anziana', ico: '👵', t: 'Una persona anziana', s: 'visite, medicine, chi la aiuta', passi: [p('Accendi «Una persona anziana»', '', 'segui-anziana')] },
      { id: 'tumore', ico: '🎗️', t: 'In cura per un tumore', s: 'terapie, day hospital, controlli', cerca: 'chemio oncologia', passi: [p('Accendi «In cura per un tumore»', 'se la terapia è a cicli, accendi anche quella', 'segui-tumore')] },
      { id: 'bambino', ico: '🧒', t: 'Un bambino o una bambina', s: 'vaccini, visite, scuola', cerca: 'figlio pediatra', passi: [p('Accendi «Un bambino o una bambina»', '', 'segui-bambino')] },
      { id: 'disabilita', ico: '♿', t: 'Disabilità o bisogni complessi', s: 'ausili, terapie, certificati', cerca: 'invalidità 104', passi: [p('Accendi «Disabilità o bisogni complessi»', '', 'segui-disabilita')] },
      { id: 'cronico', ico: '🔁', t: 'Una malattia che dura nel tempo', s: 'controlli e medicine ogni giorno', cerca: 'cronica diabete pressione', passi: [p('Accendi «Una malattia che dura nel tempo»', '', 'segui-cronico')] },
      { id: 'cicli', ico: '🔄', t: 'Terapie a cicli', s: 'a che giorno del ciclo siete', passi: [p('Accendi «Terapie a cicli»', 'il giorno del ciclo compare in cima a Oggi', 'segui-cicli')] },
      { id: 'cambiare', ico: '✎', t: 'Più di una, o toglierne una', s: 'quando la situazione cambia', cerca: 'spegnere cambiare', passi: [p('Accendine quante servono', 'per toglierne una, toccala di nuovo', 'segui-anziana'), p('«Proponimi qualcosa» si può spegnere', 'sono righe in cima a Oggi, una alla volta', 'segui-proponi')] },
    ],
    dopo: [p('Nel ＋, quello che ti serve viene prima', 'le altre voci restano tutte, più sotto', 'segui-prima')] },
  { id: 'oggi', t: 'Leggere «Oggi»', s: 'cosa c’è da fare e quando', ico: '🏠', gruppo: 'Per cominciare', cerca: 'calendario agenda ritardo home',
    prima: [
      p('In alto, i tre numeri', 'cosa è in ritardo, cosa è per oggi, cosa arriva', 'oggi-numeri'), p('Tocca una cosa sulla linea', 'sotto compare la sua scheda', 'oggi-visita'), p('Da qui la segni fatta o la apri', '', 'oggi-scheda'),
      p('Tieni premuto per fare prima', 'funziona su ogni cosa della linea', 'oggi-lungo'), p('Si aprono le azioni veloci', 'cambiare giorno, collegare, dire com’è andata', 'oggi-lungo-2'), p('Tocca «Apri il calendario» per il mese intero', '', 'oggi-cal')] },
  { id: 'ai', t: 'Leggere un documento con l’AI', s: '', ico: '✨', gruppo: 'Per cominciare', nonAttiva: true, cerca: 'intelligenza artificiale foto referto',
    prima: [PIU, p('Tocca «Da un documento, con l’AI»', 'è la prima voce in alto', 'ai-1'), p('Per ora trovi questo avviso', 'intanto carica il documento e scrivi a mano', 'ai-2')] },

  /* ------------------------------------------------------------ visite ed esami */
  { id: 'visita', t: 'Scrivere una visita già fatta', s: 'anche al telefono, o in ospedale', ico: '🩺', gruppo: 'Visite ed esami', prova: { cosa: 'scegli', id: null, tempo: 'fatto' }, cerca: 'controllo medico specialista passata',
    prima: [PIU, SUCCESSO],
    casi: [
      { id: 'ambulatorio', ico: '🩺', t: 'Una visita dal medico', s: 'con quello che ha detto e deciso', passi: [
        p('Tocca «Una visita»', '', 'visita-1'), p('Scrivi che visita era, o scegline una', 'sotto ci sono quelle che hai già', 'visita-2'), p('Quando', 'oggi, ieri o un altro giorno', 'visita-3'), p('Chi l’ha fatta', 'uno dei tuoi medici, uno nuovo, o «Non lo so»', 'visita-4'),
        p('Dove va nella storia', 'Quadro propone il posto. Se va bene, Avanti', 'visita-5'), p('Cosa ha detto', 'a parole tue, si può saltare', 'visita-6'), p('Cosa ha deciso', 'medicine, esami, controlli: poi te li chiede uno per uno', 'visita-7')] },
      { id: 'mese', ico: '🗓️', t: 'Non ricordo il giorno', s: 'basta il mese', cerca: 'data vecchia', passi: [
        p('Tocca «Una visita»', '', 'visita-1'), p('Scrivi che visita era', '', 'visita-2'), p('Tocca «Non ricordo il giorno»', 'scegli solo il mese e l’anno', 'visita-mese')] },
      { id: 'telefono', ico: '📞', t: 'L’ho sentito al telefono', s: 'o con un messaggio, per email, in video', cerca: 'chiamata whatsapp', passi: [
        p('Tocca «Ho sentito il medico»', '', 'visita-tel'), p('Scegli come', 'poi per cosa, e cosa ha detto', 'visita-tel-2')] },
      { id: 'ospedale', ico: '🚑', t: 'Pronto soccorso, ricovero o intervento', s: '', cerca: 'operazione dimissione 118', passi: [
        p('Tocca la voce giusta', 'sono sotto «In ospedale»', 'visita-ps'), p('Scrivi per cosa', 'il resto è come una visita', 'visita-ps-2')] },
    ],
    dopo: [p('Ricontrolla e salva', 'prima di qui non si salva niente', 'visita-8')] },
  { id: 'visitadafare', t: 'Una visita da fare', s: 'prenotata o da prenotare', ico: '📅', gruppo: 'Visite ed esami', prova: { cosa: 'scegli', id: null, tempo: 'dafare' }, cerca: 'appuntamento prenotazione cup controllo promemoria',
    prima: [PIU, DA_FARE, p('Tocca «Una visita»', '', 'dafare-1'), p('Scrivi che visita è, o scegline una', '', 'dafare-2')],
    casi: [
      { id: 'fissata', ico: '📍', t: 'Ho già il giorno', s: 'con l’ora e il posto', passi: [p('Tocca «È già fissata»', '', 'dafare-fissata'), p('Scrivi il giorno e l’ora', '', 'dafare-fissata-2'), p('Chi, e dove', 'anche chi accompagna', 'dafare-chi')] },
      { id: 'prenotare', ico: '⏳', t: 'Devo ancora prenotarla', s: 'entro una data, o fra qualche mese', cerca: 'controllo fra sei mesi', passi: [p('Tocca «Da prenotare»', '', 'dafare-prenotare'), p('Scegli entro quando', 'un mese, tre, sei, o la data che vuoi', 'dafare-entro')] },
      { id: 'nonso', ico: '🤷', t: 'Non si sa ancora quando', s: 'per esempio dopo gli esami', passi: [p('Tocca «Non si sa ancora»', '', 'dafare-nonso'), p('Scegli da quale visita nasce', 'così resta al suo posto nella storia', 'dafare-nasce')] },
      { id: 'prenotata', ico: '📌', t: 'Era da prenotare, ora ho il giorno', s: '', finisceQui: true, passi: [p('Oppure: in «Oggi» tocca la visita', 'se l’avevi già scritta non serve il ＋', 'oggi-prenota'), p('Tocca «Ho prenotato»', '', 'prenotato'), p('Scrivi il giorno e l’ora, poi Salva', '', 'prenotato-2')] },
    ],
    dopo: [p('Cosa portare', 'si può saltare e fare dopo', 'dafare-porta'), p('Ricontrolla e salva', 'la trovi in Oggi', 'dafare-salva')] },
  { id: 'esame', t: 'Un esame da fare', s: 'con la ricetta e la preparazione', ico: '🩸', gruppo: 'Visite ed esami', prova: { cosa: 'scegli', id: null, tempo: 'dafare' }, cerca: 'impegnativa analisi prelievo ecografia tac risonanza digiuno',
    prima: [PIU, DA_FARE],
    casi: [
      { id: 'analisi', ico: '🩸', t: 'Analisi del sangue o delle urine', s: '', passi: [p('Tocca «Analisi»', '', 'esame-analisi'), p('Scrivi quali', 'anche più di una, come sulla ricetta', 'esame-analisi-2')] },
      { id: 'strumentale', ico: '🧪', t: 'Ecografia, radiografia, TAC…', s: 'un esame strumentale', cerca: 'risonanza mammografia', passi: [p('Tocca «Un esame strumentale»', '', 'esame-strum'), p('Scrivi quale', 'e di che parte', 'esame-strum-2')] },
      { id: 'porta', ico: '🎒', t: 'Va fatto prima di una visita', s: 'per portarlo al medico', finisceQui: true, passi: [p('Oppure: in «Oggi» tocca la visita', 'così i due restano legati', 'oggi-visita'), APRI, APRI_CAMBIA, p('Tocca «Una cosa da fare prima»', 'scrivi l’esame, e resta attaccato alla visita', 'esame-prima')] },
    ],
    dopo: [
      p('Quando', 'già fissato, da prenotare, o non si sa', 'esame-quando'), p('Se c’è la ricetta, «Lo dice la ricetta»', 'copi la lettera della priorità e il termine si calcola', 'esame-priorita'), p('Quale visita l’ha chiesto', 'se lo sai', 'esame-chiesto'),
      p('C’è la ricetta?', 'se manca, resta scritto che va chiesta', 'esame-ricetta'), p('Come prepararsi', 'digiuno, vescica piena, medicine da sospendere', 'esame-digiuno'), p('Ricontrolla e salva', '', 'esame-salva')] },
  { id: 'andata', t: 'Com’è andata?', s: 'fatta, rimandata, annullata', ico: '✅', gruppo: 'Visite ed esami', cerca: 'spostare annullare rinviare saltato disdetta',
    prima: [p('In «Oggi», tocca la visita o l’esame', '', 'oggi-esame')],
    casi: [
      { id: 'fatta', ico: '✅', t: 'È stata fatta', s: '', passi: [p('Tocca «Segna fatto»', '', 'andata-1'), p('Scegli il giorno', 'oggi, o nei giorni scorsi', 'andata-fatto'), p('Se c’è già il referto, mettilo', 'altrimenti «Non ancora»: te lo ricorda Quadro', 'andata-fatto-2')] },
      { id: 'rimandata', ico: '⏭️', t: 'È stata rimandata', s: 'con o senza il giorno nuovo', passi: [p('Tocca «Segna fatto»', '', 'andata-1'), p('Scegli «È rimandato»', '', 'andata-rimandata'), p('Hai già il giorno nuovo?', 'se no, torna fra le cose da prenotare', 'andata-rimandata-2')] },
      { id: 'mai', ico: '⊘', t: 'Non si farà più', s: 'resta nella storia, con il motivo', passi: [p('Tocca «Segna fatto»', '', 'andata-1'), p('Scegli «Non si farà più»', '', 'andata-non'), p('Scegli il motivo', 'si può sempre rimettere da fare', 'andata-non-2')] },
      { id: 'sbaglio', ico: '🗑️', t: 'L’avevo scritta per sbaglio', s: 'si elimina', passi: [APRI, APRI_CAMBIA, p('Tocca «Elimina»', 'per 30 giorni si può rimettere', 'andata-elimina')] },
    ] },
  { id: 'esito', t: 'L’esito di un esame', s: 'il referto, i valori, o niente', ico: '📄', gruppo: 'Visite ed esami', cerca: 'referto risultato analisi arrivato portale fascicolo',
    prima: [],
    casi: [
      { id: 'referto', ico: '📷', t: 'Ho il referto', s: 'una foto o un PDF', passi: [ARCHIVIO, p('Tocca l’esame', '', 'esito-cosa'), p('Tocca «esito»', 'è fra le cose che mancano', 'esito-1'), p('Tocca «È arrivato: carico il referto»', '', 'esito-carico'), p('Scegli la foto o il PDF', 'è già legato all’esame', 'esito-file')] },
      { id: 'valori', ico: '📊', t: 'Voglio scrivere i valori', s: 'uno per uno, dal referto', cerca: 'glicemia colesterolo emoglobina', passi: [ARCHIVIO, p('Tocca l’esame', '', 'esito-analisi'), p('Tocca «＋ Valore»', '', 'esito-valori'), p('Nome, numero e unità', 'copiali come sono stampati', 'esito-valori-2'), p('Un altro? «+ un valore»', 'Quadro riconosce l’esame e fa il grafico', 'esito-valori-3')] },
      { id: 'parole', ico: '💬', t: 'Mi basta la conclusione', s: 'due righe, senza file', passi: [ARCHIVIO, p('Tocca l’esame', '', 'esito-cosa'), p('Tocca «esito»', '', 'esito-1'), p('Tocca «La conclusione, a parole»', 'com’è scritta in fondo al referto', 'esito-parole')] },
      { id: 'portale', ico: '✓', t: 'L’ho letto sul portale', s: 'non ho niente da caricare', passi: [ARCHIVIO, p('Tocca l’esame', '', 'esito-cosa'), p('Tocca «esito»', '', 'esito-1'), p('Tocca «Arrivato, niente da caricare»', '', 'esito-portale')] },
      { id: 'mai', ico: '✕', t: 'Non arriverà', s: 'perso, o esame annullato', passi: [ARCHIVIO, p('Tocca l’esame', '', 'esito-cosa'), p('Tocca «esito»', '', 'esito-1'), p('Tocca «Non arriverà»', 'Quadro smette di chiedertelo', 'esito-mai')] },
      { id: 'nuovo', ico: '＋', t: 'L’esame non c’è ancora in Quadro', s: 'è già stato fatto', cerca: 'analisi fatte vecchie', passi: [PIU, SUCCESSO, p('Tocca «Analisi» o «Un esame strumentale»', '', 'esito-nuovo'), p('Scrivi quale', '', 'esito-nuovo-2'), p('Quando è stato fatto', 'conta il giorno dell’esame, non quello del referto', 'esito-nuovo-3'), p('Il referto o i valori', 'se non ci sono ancora, «Non ce l’ho ancora»', 'esito-nuovo-4'), p('Ricontrolla e salva', '', 'esito-nuovo-5')] },
    ] },
  { id: 'prepararsi', t: 'Prepararsi a una visita', s: 'cosa portare, cosa chiedere', ico: '🎒', gruppo: 'Visite ed esami', cerca: 'domande accompagna riepilogo foglio stampare',
    prima: [p('In «Oggi», tocca la visita', '', 'oggi-visita')],
    casi: [
      { id: 'portare', ico: '🎒', t: 'Cosa portare', s: 'documenti, esami, tessera', passi: [APRI, APRI_CAMBIA, p('Tocca «Prepararsi»', '', 'prepara-1'), p('Tocca «Da portare»', 'scegli dall’archivio, o scrivi', 'prepara-porta')] },
      { id: 'domande', ico: '❓', t: 'Le domande da fare', s: 'per non dimenticarle', passi: [APRI, APRI_CAMBIA, p('Tocca «Prepararsi»', '', 'prepara-1'), p('Tocca «Da chiedere»', 'una domanda per riga', 'prepara-chiede')] },
      { id: 'accompagna', ico: '🚗', t: 'Chi accompagna', s: '', passi: [APRI, APRI_CAMBIA, p('Tocca «Prepararsi»', '', 'prepara-1'), p('Tocca «Chi accompagna»', '', 'prepara-chi')] },
      { id: 'digiuno', ico: '🍽️', t: 'Digiuno e preparazione', s: '', passi: [APRI, APRI_CAMBIA, p('Tocca «Prepararsi»', '', 'prepara-1'), p('Tocca «Preparazione»', 'copiala dal foglio del centro', 'prepara-digiuno')] },
      { id: 'foglio', ico: '🖨️', t: 'Un foglio da stampare', s: 'con tutto quello che serve', passi: [APRI, APRI_CAMBIA, p('Tocca «Il foglio da portare»', '', 'prepara-foglio'), p('Tocca «Stampa»', 'o salvalo come PDF', 'prepara-foglio-2')] },
      { id: 'riepilogo', ico: '🏥', t: 'Il riepilogo per il medico', s: 'diagnosi, medicine, ultimi 30 giorni', passi: [p('Tocca «Riepilogo per il medico»', '', 'prepara-riepilogo'), p('Mostralo, stampalo o condividilo', '', 'prepara-riepilogo-2')] },
    ] },

  /* ------------------------------------------------------------ medicine e cure */
  { id: 'medicina', t: 'Aggiungere una medicina', s: 'ogni giorno, a cicli, al bisogno…', ico: '💊', gruppo: 'Medicine e cure', prova: { cosa: 'scegli', id: null }, cerca: 'farmaco pastiglia compressa gocce pomata cerotto puntura insulina terapia medicazione',
    prima: [PIU, MEDICINA, p('Tocca «A casa»', 'per quelle fatte in ospedale c’è un’altra guida', 'medicina-casa'), p('Scrivi il nome', 'com’è scritto sulla scatola', 'medicina-nome'), p('In cosa si conta', 'compresse, gocce, pomata: spesso è già scelto', 'medicina-unita')],
    casi: [
      { id: 'giorno', ico: '☀️', t: 'Ogni giorno', s: 'anche più volte al giorno', passi: [p('Scegli «Ogni giorno»', '', 'medicina-giorno')] },
      { id: 'giorni', ico: '📆', t: 'Alcuni giorni della settimana', s: 'per esempio lunedì e giovedì', passi: [p('Scegli «Alcuni giorni della settimana»', '', 'medicina-giorni'), p('Tocca i giorni', '', 'medicina-giorni-2')] },
      { id: 'settimana', ico: '7️⃣', t: 'Una volta a settimana', s: '', passi: [p('Scegli «Ogni settimana»', '', 'medicina-settimana'), p('Tocca il giorno', '', 'medicina-settimana-2')] },
      { id: 'tot', ico: '⏳', t: 'Ogni tot giorni', s: 'ogni 2, ogni 3, ogni 10', passi: [p('Scegli «Ogni tot giorni»', '', 'medicina-tot'), p('Scrivi ogni quanti', '', 'medicina-tot-2')] },
      { id: 'cicli', ico: '🔄', t: 'A cicli', s: 'giorni sì e giorni no', cerca: 'ciclica pausa 21 7', passi: [p('Scegli «A cicli»', '', 'medicina-cicli'), p('Scrivi i giorni sì e i giorni no', 'per esempio 21 sì e 7 no. Il ciclo parte dal giorno di inizio', 'medicina-cicli-2')] },
      { id: 'mese', ico: '🗓️', t: 'Una volta al mese', s: '', passi: [p('Scegli «Ogni mese»', '', 'medicina-mese'), p('Scrivi il giorno del mese', '', 'medicina-mese-2')] },
      { id: 'legata', ico: '🔗', t: 'Legata a un’altra cura', s: 'per esempio il giorno dopo un’altra', passi: [p('Scegli «Legata a un’altra cura»', '', 'medicina-legata'), p('A quale', '', 'medicina-legata-2'), p('Quanti giorni dopo', '', 'medicina-legata-3')] },
      { id: 'volta', ico: '1️⃣', t: 'Una volta sola', s: 'in un giorno preciso', passi: [p('Scegli «Una volta sola»', 'il giorno lo scegli fra poco', 'medicina-volta')] },
      { id: 'bisogno', ico: '🙋', t: 'Solo al bisogno', s: 'se ha dolore, se ha la febbre', passi: [p('Scegli «Solo al bisogno»', '', 'medicina-bisogno'), p('Quando serve', 'con le parole del medico', 'medicina-bisogno-2'), p('Quante al massimo', 'come ha detto il medico, o «non è scritto»', 'medicina-bisogno-3')] },
    ],
    dopo: [p('Quando nella giornata, e quanta', 'mattina, pranzo, sera, o un orario preciso', 'medicina-orari'), p('Da quando', 'e fino a quando, se c’è una fine', 'medicina-daquando'), p('Chi l’ha decisa', 'la visita, se è in Quadro', 'medicina-perche'), p('Ricontrolla e salva', 'puoi scrivere quante ne restano: ti avvisa prima che finiscano', 'medicina-salva')] },
  { id: 'cambiamedicina', t: 'Cambiare una medicina', s: 'la dose, gli orari, o smetterla', ico: '✎', gruppo: 'Medicine e cure', cerca: 'aumentare diminuire scalare sospendere interrompere modificare farmaco',
    prima: [CURE, p('Tocca la medicina', '', 'cure-medicina')],
    casi: [
      { id: 'dose', ico: '💧', t: 'È cambiata la dose', s: 'quella di prima resta nella storia', passi: [p('Tocca «Cambia la dose»', '', 'cambia-1'), p('Scegli «La dose»', '', 'cambia-dose'), p('Metti la quantità nuova', 'con − e +, o tocca il numero', 'cambia-dose-2'), p('Da quando vale', 'anche da un giorno futuro', 'cambia-dalgiorno'), p('Ricontrolla e salva', 'vedi il prima e il dopo', 'cambia-salva')] },
      { id: 'ritmo', ico: '🔁', t: 'Sono cambiati i giorni o gli orari', s: '', passi: [p('Tocca «Cambia la dose»', '', 'cambia-1'), p('Scegli «Il ritmo o gli orari»', '', 'cambia-ritmo'), p('Per cambiare i giorni, tocca il ritmo', 'se cambia solo l’ora, Avanti', 'cambia-ritmo-2'), p('Scegli i momenti della giornata', '', 'cambia-ritmo-3'), p('Da quando vale', '', 'cambia-dalgiorno'), p('Ricontrolla e salva', '', 'cambia-salva')] },
      { id: 'smette', ico: '⏸️', t: 'Ha smesso di prenderla', s: '', passi: [p('Tocca «Ha smesso di prenderla»', '', 'cambia-smette'), p('Il giorno e il motivo, poi «Sospendi»', 'resta nella storia e si può riprendere', 'cambia-smette-2')] },
      { id: 'errore', ico: '✏️', t: 'Era scritta male', s: 'si corregge senza lasciare traccia', cerca: 'sbagliato correggere', passi: [p('In fondo, tocca «Apri e cambia»', '', 'cambia-errore'), p('Tocca la riga sbagliata', 'nome, dose, giorno di inizio, quante ne restano', 'cambia-errore-2')] },
    ] },
  { id: 'dose', t: 'Segnare una dose presa', s: 'e annullare se è sbagliata', ico: '☑️', gruppo: 'Medicine e cure', cerca: 'presa dimenticata',
    prima: [p('In «Oggi», tocca «Medicine di oggi»', 'dice quante ne mancano', 'dose-1'), p('Tocca la medicina presa', 'il cerchio diventa verde', 'dose-2'), p('Sbagliato? Tocca «Annulla»', 'compare in basso subito dopo', 'dose-3')] },
  { id: 'ospedale', t: 'Una terapia in ospedale, a cicli', s: 'chemio, radio, infusioni', ico: '🏥', gruppo: 'Medicine e cure', prova: { cosa: 'scegli', id: null }, cerca: 'chemioterapia immunoterapia radioterapia day hospital flebo sedute biologico ferro',
    prima: [PIU, MEDICINA, p('Tocca «In ospedale, a cicli»', '', 'ospedale-dove'), p('Che terapia è', '', 'ospedale-genere')],
    casi: [
      { id: 'uno', ico: '🔁', t: 'Un giorno ogni tanto', s: 'per esempio ogni 21 giorni', passi: [p('Scegli «Un giorno ogni tanto»', '', 'ospedale-uno'), p('Ogni quanti giorni, quanti cicli, da quando', 'copiali dalla lettera', 'ospedale-uno-2')] },
      { id: 'piu', ico: '📆', t: 'Più giorni in ogni ciclo', s: 'per esempio il giorno 1 e il giorno 8', passi: [p('Scegli «Più giorni in ogni ciclo»', '', 'ospedale-piu'), p('Scrivi in quali giorni del ciclo', 'per esempio 1, 8', 'ospedale-piu-2')] },
      { id: 'feriali', ico: '🗓️', t: 'Tutti i giorni feriali', s: 'di solito la radioterapia', passi: [p('Scegli «Tutti i giorni feriali»', '', 'ospedale-feriali'), p('Quante sedute, e da quando', '', 'ospedale-feriali-2')] },
      { id: 'volta', ico: '❔', t: 'Lo decidono di volta in volta', s: '', passi: [p('Scegli «Lo decidono di volta in volta»', '', 'ospedale-volta'), p('Scrivi il primo giorno', 'gli altri quando li sai', 'ospedale-volta-2')] },
    ],
    dopo: [p('I farmaci, come sono scritti', 'ricopiali dalla lettera, o salta', 'ospedale-farmaci'), p('Chi l’ha decisa e dove si fa', 'anche chi accompagna', 'ospedale-chi'), p('Cosa fare prima di ogni seduta', 'per esempio gli esami del sangue', 'ospedale-sedute'), p('Ricontrolla e salva', 'le date sono una previsione: vale quella dell’ospedale', 'ospedale-salva')] },
  { id: 'rinvio', t: 'Una seduta è stata rinviata', s: 'e cosa succede al resto', ico: '↪️', gruppo: 'Medicine e cure', cerca: 'chemio spostata rimandata ciclo globuli bianchi',
    prima: [CURE, p('Tocca la terapia', '', 'rinvio-1'), p('Tocca «È rinviata»', '', 'rinvio-2')],
    casi: [
      { id: 'so', ico: '📅', t: 'So il giorno nuovo', s: '', passi: [p('Tocca «So il nuovo giorno»', '', 'rinvio-so'), p('Scrivi il giorno', '', 'rinvio-so-2')] },
      { id: 'nonso', ico: '⏳', t: 'Non lo so ancora', s: 'resta da fissare', passi: [p('Tocca «Non lo so ancora»', '', 'rinvio-nonso'), p('Vai avanti', 'resta «da fissare» finché l’ospedale lo dice', 'rinvio-nonso-2')] },
    ],
    dopo: [p('Cosa fanno i cicli dopo', 'si spostano, restano, o non lo sai', 'rinvio-dopo'), p('Esami, medicine e accompagnatore', 'tocca ognuno: niente si sposta da solo', 'rinvio-legate'), p('Decidi per quello', 'se non lo sai, «Non lo so, lo chiedo»', 'rinvio-legate-2')] },
  { id: 'sintomo', t: 'Un sintomo o un episodio', s: 'scriverlo, seguirlo, chiuderlo', ico: '⚡', gruppo: 'Medicine e cure', prova: { cosa: 'scegli', id: null, tempo: 'fatto' }, cerca: 'dolore febbre caduta nausea vertigini diario mal di testa',
    prima: [],
    casi: [
      { id: 'finito', ico: '📝', t: 'È successo, ed è passato', s: '', passi: [PIU, SUCCESSO, p('Tocca «Un sintomo o un episodio»', 'è in fondo all’elenco', 'sintomo-1'), p('Scrivi cosa è successo', 'con parole tue', 'sintomo-2'), p('Quando', '', 'sintomo-3'), p('Quanto è durato', '', 'sintomo-durata'), p('Cosa hai fatto', 'una medicina, un rimedio, il medico, o niente', 'sintomo-fatto'), p('Di quale diagnosi, se lo sai', 'va nel suo diario, da mostrare al medico', 'sintomo-diagnosi'), p('Ricontrolla e salva', '', 'sintomo-salva')] },
      { id: 'corso', ico: '▶️', t: 'È ancora in corso', s: '', passi: [PIU, SUCCESSO, p('Tocca «Un sintomo o un episodio»', '', 'sintomo-1'), p('Scrivi cosa è successo', '', 'sintomo-2'), p('Quando è cominciato', '', 'sintomo-3'), p('Tocca «È ancora in corso»', '', 'sintomo-corso'), p('Cosa hai fatto', '', 'sintomo-fatto'), p('Ricontrolla e salva', '', 'sintomo-salva')] },
      { id: 'medicina', ico: '💊', t: 'Ha preso una medicina per questo', s: 'una sua, o una nuova', passi: [PIU, SUCCESSO, p('Tocca «Un sintomo o un episodio»', 'poi scrivi cosa e quando', 'sintomo-1'), p('A «Cosa è stato fatto?» tocca la medicina', '', 'sintomo-fatto'), p('Scegli quale', 'per una che non c’è, «Un’altra cosa»', 'sintomo-quale'), p('Ricontrolla e salva', '', 'sintomo-salva')] },
      { id: 'come', ico: '📈', t: 'Aggiornare come va', s: 'meglio, uguale, peggio', passi: [ARCHIVIO, p('Tocca il sintomo', 'sotto «Sintomi, note e certificati»', 'sintomo-apri'), p('Tocca «Aggiorna come va»', '', 'sintomo-agg'), p('Scegli', 'puoi aggiungere quanto dà fastidio e cosa ha preso', 'sintomo-agg-2')] },
      { id: 'chiudi', ico: '✅', t: 'Ora è passato', s: 'chiuderlo', passi: [ARCHIVIO, p('Tocca il sintomo', '', 'sintomo-apri'), p('Tocca «È finito»', 'scrivi il giorno, e resta nel diario', 'sintomo-finito')] },
    ] },

  /* ------------------------------------------------------------ percorsi */
  { id: 'percorsi', t: 'Capire i percorsi', s: 'ogni linea è una storia', ico: '🛤️', gruppo: 'Percorsi', cerca: 'linea fermata metro storia',
    prima: [p('Tocca «Percorsi» in basso', 'ogni linea è una storia: una visita, gli esami che ha chiesto, la visita dopo', 'percorsi'), p('Tocca il nome di un percorso', '', 'percorsi-nome'), p('Ogni riga è un passo, dal primo a oggi', 'toccalo per aprirlo', 'percorsi-passo'), p('Da qui lo apri, lo sposti, lo cambi', '', 'percorsi-passo-2'), p('In fondo, «Prossimo passo»', 'per aggiungere quello che viene dopo', 'percorsi-dopo'), p('Le cose senza percorso: «collega ›»', 'le mette al loro posto', 'percorsi-senza')] },
  { id: 'cambiapercorso', t: 'Cambiare un percorso', s: 'collegare, spostare, unire, chiudere', ico: '🔀', gruppo: 'Percorsi', cerca: 'staccare separare concludere riaprire sbagliato fusione',
    prima: [],
    casi: [
      { id: 'collegare', ico: '🔗', t: 'Collegare una cosa a un’altra', s: 'resta dov’è, e aggiungi un legame', cerca: 'due percorsi', passi: [ARCHIVIO, p('Tocca la visita o l’esame', '', 'archivio-cosa'), p('Tocca «collega, sposta o stacca»', '', 'collega-1'), p('Scegli «Collegarlo»', '', 'collega-collega'), p('Cosa c’è prima', 'anche più di uno, anche di un altro percorso', 'collega-collega-2'), p('Cosa c’è dopo', '', 'collega-dopo'), p('Guarda com’era e come diventa', 'poi «Conferma e salva»', 'collega-salva')] },
      { id: 'spostare', ico: '↪️', t: 'È nel percorso sbagliato', s: 'spostarla', passi: [ARCHIVIO, p('Tocca la visita o l’esame', '', 'archivio-cosa'), p('Tocca «collega, sposta o stacca»', '', 'collega-1'), p('Scegli «Spostarlo»', '', 'collega-sposta'), p('Apri l’altro percorso', '', 'collega-sposta-2'), p('Tocca il passo che viene prima', '', 'collega-sposta-3'), p('Guarda com’era e come diventa', 'poi «Conferma e salva»', 'collega-salva')] },
      { id: 'staccare', ico: '✂️', t: 'Non c’entra con quello prima', s: 'staccarla', passi: [ARCHIVIO, p('Tocca la visita o l’esame', '', 'archivio-cosa'), p('Tocca «collega, sposta o stacca»', '', 'collega-1'), p('Scegli «Staccarlo»', '', 'collega-stacca'), p('Togli il segno a ciò che non c’entra', '', 'collega-stacca-2'), p('Guarda com’era e come diventa', 'poi «Conferma e salva»', 'collega-salva')] },
      { id: 'comune', ico: '🔀', t: 'Un passo vale per due percorsi', s: 'per esempio un esame chiesto da due medici', passi: [p('Tocca «Percorsi»', '', 'percorsi'), p('Apri uno dei due', '', 'percorsi-nome'), p('In fondo, «Collega a un altro percorso»', '', 'unire-1'), p('Scegli l’altro', '', 'unire-2'), p('Scegli «Restano due, ma hanno un passo in comune»', 'poi dici quale', 'unire-due')] },
      { id: 'unire', ico: '🧩', t: 'Due percorsi sono lo stesso', s: 'unirli', passi: [p('Tocca «Percorsi»', '', 'percorsi'), p('Apri uno dei due', '', 'percorsi-nome'), p('In fondo, «Collega a un altro percorso»', '', 'unire-1'), p('Scegli l’altro', '', 'unire-2'), p('Scegli «Sono lo stesso percorso»', '', 'unire-uno'), p('Guarda come diventa, poi unisci', 'per 30 giorni si può separare di nuovo', 'unire-salva')] },
      { id: 'chiudere', ico: '✓', t: 'È finito', s: 'chiuderlo', passi: [p('Tocca «Percorsi»', '', 'percorsi'), p('Apri il percorso', '', 'percorsi-nome'), p('In fondo, «Il percorso è concluso»', 'la voce c’è quando non ci sono più cose da fare', 'concludi')] },
      { id: 'riaprire', ico: '↺', t: 'Riaprire un percorso chiuso', s: '', passi: [p('Tocca «Percorsi»', '', 'percorsi'), p('Più in basso, tocca «Chiusi»', '', 'riapri-1'), p('Aprilo, e in fondo «Riapri il percorso»', '', 'riapri-2')] },
    ] },
  { id: 'doppione', t: 'La stessa cosa scritta due volte', s: 'unire due registrazioni', ico: '⧉', gruppo: 'Percorsi', cerca: 'doppione duplicato copia',
    prima: [ARCHIVIO, p('Tocca una delle due', 'quella che vuoi tenere', 'doppione-cosa'), p('In fondo, tocca «Altro»', '', 'doppione-1'), p('Tocca «È un doppione»', '', 'doppione-2'), p('Scegli l’altra, poi unisci', 'documenti e valori finiscono insieme', 'doppione-3')] },

  /* ------------------------------------------------------------ documenti e valori */
  { id: 'documento', t: 'Caricare un documento', s: 'referto, ricetta, esenzione', ico: '📷', gruppo: 'Documenti e valori', prova: { cosa: 'documento', id: null }, cerca: 'foto pdf file allegare scansione',
    prima: [PIU, SCHEDA, p('Tocca «Un documento»', '', 'documento-1'), p('Fai una foto o scegli il file', 'foto, PDF o Word', 'documento-2')],
    casi: [
      { id: 'referto', ico: '📄', t: 'Un referto', s: 'di una visita o di un esame', cerca: 'lettera dimissione', passi: [p('Che documento è', 'spesso è già proposto', 'documento-referto'), p('Di quale visita o esame', 'così lo ritrovi lì', 'documento-diche'), p('Come lo chiami, e la data', '', 'documento-nome')] },
      { id: 'ricetta', ico: '📝', t: 'Un’impegnativa o una ricetta', s: '', cerca: 'prescrizione', passi: [p('Scegli «Impegnativa»', '', 'documento-ricetta'), p('Per quale esame o visita', 'quelli da fare vengono prima', 'documento-ricetta-2'), p('Come lo chiami, e la data', '', 'documento-nome')] },
      { id: 'tessera', ico: '🪪', t: 'Una tessera o un’esenzione', s: 'con la scadenza', cerca: 'invalidità 104 certificato tessera sanitaria', passi: [p('Scegli il tipo', '', 'documento-tessera'), p('Tocca «A niente: sta da solo»', '', 'documento-solo'), p('Scrivi fino a quando vale', 'nell’elenco vedi quando sta per scadere', 'documento-scade')] },
    ],
    dopo: [p('Ricontrolla e tocca «Carica»', '', 'documento-salva')] },
  { id: 'cambiadocumento', t: 'Cambiare un documento', s: 'nome, posto, file, o toglierlo', ico: '🗂️', gruppo: 'Documenti e valori', cerca: 'rinominare titolo rinnovo scaduto sostituire eliminare modificare',
    prima: [ARCHIVIO, p('In alto, tocca «Documenti»', '', 'documenti'), p('Tocca il documento', '', 'documenti-1')],
    casi: [
      { id: 'nome', ico: '✎', t: 'Il nome, il tipo o la data', s: '', passi: [p('Tocca «Cambia nome, tipo o data»', '', 'documenti-nome'), p('Tocca «I suoi dati»', 'per il tipo, «Che cos’è»', 'documenti-nome-2')] },
      { id: 'diche', ico: '🔗', t: 'È della visita o dell’esame sbagliato', s: '', passi: [p('Tocca «Cambia nome, tipo o data»', '', 'documenti-nome'), p('Tocca «Di che cosa»', 'scegli quello giusto', 'documenti-diche')] },
      { id: 'file', ico: '⟳', t: 'È il file sbagliato, o si è rinnovato', s: '', passi: [p('Tocca «Sostituisci il file»', '', 'documenti-file'), p('Scegli il file nuovo e perché', 'con «È un rinnovo» il vecchio resta fra le versioni', 'documenti-file-2')] },
      { id: 'elimina', ico: '🗑️', t: 'Non serve più', s: 'eliminarlo', passi: [p('Tocca «Elimina il documento»', 'per 30 giorni si può rimettere', 'documenti-elimina')] },
    ] },
  { id: 'valore', t: 'Un valore', s: 'pressione, peso, glicemia…', ico: '📊', gruppo: 'Documenti e valori', prova: { cosa: 'valore', id: null }, cerca: 'misura temperatura febbre saturazione ossigeno grafico numero',
    prima: [],
    casi: [
      { id: 'uno', ico: '🩺', t: 'L’ho misurato io', s: 'a casa, in farmacia, dal medico', passi: [PIU, SCHEDA, p('Tocca «Un valore»', '', 'valore-1'), p('Cosa hai misurato', '', 'valore-2'), p('Scrivi i numeri', 'come sul display', 'valore-3'), p('Quando', '', 'valore-4'), p('Dove, se vuoi', '', 'valore-5'), p('Ricontrolla e salva', '', 'valore-6')] },
      { id: 'referto', ico: '📄', t: 'Più valori da un referto', s: '', cerca: 'analisi del sangue', passi: [ARCHIVIO, p('Tocca l’esame', '', 'esito-analisi'), p('Tocca «＋ Valore»', '', 'esito-valori'), p('Nome, numero e unità', 'copiali come sono stampati', 'esito-valori-2'), p('Un altro? «+ un valore»', '', 'esito-valori-3')] },
      { id: 'correggere', ico: '✎', t: 'Un numero è sbagliato', s: 'correggerlo', passi: [p('Tocca «Valori» in basso', '', 'valori'), p('Tocca il valore', '', 'valore-corr-1'), p('Tocca la misura', '', 'valore-corr-2'), p('Tocca il numero sbagliato', '', 'valore-corr-3'), p('Correggi e salva', 'da qui si può anche togliere', 'valore-corr-4')] },
    ] },
  { id: 'diagnosi', t: 'Una diagnosi', s: 'aggiungerla, collegarla, chiuderla', ico: '🏷️', gruppo: 'Documenti e valori', prova: { cosa: 'condizioni', id: null }, cerca: 'malattia patologia condizione guarito quadro clinico',
    prima: [],
    casi: [
      { id: 'nuova', ico: '＋', t: 'Una diagnosi già nota', s: 'quelle nuove si scrivono con la visita', passi: [PIU, SCHEDA, p('Tocca «Una diagnosi già nota»', '', 'diagnosi-1'), p('Scrivi il nome', 'con le parole del medico', 'diagnosi-2'), p('Come l’ha detta il medico', 'sicura, un sospetto, o da escludere', 'diagnosi-3'), p('In quale visita', 'si può saltare', 'diagnosi-visita'), p('Che parte del corpo', '', 'diagnosi-corpo'), p('Com’è adesso', '', 'diagnosi-adesso'), p('Ricontrolla e salva', '', 'diagnosi-salva')] },
      { id: 'collegare', ico: '🔗', t: 'Collegare medicine e referti', s: 'così stanno insieme', passi: [p('In «Oggi», tocca «Quadro clinico»', '', 'quadro'), p('Tocca la diagnosi', '', 'quadro-1'), p('Tocca «Collega una cura»', '', 'quadro-cura'), p('Tocca «Collega un referto»', 'visite ed esami', 'quadro-referto')] },
      { id: 'passata', ico: '✔️', t: 'È passata', s: 'resta nella storia', passi: [p('In «Oggi», tocca «Quadro clinico»', '', 'quadro'), p('Tocca la diagnosi', '', 'quadro-1'), p('In fondo, «Apri e cambia»', '', 'quadro-2'), p('Tocca «Com’è adesso»', '', 'quadro-3'), p('Scegli «Passata»', 'poi Fatto, e Salva', 'quadro-passata')] },
    ] },

  /* ------------------------------------------------------------ con la famiglia */
  { id: 'famiglia', t: 'Far entrare qualcuno', s: 'un familiare, un medico…', ico: '👥', gruppo: 'Con la famiglia', cerca: 'invitare invito condividere badante sorella fratello',
    prima: [NOME, p('Tocca «Chi vede la scheda»', '', 'chivede'), p('Tocca «Invita qualcun altro»', '', 'famiglia-1')],
    casi: [
      { id: 'amico', ico: '👪', t: 'Un familiare o un amico', s: 'aiuta, o guarda soltanto', passi: [p('Tocca «Un familiare o un amico»', '', 'famiglia-amico'), p('Scrivi la sua email', 'entrerà con un codice, senza password', 'famiglia-email'), p('Quali schede vede', 'le altre non sa che ci sono', 'famiglia-schede'), p('Cosa può fare', 'aiutare, guardare, o solo le emergenze', 'famiglia-puo'), p('Entra anche in famiglia?', 'se no, vede solo la scheda', 'famiglia-anche'), p('Chi è per la persona', 'poi l’invito parte e vale 7 giorni', 'famiglia-invia')] },
      { id: 'medico', ico: '🩺', t: 'Un medico o chi la cura', s: 'di solito guarda soltanto', cerca: 'infermiere fisioterapista', passi: [p('Tocca «Un medico o chi la cura»', '', 'famiglia-medico'), p('Scrivi la sua email', '', 'famiglia-email'), p('Quali schede vede', '', 'famiglia-schede'), p('Cosa può fare', '«Guarda» di solito basta', 'famiglia-puo'), p('Conferma, e l’invito parte', '', 'famiglia-invia')] },
      { id: 'emergenze', ico: '🆘', t: 'Qualcuno solo per le emergenze', s: 'un vicino, la scuola', passi: [p('Tocca «Un familiare o un amico»', '', 'famiglia-amico'), p('Scrivi la sua email', '', 'famiglia-email'), p('Quale scheda', '', 'famiglia-schede'), p('Scegli «Solo le emergenze»', 'vede allergie, medicine di adesso e chi chiamare', 'famiglia-emergenze'), p('Conferma, e l’invito parte', '', 'famiglia-invia')] },
      { id: 'lei', ico: '👤', t: 'La persona stessa', s: 'avrà il suo accesso e deciderà su tutti', passi: [p('Tocca la riga con il suo nome', 'è l’ultima', 'famiglia-lei'), p('Scrivi la sua email', 'da quando entra decide lei chi vede la scheda', 'famiglia-email')] },
      { id: 'rappresentante', ico: '⚖️', t: 'Il suo rappresentante legale', s: 'tutore, amministratore, l’altro genitore', passi: [p('Tocca «Il suo rappresentante legale»', '', 'famiglia-rapp'), p('Se oggi decide da sé, leggi qui', 'serve l’atto del giudice: scrivici e la cambiamo insieme', 'famiglia-rapp-2')] },
    ] },
  { id: 'accessi', t: 'Cambiare chi vede la scheda', s: 'di più, di meno, o niente', ico: '👁️', gruppo: 'Con la famiglia', cerca: 'togliere accesso delegato permessi registro guardato uscire',
    prima: [],
    casi: [
      { id: 'puo', ico: '✍️', t: 'Cosa può fare qualcuno', s: 'aiutare, guardare, decidere', passi: [NOME, p('Tocca «Chi vede la scheda»', '', 'chivede'), p('Tocca la persona', '', 'accessi-1'), p('Scegli cosa può fare', 'poi «Va bene così»', 'accessi-puo'), p('«Delegato» decide come te', 'può far entrare e togliere altre persone', 'accessi-delegato')] },
      { id: 'togliere', ico: '🔒', t: 'Togliere qualcuno', s: 'non la vede più', passi: [NOME, p('Tocca «Chi vede la scheda»', '', 'chivede'), p('Tocca la persona', '', 'accessi-1'), p('Scegli «Non la vede»', 'poi «Va bene così»', 'accessi-togli')] },
      { id: 'uscire', ico: '🚪', t: 'Uscire io', s: '', passi: [NOME, p('Tocca «Chi vede la scheda»', '', 'chivede'), p('Tocca «Tu»', '', 'accessi-tu'), p('Scegli «Non la vedo più»', '', 'accessi-esci')] },
      { id: 'guardato', ico: '🕘', t: 'Sapere chi l’ha guardata', s: 'ogni lettura resta scritta', passi: [ACCOUNT, PRIVACY, p('Tocca la riga con l’occhio', 'sotto ogni scheda', 'accessi-chi')] },
    ] },
  { id: 'emergenza', t: 'Il foglio per le emergenze', s: 'allergie, medicine, chi chiamare', ico: '🚨', gruppo: 'Con la famiglia', cerca: '118 ambulanza gruppo sanguigno',
    prima: [NOME, p('Tocca «Foglio d’emergenza»', '', 'emergenza-1')],
    casi: [
      { id: 'stampare', ico: '🖨️', t: 'Stamparlo o mostrarlo', s: '', passi: [p('È già pronto: tocca «Stampa»', 'tienilo in borsa, o in cucina', 'emergenza-stampa')] },
      { id: 'completare', ico: '✎', t: 'Manca qualcosa', s: 'allergie, gruppo, telefoni', passi: [p('Tocca «completa il profilo»', '', 'emergenza-completa'), p('Tocca «Allergie e gruppo sanguigno»', '', 'emergenza-allergie'), p('Tocca «Chi chiamare»', 'anche più di una persona', 'emergenza-chi')] },
    ] },

  /* ------------------------------------------------------------ account e sicurezza */
  { id: 'dispositivo', t: 'Entrare da un altro dispositivo', s: 'o se hai perso il telefono', ico: '📱', gruppo: 'Account e sicurezza', cerca: 'computer telefono nuovo rubato perso codice riserva face id accesso password',
    prima: [],
    casi: [
      { id: 'attiva', ico: '🔐', t: 'Prima: attivare Face ID', s: 'una volta sola, dal tuo telefono', cerca: 'impronta', passi: [ACCOUNT, p('Tocca «Attiva Face ID su questo dispositivo»', 'o l’impronta', 'dispositivo-1'), p('Salva il codice di riserva', 'mettilo dove tieni i documenti', 'dispositivo-codice'), p('Se lo perdi, «rifai»', 'il vecchio smette di valere', 'dispositivo-rifai')] },
      { id: 'conferma', ico: '✅', t: 'Ho ancora il mio telefono', s: 'confermi da lì', passi: [p('Sul dispositivo nuovo, scrivi la tua email', '', 'entra-email'), p('Scrivi il codice arrivato per email', '', 'entra-codice'), p('Se Face ID non va, tocca qui', '', 'entra-qui'), p('Apri Quadro sul telefono di sempre', '', 'entra-aspetta'), p('Tocca «Sì, sono io»', 'l’altro va avanti da solo', 'entra-si'), p('Non sei tu? «No, bloccalo»', '', 'entra-no')] },
      { id: 'riserva', ico: '🗝️', t: 'Ho perso il telefono', s: 'ma ho il codice di riserva', passi: [p('Scrivi la tua email', '', 'entra-email'), p('Scrivi il codice arrivato per email', '', 'entra-codice'), p('Tocca «Qui Face ID non funziona»', 'il nome cambia da telefono a telefono', 'entra-qui'), p('Tocca «Non ho più quel telefono»', '', 'entra-perso'), p('Scrivi il codice di riserva', 'entri subito', 'entra-riserva')] },
      { id: 'tutto', ico: '⏳', t: 'Ho perso anche il codice', s: 'si rientra in tre giorni', passi: [p('Scrivi la tua email', '', 'entra-email'), p('Scrivi il codice arrivato per email', '', 'entra-codice'), p('Tocca «Qui Face ID non funziona»', 'il nome cambia da telefono a telefono', 'entra-qui'), p('Tocca «Non ho più quel telefono»', '', 'entra-perso'), p('Tocca «Non ho neanche questo»', '', 'entra-tutto'), p('Torna fra tre giorni', 'l’attesa serve a proteggerti se qualcuno si finge te', 'entra-tutto-2')] },
    ] },
  { id: 'dati', t: 'Scaricare o cancellare i dati', s: 'una scheda, tutto, l’account', ico: '⬇️', gruppo: 'Account e sicurezza', cerca: 'esportare zip copia privacy eliminare chiudere',
    prima: [],
    casi: [
      { id: 'scheda', ico: '⬇️', t: 'Scaricare una scheda', s: 'con i documenti originali', passi: [ACCOUNT, PRIVACY, p('Tocca «scarica questa scheda»', 'è un file ZIP che si apre ovunque', 'dati-scheda')] },
      { id: 'tutto', ico: '📦', t: 'Scaricare tutto', s: 'l’account e le tue schede', passi: [ACCOUNT, PRIVACY, p('Più in basso, tocca «Scarica tutto»', '', 'dati-tutto')] },
      { id: 'elimina', ico: '🗑️', t: 'Eliminare una scheda', s: '', passi: [NOME, p('Tocca «Scheda di…»', '', 'scheda-di'), p('In fondo, tocca «Chiedi…»', 'ci sono 7 giorni per ripensarci', 'dati-elimina')] },
      { id: 'account', ico: '🚪', t: 'Chiudere il mio account', s: '', passi: [ACCOUNT, p('In fondo, «Cancella il mio account»', '', 'dati-chiudi'), p('Leggi cosa succede a ogni scheda', 'hai 7 giorni per annullare', 'dati-chiudi-2')] },
    ] },
  { id: 'cestino', t: 'Rimettere una cosa tolta', s: 'per 30 giorni', ico: '↩️', gruppo: 'Account e sicurezza', cerca: 'cestino eliminato recuperare annullare sbaglio',
    prima: [NOME, p('Tocca «Scheda di…»', '', 'scheda-di'), p('Più in basso, tocca «Tolti di recente»', '', 'cestino-1'), p('Tocca «Rimetti»', 'torna al suo posto, con i collegamenti', 'cestino-2'), p('Non la trovi?', 'puoi riportare la scheda com’era un giorno', 'cestino-indietro')] },
  { id: 'aiuto', t: 'Chiedere aiuto', s: 'a chi gestisce Quadro', ico: '🛟', gruppo: 'Account e sicurezza', cerca: 'assistenza problema errore supporto segnalare',
    prima: [NOME],
    casi: [
      { id: 'segnala', ico: '🐞', t: 'Segnalare un problema', s: 'o un’idea', passi: [p('Tocca «Segnala un problema»', '', 'aiuto-segnala'), p('Scegli di cosa si tratta', '', 'aiuto-segnala-2'), p('Racconta, poi «Manda»', 'senza nomi di malattie, medicine o valori', 'aiuto-segnala-3')] },
      { id: 'assistenza', ico: '🧑‍🔧', t: 'Far vedere una cosa all’assistenza', s: 'decidi tu cosa e per quanto', passi: [p('Tocca «Chiedi aiuto all’assistenza»', '', 'aiuto-assist'), p('Scegli cosa può vedere', '', 'aiuto-assist-2'), p('Scegli per quanto', 'poi si chiude da solo', 'aiuto-assist-3'), p('Scrivi cosa non va e apri', 'puoi chiudere quando vuoi', 'aiuto-assist-4')] },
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
