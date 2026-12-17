/*
 * Cercare nel quadro (17/12/2026, seconda prova da caregiver). Ogni parola scritta deve esserci, in qualunque ordine; una parola corta
 * vale solo come inizio di parola («ami» non trova «esami»), una da 5 lettere in su anche dentro («cardiogramma»). Accenti e maiuscole
 * non contano; un numero vale intero. Logica pura, prove in apps/api/test/ricerca.test.ts.
 */
const spezza = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export function combacia(cercato: string, ...testi: (string | null | undefined)[]): boolean {
  const chieste = spezza(cercato), parole = spezza(testi.filter(Boolean).join(' '));
  return chieste.length > 0 && chieste.every((q) => parole.some((p) => (/^\d+$/.test(q) ? p === q : p.startsWith(q) || (q.length >= 5 && p.includes(q)))));
}

const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
/** Una data com'è scritta da chi cerca: «2024», «giugno 2024», «12 giugno», «12/06/2024». Se si sa solo il mese, niente giorno. */
export const dataDaCercare = (x: { data: string | null; data_precisa?: string | undefined }): string => {
  if (!x.data) return '';
  const [a, m, g] = x.data.split('-') as [string, string, string];
  return `${a} ${m} ${MESI[Number(m) - 1]}${x.data_precisa === 'mese' ? '' : ` ${g} ${Number(g)}`}`;
};

/** Prima chi ha la parola nel titolo, poi l'ordine in cui erano. */
export const primaIlTitolo = <T extends { tit: string }>(cercato: string, l: T[]): T[] =>
  [...l.filter((x) => combacia(cercato, x.tit)), ...l.filter((x) => !combacia(cercato, x.tit))];
