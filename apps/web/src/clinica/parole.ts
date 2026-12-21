/* Parole che servono in più posti, senza dipendenze (così gli import non girano in tondo). */
/** Quando si prende una medicina legata alle sedute (0060): «dal giorno dopo la seduta, per 3 giorni». `di`: «la seduta» o «ogni seduta». */
export function quandoDopo(dopo: number, per: number, di: 'la seduta' | 'ogni seduta' = 'la seduta'): string {
  const n = Math.abs(dopo), g = dopo === 0 ? `giorno ${di === 'la seduta' ? 'della' : 'di ogni'} seduta` : dopo > 0 ? `${n === 1 ? 'giorno' : `${n}° giorno`} dopo ${di}` : `${n === 1 ? 'giorno' : `${n}° giorno`} prima ${di === 'la seduta' ? 'della' : 'di ogni'} seduta`;
  return per === 1 ? `il ${g}` : `dal ${g}, per ${per} giorni`;
}
