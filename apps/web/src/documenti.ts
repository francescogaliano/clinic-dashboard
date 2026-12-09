/*
 * Testi dei documenti da accettare.
 * SONO BOZZE: servono a far funzionare il flusso in sviluppo. Prima di qualsiasi
 * utente esterno vanno sostituite con testi scritti con un legale, e va
 * cambiata la versione in VERSIONI_DOCUMENTI (packages/shared).
 */
export const DOCUMENTI = {
  termini: {
    titolo: "Termini d'uso",
    testo: [
      'Quadro è un archivio: aiuta a conservare e ordinare referti, esami, medicine e appuntamenti.',
      'Non interpreta i dati, non fa diagnosi e non sostituisce il parere di un medico.',
      'Sei responsabile di ciò che carichi e delle persone che inviti nel tuo spazio.',
    ],
  },
  privacy: {
    titolo: 'Informativa privacy',
    testo: [
      'I dati sono conservati su server in Unione Europea.',
      'Nessun dato viene usato per pubblicità o venduto a terzi.',
      "Puoi esportare o cancellare i tuoi dati in qualsiasi momento; ogni accesso ai dati viene registrato e puoi consultarlo.",
    ],
  },
} as const;

export const DICHIARAZIONI = {
  se_stesso: {
    titolo: 'Sono io',
    sotto: 'Traccio i miei dati di salute.',
    dichiarazione: 'Acconsento al trattamento dei miei dati relativi alla salute per le finalità del servizio.',
  },
  consenso_interessato: {
    titolo: 'Una persona che ha dato il suo consenso',
    sotto: 'Per esempio un genitore autonomo che ti ha chiesto di aiutarlo.',
    dichiarazione: 'Dichiaro che la persona interessata ha acconsentito al trattamento dei suoi dati relativi alla salute in questo servizio.',
  },
  rappresentante_legale: {
    titolo: 'Una persona di cui sono rappresentante legale',
    sotto: 'Tutore, amministratore di sostegno, genitore di un minore.',
    dichiarazione: 'Dichiaro di essere rappresentante legale della persona e di agire nel suo interesse.',
  },
} as const;
