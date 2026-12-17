/*
 * Le cose che si possono aggiungere (16/12/2026): un elenco solo per il ＋, per le fermate delle Linee e per il racconto di una
 * visita. Fatto e da fare hanno le stesse voci nello stesso ordine; ognuna dice quale percorso guidato apre.
 */
/** Una voce di una lista di scelte: sempre con l'icona. */
export type Opz = { k: string; t: string; s?: string | undefined; ico: string; gruppo?: string };

type Cosa = { k: string; t: string; s?: string; daFare?: string; ico: string; gruppo: string; solo?: 'fatto' | 'dafare' };
export const COSE: Cosa[] = [
  { k: 'visita', t: 'Una visita', s: 'in ambulatorio, a casa, in ospedale', ico: '🩺', gruppo: 'Dal medico' },
  { k: 'sentito', t: 'Ho sentito il medico', daFare: 'Sentire il medico', s: 'telefono, messaggio, email, video', ico: '📞', gruppo: 'Dal medico' },
  { k: 'esame', t: 'Analisi', s: 'sangue, urine…', ico: '🩸', gruppo: 'Esami' },
  { k: 'imaging', t: 'Un esame strumentale', s: 'ecografia, radiografia, risonanza, TAC…', ico: '🧪', gruppo: 'Esami' },
  { k: 'pronto_soccorso', t: 'Pronto soccorso', ico: '🚑', gruppo: 'In ospedale', solo: 'fatto' },
  { k: 'ricovero', t: 'Ricovero o day hospital', ico: '🏥', gruppo: 'In ospedale' },
  { k: 'intervento', t: 'Un intervento o una procedura', ico: '🔧', gruppo: 'In ospedale' },
  { k: 'fisioterapia', t: 'Fisioterapia o riabilitazione', ico: '🦶', gruppo: 'Altro' },
  { k: 'vaccino', t: 'Un vaccino', ico: '💉', gruppo: 'Altro' },
  { k: 'certificato', t: 'Un certificato', s: 'invalidità, esenzione, patente…', ico: '📑', gruppo: 'Altro' },
  { k: 'nota', t: 'Un sintomo o un episodio', s: 'quando, quanto è durato, cosa si è fatto', ico: '⚡', gruppo: 'Altro', solo: 'fatto' },
  { k: 'promemoria', t: 'Un promemoria', s: 'ricetta da rinnovare, referto da ritirare…', ico: '📌', gruppo: 'Altro', solo: 'dafare' },
  { k: 'altro', t: 'Altro…', s: 'lo scrivi tu', ico: '✎', gruppo: 'Altro' },
];
export const vociCose = (tempo: 'fatto' | 'dafare'): Opz[] => COSE.filter((c) => !c.solo || c.solo === tempo)
  .map((c) => ({ k: c.k, t: tempo === 'dafare' ? c.daFare ?? c.t : c.t, s: c.s, ico: c.ico, gruppo: c.gruppo }));

const PROPRI = new Set(['nota', 'esame', 'imaging']);
/** La richiesta che apre il percorso guidato di una cosa, agganciata o no a un passo. */
export const percorsoPer = (tempo: 'fatto' | 'dafare', k: string, da?: string | undefined): string => {
  const c = da ? `:${da}` : '';
  if (tempo === 'fatto') return PROPRI.has(k) ? (da ? `${k}-fatto-da${c}` : k) : `fatta-${k}${c}`;
  if (k === 'visita') return da ? `visita-da${c}` : 'da-visita';
  if (k === 'esame') return da ? `esame-da${c}` : 'da-esame';
  if (k === 'imaging') return `imaging-da${c || ':'}`;
  if (k === 'sentito') return da ? `sentire-da${c}` : 'sentire';
  if (k === 'promemoria') return da ? `promemoria-da${c}` : 'promemoria';
  return `dafare-${k}${c}`;
};

/** Le porte di prima (＋ aggiungi in Agenda, «Cosa viene dopo?», «Riunisci») portano agli stessi percorsi guidati. Con più passi, `anche` sono le altre origini. */
export function portaA(cosa: string): { cosa: string; tempo?: 'dafare'; anche?: string[] } | null {
  if (cosa === 'agenda') return { cosa: 'scegli', tempo: 'dafare' };
  if (cosa.startsWith('agenda:da:')) return { cosa: `racconta:${cosa.slice(10)}`, tempo: 'dafare' };
  if (cosa.startsWith('agenda:per:')) return { cosa: `primadopo:${cosa.slice(11)}:prima` };
  const n = /^nasce:([a-z-]+):(.+)$/.exec(cosa);
  if (!n) return null;
  const che = n[1]!, [id = '', ...altri] = n[2]!.split(',').filter(Boolean), anche = altri.length ? { anche: altri } : {};
  /* una medicina nasce da un passo solo (il primo scelto) */
  if (che === 'farmaco') return { cosa: `farmaci:da:${id}` };
  const dafare = /^agenda-(visita|esame|imaging|sentire|promemoria)$/.exec(che)?.[1];
  if (dafare) return { cosa: percorsoPer('dafare', dafare === 'sentire' ? 'sentito' : dafare, id), ...anche };
  if (che.startsWith('sentito')) return { cosa: percorsoPer('fatto', 'sentito', id), ...anche };
  if (che === 'evento') return { cosa: percorsoPer('fatto', 'visita', id), ...anche };
  return ['visita', 'esame', 'imaging', 'nota'].includes(che) ? { cosa: percorsoPer('fatto', che, id), ...anche } : null;
}

/** Analisi o esame strumentale, dal nome: una proposta, chi scrive la cambia (17/12/2026). */
export const tipoEsame = (nome: string): 'esame' | 'imaging' =>
  /\beco|doppler|radiogr|\brx\b|\blastra|risonanz|\brmn?\b|\btac\b|\btc\b|\bpet\b|scintigra|mammogra|\bmoc\b|densitom|holter|elettro(?:card|enc|mio|nistag|fisio)|\be[cem]g\b|spirometr|gastroscop|colonscop|endoscop|broncoscop|angiogra|coronarogra|ortopanoram|\boct\b|audiometr|campo visivo|fondo oculare|polisonn/i.test(nome) ? 'imaging' : 'esame';
