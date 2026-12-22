/*
 * Le guide «Come si fa» (19/12/2026, canvas GU1-GU3): passi a punti, ognuno con la schermata vera e un cerchio su
 * ciò che si tocca. Le schermate sono dell'app in locale con la famiglia inventata (regola 1): scripts/guide-schermate.mjs.
 * Quando cambia un percorso guidato, cambia anche la sua guida (prova in test/guide.test.ts: le voci citate esistono).
 */

export type Passo = { t: string; s: string; img?: string };
export type Guida = { id: string; t: string; ico: string; gruppo: string; passi: Passo[]; prova?: Prova; nota?: string; /** una funzione che ancora non c'è per tutti: si vede, con lo stesso avviso del ＋ */ nonAttiva?: boolean };
/** «Prova adesso»: apre il ＋ già al punto giusto (la stessa forma di Richiesta in Modulo.tsx) */
export type Prova = { cosa: string; id: null; tempo?: 'fatto' | 'dafare' };

/** Le schermate vere, con la famiglia inventata e il cerchio su ciò che si tocca: scripts/guide-schermate.mjs. */
export const schermata = (img: string) => `/guide/${img}.jpg`;

export const GUIDE: Guida[] = [
  { id: 'visita', t: 'Scrivere una visita già fatta', ico: '🩺', gruppo: 'Per cominciare', prova: { cosa: 'scegli', id: null, tempo: 'fatto' }, passi: [
    { t: 'Tocca ＋ in basso', s: 'c’è in ogni schermata', img: 'visita-1' },
    { t: 'Tocca «È già successo»', s: 'fatto e da fare non si mescolano mai', img: 'visita-2' },
    { t: 'Tocca «Una visita»', s: '', img: 'visita-3' },
    { t: 'Scrivi che visita era, o scegline una', s: 'sotto ci sono quelle che hai già', img: 'visita-4' },
    { t: 'Quando', s: 'oggi, ieri, un altro giorno, o solo il mese', img: 'visita-5' },
    { t: 'Chi l’ha fatta, e dove', s: 'il medico fra i tuoi, uno nuovo, o «Non lo so»', img: 'visita-6' },
    { t: 'Dove va nella storia', s: 'Quadro propone il percorso: se va bene, Avanti', img: 'visita-7' },
    { t: 'Cosa ha detto il medico', s: 'a parole, come te lo ricordi; ogni parte si può saltare', img: 'visita-8' },
    { t: 'Cosa ha deciso', s: 'medicine, esami, controlli: ognuno poi ha il suo passo', img: 'visita-9' },
    { t: 'Ricontrolla e salva', s: 'niente si salva prima', img: 'visita-10' },
  ] },
  { id: 'ai', t: 'Leggere un documento con l’AI', ico: '✨', gruppo: 'Per cominciare', nonAttiva: true, passi: [
    { t: 'Tocca ＋, poi «Da un documento, con l’AI»', s: 'è la prima voce in alto', img: 'ai-1' },
    { t: 'Fai una foto o scegli il PDF', s: 'fino a 4 pagine' },
    { t: 'Controlla, passo per passo', s: 'il percorso arriva già compilato, con il documento accanto' },
    { t: 'Salva', s: 'niente entra senza il tuo ok' },
  ] },
  { id: 'percorsi', t: 'Capire i percorsi', ico: '🛤️', gruppo: 'Per cominciare', passi: [
    { t: 'Tocca «Percorsi» in basso', s: 'ogni linea è una storia: una visita, gli esami che ha chiesto, la visita dopo', img: 'percorsi-1' },
    { t: 'Tocca una fermata', s: '', img: 'percorsi-2' },
    { t: 'Si apre quello che è successo lì', s: 'da qui si cambia o si apre tutto', img: 'percorsi-3' },
    { t: 'Le cose senza percorso: «collega ›»', s: 'le mette al loro posto', img: 'percorsi-4' },
  ] },
  { id: 'dose', t: 'Segnare una dose presa', ico: '💊', gruppo: 'Ogni giorno', passi: [
    { t: 'In «Oggi», tocca «Medicine di oggi»', s: 'dice quante ne mancano', img: 'dose-1' },
    { t: 'Tocca «Segna presa»', s: 'per una pomata «Segna messa», per una medicazione «Segna fatta»', img: 'dose-2' },
    { t: 'Sbagliato? «Annulla»', s: 'compare in basso subito dopo', img: 'dose-3' },
  ] },
  { id: 'esame', t: 'Un esame da fare, con la ricetta', ico: '🩸', gruppo: 'Ogni giorno', prova: { cosa: 'scegli', id: null, tempo: 'dafare' }, passi: [
    { t: 'Tocca ＋, poi «C’è da fare»', s: 'prenotato o ancora da prenotare', img: 'esame-1' },
    { t: 'Tocca «Analisi» o «Un esame strumentale»', s: 'sangue e urine, oppure ecografia, TAC…', img: 'esame-2' },
    { t: 'Scrivi quali esami, o scegli', s: 'poi entro quando e con quale ricetta', img: 'esame-3' },
    { t: 'Quando prenoti: «Ho prenotato»', s: 'in «Oggi», tocca l’esame sulla linea «Le cose da fare»: giorno, ora e posto' },
    { t: 'Quando è fatto: «Segna fatto»', s: 'sulla stessa scheda; poi il referto, quando arriva', img: 'esame-5' },
  ] },
  { id: 'sintomo', t: 'Un sintomo, e cosa si è fatto', ico: '⚡', gruppo: 'Ogni giorno', prova: { cosa: 'scegli', id: null, tempo: 'fatto' }, passi: [
    { t: 'Tocca ＋, poi «È già successo»', s: '', img: 'visita-2' },
    { t: 'Tocca «Un sintomo o un episodio»', s: 'quasi in fondo all’elenco', img: 'sintomo-1' },
    { t: 'Scrivi cosa è successo', s: 'con parole tue', img: 'sintomo-2' },
    { t: 'Quando', s: 'adesso, oggi, ieri, un altro giorno', img: 'sintomo-3' },
    { t: 'Cosa è stato fatto', s: 'una medicina, un rimedio, «Sentito il medico» o niente; poi Salva', img: 'sintomo-4' },
  ] },
  { id: 'famiglia', t: 'Far entrare un familiare', ico: '👥', gruppo: 'Con la famiglia', passi: [
    { t: 'Tocca il nome in alto', s: 'si apre il menu della scheda', img: 'famiglia-1' },
    { t: 'Tocca «Chi vede la scheda»', s: '', img: 'famiglia-2' },
    { t: 'Tocca «Invita qualcun altro»', s: '', img: 'famiglia-3' },
    { t: 'Chi stai invitando', s: 'un familiare o un amico, un medico, il rappresentante, o la persona stessa', img: 'famiglia-4' },
    { t: 'Scrivi la sua email', s: 'entrerà con un codice, senza password', img: 'famiglia-5' },
    { t: 'Quali schede vede', s: 'quelle che non scegli non sa che ci sono', img: 'famiglia-6' },
    { t: 'Cosa può fare', s: 'aiutare, solo guardare, o solo le emergenze', img: 'famiglia-7' },
    { t: 'Entra anche in famiglia?', s: 'se no, vede solo la scheda; poi chi è per la persona, e l’invito parte', img: 'famiglia-8' },
  ] },
  { id: 'emergenza', t: 'Il foglio per le emergenze', ico: '🚨', gruppo: 'Con la famiglia', passi: [
    { t: 'Tocca il nome in alto', s: '', img: 'famiglia-1' },
    { t: 'Tocca «Foglio d’emergenza»', s: '', img: 'emergenza-1' },
    { t: 'Chi chiamare, allergie, diagnosi, terapie', s: 'si stampa o si completa dal profilo', img: 'emergenza-2' },
    { t: 'Chi deve vedere solo questo', s: 'invitalo con «Solo le emergenze»: il resto non lo vede' },
  ] },
];
export const GRUPPI_GUIDE = ['Per cominciare', 'Ogni giorno', 'Con la famiglia'];
