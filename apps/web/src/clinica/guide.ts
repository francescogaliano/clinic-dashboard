/*
 * Le guide «Come si fa» (19/12/2026, canvas GU1-GU3): passi a punti, ognuno con una miniatura della schermata e il
 * punto da toccare. Le miniature sono disegni schematici, non fotografie: niente dati, nemmeno inventati.
 * Quando cambia un percorso guidato, cambia anche la sua guida (prova in test/guide.test.ts: le voci citate esistono).
 */

/** Una miniatura: righe colorate (una evidenziata), il ＋ in basso, il nome in alto o il pulsante in fondo. */
export type Mini = { righe?: string[]; hl?: number; piu?: boolean; nome?: boolean; salva?: boolean; schede?: number };
export type Passo = { t: string; s: string; m: Mini };
/** «Prova adesso»: apre il ＋ già al punto giusto (la stessa forma di Richiesta in Modulo.tsx) */
export type Prova = { cosa: string; id: null; tempo?: 'fatto' | 'dafare' };
export type Guida = { id: string; t: string; ico: string; gruppo: string; passi: Passo[]; prova?: Prova; nota?: string };

const V = 'var(--visita)', E = 'var(--esame)', I = 'var(--imaging)', T = 'var(--terapia)', D = 'var(--diagnosi)', N = 'var(--line)';
const elenco = (hl: number, ...righe: string[]): Mini => ({ righe, hl });

