/*
 * Gradi di parentela (e gli altri legami: amico, medico, assistente).
 *
 * Una parentela si legge in due versi: per Anna, Giulio e' «suo padre»; per
 * Giulio, Anna e' «sua figlia». Si salvano tutti e due (tabella `parentele`):
 *   relazione = chi e' la PERSONA per l'utente   (padre)
 *   inversa   = chi e' l'UTENTE per la persona   (figlia)
 * Dal verso noto si ricava l'altro quando il sesso di chi sta dall'altra parte
 * e' noto: quello della persona viene dal codice fiscale, quello dell'utente no.
 * Quando non si puo' ricavare, resta vuoto: meglio niente che un'etichetta sbagliata.
 */

/** Le categorie, senza genere: ognuna ha il suo verso opposto. */
const CATEGORIE = {
  io: { m: 'io', f: 'io', opposta: 'io' },
  genitore: { m: 'padre', f: 'madre', opposta: 'figlio' },
  figlio: { m: 'figlio', f: 'figlia', opposta: 'genitore' },
  coniuge: { m: 'marito', f: 'moglie', opposta: 'coniuge' },
  compagno: { m: 'compagno', f: 'compagna', opposta: 'compagno' },
  fratello: { m: 'fratello', f: 'sorella', opposta: 'fratello' },
  nonno: { m: 'nonno', f: 'nonna', opposta: 'nipote' },
  nipote: { m: 'nipote', f: 'nipote', opposta: null }, // nipote di nonno o di zio: il verso opposto non si sa
  zio: { m: 'zio', f: 'zia', opposta: 'nipote' },
  cugino: { m: 'cugino', f: 'cugina', opposta: 'cugino' },
  suocero: { m: 'suocero', f: 'suocera', opposta: 'genero' },
  genero: { m: 'genero', f: 'nuora', opposta: 'suocero' },
  cognato: { m: 'cognato', f: 'cognata', opposta: 'cognato' },
  amico: { m: 'amico', f: 'amica', opposta: 'amico' },
  assistito: { m: 'assistito', f: 'assistita', opposta: null },
  assistente: { m: 'assistente familiare', f: 'assistente familiare', opposta: 'assistito' },
  infermiere: { m: 'infermiere', f: 'infermiera', opposta: 'assistito' },
  medico: { m: 'medico', f: 'medica', opposta: 'assistito' },
  tutore: { m: 'tutore', f: 'tutrice', opposta: 'assistito' },
  altro: { m: 'altro', f: 'altro', opposta: 'altro' },
} as const satisfies Record<string, { m: string; f: string; opposta: string | null }>;
type Categoria = keyof typeof CATEGORIE;

/** Tutte le parole ammesse (il database ha lo stesso elenco in un CHECK). */
export const RELAZIONI = [...new Set(Object.values(CATEGORIE).flatMap((c) => [c.m, c.f]))] as readonly string[];

/** Chi è un contatto d'emergenza per la persona (0044): le stesse parole, viste dalla parte della persona, più i vicini. Stesso elenco nel CHECK del database. */
export const LEGAMI = [...RELAZIONI.filter((r) => !['io', 'assistito', 'assistita'].includes(r)), 'vicino', 'vicina'] as readonly string[];

const FEMMINILI = new Set(['madre', 'figlia', 'moglie', 'compagna', 'sorella', 'nonna', 'zia', 'cugina', 'suocera', 'nuora', 'cognata', 'amica', 'assistita', 'infermiera', 'medica', 'tutrice']);

export type Sesso = '' | 'M' | 'F';

function categoria(parola: string): Categoria | null {
  for (const [k, c] of Object.entries(CATEGORIE)) if (c.m === parola || c.f === parola) return k as Categoria;
  return null;
}

/** La parola nel genere giusto; senza sesso noto, la forma maschile se c'e' una sola parola, altrimenti "". */
function declina(cat: Categoria, sesso: Sesso): string {
  const c = CATEGORIE[cat];
  if (c.m === c.f) return c.m;
  if (sesso === 'M') return c.m;
  if (sesso === 'F') return c.f;
  return '';
}

/**
 * Il verso opposto: Anna dice che Giulio e' suo «padre» -> Anna per Giulio e' «figlia»,
 * se si sa che Anna e' una donna (`sessoAltro`). "" quando non si puo' dire.
 */
export function inversa(parola: string, sessoAltro: Sesso): string {
  const cat = categoria(parola);
  const opp = cat ? CATEGORIE[cat].opposta : null;
  return opp ? declina(opp, sessoAltro) : '';
}

/** Il sesso che una parola implica: «madre» -> F. Serve a chi non ha codice fiscale. */
export function sessoDaRelazione(parola: string): Sesso {
  const cat = categoria(parola);
  if (!cat) return '';
  const c = CATEGORIE[cat];
  if (c.m === c.f) return '';
  return FEMMINILI.has(parola) ? 'F' : 'M';
}

/** «tuo padre», «tua madre», «sei tu»; "" se la parola e' vuota. */
export function tuo(parola: string): string {
  if (!parola) return '';
  if (parola === 'io') return 'sei tu';
  if (parola === 'altro') return '';
  return `${FEMMINILI.has(parola) ? 'tua' : 'tuo'} ${parola}`;
}

/** Le scelte per «Chi e' X per te», nel genere della persona (entrambi se non si sa). */
export function scelteRelazione(sesso: Sesso): { principali: string[]; altre: string[] } {
  const g = (cats: Categoria[]) => cats.flatMap((k) => {
    const c = CATEGORIE[k];
    if (c.m === c.f) return [c.m];
    return sesso === 'M' ? [c.m] : sesso === 'F' ? [c.f] : [c.m, c.f];
  });
  return {
    principali: ['io', ...g(['genitore', 'figlio', 'coniuge', 'nonno'])],
    altre: g(['fratello', 'compagno', 'nipote', 'zio', 'cugino', 'suocero', 'genero', 'cognato', 'amico', 'assistito']).concat('altro'),
  };
}

/** Le scelte per «Chi e' per lei/lui» di chi si invita: il genere non si sa, si mostrano entrambe le forme. */
export const SCELTE_INVITATO: string[] = (['figlio', 'coniuge', 'compagno', 'fratello', 'nipote', 'genitore', 'genero', 'cognato', 'cugino', 'amico', 'assistente', 'infermiere', 'medico', 'tutore'] as Categoria[])
  .flatMap((k) => { const c = CATEGORIE[k]; return c.m === c.f ? [c.m] : [c.m, c.f]; }).concat('altro');
