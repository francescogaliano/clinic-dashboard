/*
 * Codice fiscale italiano: forma, carattere di controllo, data di nascita e
 * sesso. Serve a riconoscere una persona (niente doppioni) e a non far
 * riscrivere cio' che il codice contiene gia'. Gestisce l'omocodia (cifre
 * sostituite da lettere quando due codici coincidono).
 */

const DISPARI: Record<string, number> = {
  0: 1, 1: 0, 2: 5, 3: 7, 4: 9, 5: 13, 6: 15, 7: 17, 8: 19, 9: 21,
  A: 1, B: 0, C: 5, D: 7, E: 9, F: 13, G: 15, H: 17, I: 19, J: 21, K: 2, L: 4, M: 18,
  N: 20, O: 11, P: 3, Q: 6, R: 8, S: 12, T: 14, U: 16, V: 10, W: 22, X: 25, Y: 24, Z: 23,
};
const pari = (c: string) => (/\d/.test(c) ? Number(c) : c.charCodeAt(0) - 65);
const MESI = 'ABCDEHLMPRST';
const OMOCODIA = 'LMNPQRSTUV';
/* posizioni (da 0) che in origine sono cifre e possono diventare lettere */
const CIFRE = [6, 7, 9, 10, 12, 13, 14];

export const normalizzaCodiceFiscale = (cf: string) => cf.toUpperCase().replace(/\s+/g, '');

export type CodiceFiscaleLetto = { cf: string; nato: string; sesso: 'M' | 'F' };

/**
 * Il codice e' valido? Se si', la data di nascita (AAAA-MM-GG) e il sesso.
 * Il secolo si sceglie in modo che la data non sia nel futuro rispetto a `oggi`.
 */
export function leggiCodiceFiscale(cf0: string, oggi = new Date()): CodiceFiscaleLetto | null {
  const cf = normalizzaCodiceFiscale(cf0);
  if (!/^[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-EHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/.test(cf)) return null;
  let somma = 0;
  for (let i = 0; i < 15; i++) somma += i % 2 === 0 ? DISPARI[cf[i]!]! : pari(cf[i]!);
  if (String.fromCharCode(65 + (somma % 26)) !== cf[15]) return null;
  /* riporta le cifre sostituite per omocodia */
  const c = [...cf];
  for (const i of CIFRE) { const k = OMOCODIA.indexOf(c[i]!); if (k >= 0) c[i] = String(k); }
  const aa = Number(c[6]! + c[7]!), mm = MESI.indexOf(c[8]!) + 1;
  let gg = Number(c[9]! + c[10]!);
  const sesso = gg > 40 ? 'F' : 'M';
  if (gg > 40) gg -= 40;
  const anno = 2000 + aa <= oggi.getFullYear() ? 2000 + aa : 1900 + aa;
  const data = new Date(Date.UTC(anno, mm - 1, gg));
  if (gg < 1 || data.getUTCMonth() !== mm - 1 || data.getUTCDate() !== gg) return null;
  const nato = `${anno}-${String(mm).padStart(2, '0')}-${String(gg).padStart(2, '0')}`;
  return { cf, nato, sesso };
}

/* le tre lettere di cognome e nome, con la regola dell'Agenzia delle Entrate */
function lettere(s: string, nome: boolean): string {
  const t = s.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^A-Z]/g, '');
  const cons = t.replace(/[AEIOU]/g, ''), voc = t.replace(/[^AEIOU]/g, '');
  if (nome && cons.length >= 4) return cons[0]! + cons[2]! + cons[3]!;
  return (cons + voc + 'XXX').slice(0, 3);
}

/**
 * Nome e cognome tornano con le prime sei lettere del codice? Solo un
 * avviso: con nomi stranieri, doppi o scritti diversamente all'anagrafe puo'
 * non tornare anche con un codice giusto.
 */
export function cfTornaConNome(cf: string, nome: string, cognome: string): boolean {
  const c = normalizzaCodiceFiscale(cf);
  return c.slice(0, 3) === lettere(cognome, false) && c.slice(3, 6) === lettere(nome, true);
}
