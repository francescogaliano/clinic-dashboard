/*
 * I testi da accettare all'ingresso: una sintesi vera e il link al testo completo pubblicato sul sito, con la stessa
 * versione di VERSIONI_DOCUMENTI (packages/shared). Un testo legale cambia in tre posti insieme: il documento
 * pubblicabile, il sito (sito/termini.html, sito/privacy.html) e la versione qui (doc 25).
 */
export const DOCUMENTI = {
  termini: {
    titolo: "Termini d'uso",
    url: 'https://www.quadroclinico.it/termini',
    testo: [
      'Quadro Clinico archivia e ordina referti, esami, medicine e appuntamenti. Non è un dispositivo medico: non fa diagnosi, non giudica i valori e non sostituisce il medico.',
      'Puoi aggiungere una persona solo se te lo permette, o se sei il suo rappresentante legale (per un minore, d’accordo con l’altro genitore).',
      'Il servizio è in prova e gratuito. I dati restano tuoi: puoi scaricarli o chiudere l’account quando vuoi.',
    ],
  },
  privacy: {
    titolo: 'Informativa privacy',
    url: 'https://www.quadroclinico.it/privacy#informativa',
    testo: [
      'I dati stanno su server nell’Unione europea e li vedono solo le persone scelte per ogni scheda: essere in famiglia non basta.',
      'Non vendiamo dati e non facciamo pubblicità. Nessun servizio di intelligenza artificiale riceve i dati senza un consenso separato della persona o del suo rappresentante legale. La trascrizione dei documenti, oggi in prova, arriverà nei piani a pagamento, nell’Unione europea e senza conservazione.',
      'Ogni accesso alla scheda resta registrato: puoi vedere chi ha visto cosa, scaricare tutto o cancellare.',
    ],
  },
} as const;

/*
 * Le dichiarazioni di chi aggiunge una persona. Non sono il permesso della persona: lo precedono. La scheda nasce
 * in bozza (solo anagrafica) e diventa attiva quando arriva il permesso con una prova (codice alla sua email, firma
 * col dito con il documento, o modulo), come nel doc 19 e nella migrazione 0035.
 */
export const DICHIARAZIONI = {
  se_stesso: {
    titolo: 'Sono io',
    sotto: 'Traccio i miei dati di salute.',
    dichiarazione: 'Voglio conservare qui i miei dati sulla salute. Lo confermo subito dopo con il codice che arriva alla mia email: fino ad allora la scheda contiene solo l’anagrafica.',
  },
  consenso_interessato: {
    titolo: 'Decide da sé',
    sotto: 'Per esempio un genitore autonomo che ti ha chiesto di aiutarlo: il permesso lo dà lui.',
    dichiarazione: 'Chiederò il permesso alla persona. Finché non lo dà (con il codice alla sua email, la sua firma o il modulo firmato), la scheda contiene solo l’anagrafica.',
  },
  rappresentante_legale: {
    titolo: 'Una persona di cui sono rappresentante legale',
    sotto: 'Tutore, amministratore di sostegno con poteri sulla salute, genitore di un minore.',
    dichiarazione: 'Dichiaro di essere il suo rappresentante legale e di agire nel suo interesse. Il consenso lo do subito dopo con il Modulo B: fino ad allora la scheda contiene solo l’anagrafica.',
  },
} as const;

/** Per il genitore di un minore (stesso passo del rappresentante). */
export const DICHIARAZIONE_GENITORE = 'Dichiaro di essere il genitore o chi ha la responsabilità del minore, e di agire nel suo interesse. Il consenso lo do subito dopo con il Modulo B: fino ad allora la scheda contiene solo l’anagrafica.';