export const GUIDE: Guida[] = [
  { id: 'visita', t: 'Scrivere una visita già fatta', ico: '🩺', gruppo: 'Per cominciare', prova: { cosa: 'scegli', id: null, tempo: 'fatto' }, passi: [
    { t: 'Tocca ＋ in basso', s: 'da qualunque schermata', m: { righe: [N, N, N], piu: true } },
    { t: '«È già successo» e poi «Una visita»', s: 'fatto e da fare non si mescolano mai', m: elenco(0, V, T, D, N) },
    { t: 'Cosa, quando, chi e dove', s: 'una domanda alla volta; il medico si sceglie fra i tuoi o si aggiunge', m: elenco(1, V, V, V) },
    { t: 'In quale percorso', s: 'Quadro propone dove metterla; se è la prima, ne apre uno nuovo', m: elenco(0, V, N, N) },
    { t: 'Cosa ha detto e cosa ha deciso', s: 'esami, medicine, controlli: ognuno poi ha il suo passo', m: elenco(1, E, T, V) },
    { t: 'Riepilogo e Salva', s: 'niente si salva prima', m: { righe: [N, N, N], salva: true } },
  ] },
  { id: 'ai', t: 'Leggere un documento con l’AI', ico: '✨', gruppo: 'Per cominciare', nota: 'Arriva con Quadro Pro: oggi la prova solo l’amministratore.', passi: [
    { t: 'Tocca ＋ e poi «Da un documento, con l’AI»', s: 'è la prima voce in alto', m: { righe: [I, N, N, N], hl: 0, piu: true } },
    { t: 'Fai una foto o scegli il PDF', s: 'fino a 4 pagine', m: elenco(0, I, N) },
    { t: 'Controlla, passo per passo', s: 'il percorso arriva già compilato, con il documento accanto', m: elenco(1, V, E, T) },
    { t: 'Salva', s: 'niente entra senza il tuo ok', m: { righe: [N, N], salva: true } },
  ] },
  { id: 'percorsi', t: 'Capire i percorsi', ico: '🛤️', gruppo: 'Per cominciare', passi: [
    { t: 'Apri «Percorsi»', s: 'nella barra in basso', m: { righe: [N, N, N], schede: 1 } },
    { t: 'Ogni linea è una storia', s: 'una visita, gli esami che ha chiesto, la visita dopo', m: elenco(0, V, E, V) },
    { t: 'Tocca una fermata', s: 'si apre quello che è successo lì', m: elenco(1, V, E, V) },
    { t: '«Senza percorso», in fondo', s: 'le cose ancora sciolte: «collega ›» le mette al loro posto', m: elenco(2, N, N, I) },
  ] },
  { id: 'dose', t: 'Segnare una dose presa', ico: '💊', gruppo: 'Ogni giorno', passi: [
    { t: 'In «Oggi», tocca «Medicine di oggi»', s: 'dice quante ne mancano', m: elenco(2, N, N, T) },
    { t: 'Sulla dose, «Segna presa»', s: 'per una pomata «Segna messa», per una medicazione «Segna fatta»', m: elenco(0, T, T, T) },
    { t: 'Sbagliato? Si annulla', s: 'con «Annulla» in basso, subito dopo', m: { righe: [T, N], hl: 0, salva: true } },
  ] },
  { id: 'esame', t: 'Un esame da fare, con la ricetta', ico: '🩸', gruppo: 'Ogni giorno', prova: { cosa: 'scegli', id: null, tempo: 'dafare' }, passi: [
    { t: 'Tocca ＋ e poi «C’è da fare»', s: 'prenotato o ancora da prenotare', m: { righe: [N, V, N], hl: 1, piu: true } },
    { t: '«Analisi» o «Un esame strumentale»', s: 'sangue e urine, oppure ecografia, TAC…', m: elenco(0, E, I, N) },
    { t: 'Entro quando, con quale ricetta', s: 'se l’ha chiesto un medico, si collega alla sua visita', m: elenco(1, E, E, E) },
    { t: 'Quando prenoti: «Ho prenotato»', s: 'in «Oggi», sulla cosa da fare', m: elenco(0, E, N) },
    { t: 'Fatto? «Segna fatto»', s: 'e poi il referto, quando arriva', m: { righe: [E, N], hl: 0, salva: true } },
  ] },
  { id: 'sintomo', t: 'Un sintomo, e cosa si è fatto', ico: '⚡', gruppo: 'Ogni giorno', prova: { cosa: 'scegli', id: null, tempo: 'fatto' }, passi: [
    { t: 'Tocca ＋ e poi «È già successo»', s: '', m: { righe: [V, N, N], hl: 0, piu: true } },
    { t: '«Un sintomo o un episodio»', s: 'quasi in fondo all’elenco', m: elenco(3, N, N, N, D) },
    { t: 'Quando e quanto è durato', s: 'anche solo «più di un giorno»', m: elenco(0, D, D) },
    { t: 'Cosa si è fatto', s: 'le medicine prese o un rimedio, poi Salva', m: { righe: [T, T], hl: 1, salva: true } },
  ] },
  { id: 'famiglia', t: 'Far entrare un familiare', ico: '👥', gruppo: 'Con la famiglia', passi: [
    { t: 'Tocca il nome in alto', s: 'si apre il menu della scheda', m: { righe: [N, N], nome: true } },
    { t: '«Chi vede la scheda»', s: 'chi la vede adesso, e cosa può fare', m: elenco(1, N, V, N) },
    { t: '«Invita qualcuno»', s: 'scegli cosa può fare: aiutare, guardare, solo le emergenze', m: elenco(0, V, E, I) },
    { t: 'Gli arriva un’email', s: 'entra con un codice, senza password', m: { righe: [N, N], salva: true } },
  ] },
  { id: 'emergenza', t: 'Il foglio per le emergenze', ico: '🚨', gruppo: 'Con la famiglia', passi: [
    { t: 'Tocca il nome in alto', s: '', m: { righe: [N, N], nome: true } },
    { t: '«Foglio d’emergenza»', s: 'allergie, medicine di adesso, chi chiamare', m: elenco(2, N, N, D) },
    { t: 'Chi deve vedere solo questo', s: 'invitalo con «solo le emergenze»: il resto non lo vede', m: elenco(0, D, N) },
  ] },
];
export const GRUPPI_GUIDE = ['Per cominciare', 'Ogni giorno', 'Con la famiglia'];
