/*
 * Il testo che la persona assistita legge prima di dare il consenso (doc 19, blocco 1). È parola per parola la
 * sezione «Informativa per te» del documento pubblicabile (versione assistito-beta-2027-01b: la 01 divisa in quattro parti e con frasi più brevi; dalla 12d chi si indica come delegato può far entrare altri),
 * la stessa versione stampata nei Moduli A e B. I consensi raccolti con la versione precedente restano validi. Ogni volta che il testo
 * cambia, cambia la versione: l'impronta SHA-256 del testo esatto mostrato resta nella prova del consenso.
 */
export const INFORMATIVA_ASSISTITO = {
  versione: 'assistito-beta-2027-01b',
  titolo: 'Un tuo familiare vuole tenere in ordine le informazioni sulla tua salute',
  apertura: 'con un\'app che si chiama Quadro Clinico. Prima ti chiediamo il permesso. Qui trovi cosa succede ai tuoi dati, chi li vede e cosa puoi fare tu.',
  sezioni: [
    { titolo: 'I tuoi dati', punti: [
      ['Cosa conserva l\'app.', 'I tuoi referti, gli esami, le visite, le medicine che prendi e gli appuntamenti. Anche i tuoi dati anagrafici, compreso il codice fiscale.'],
      ['A cosa serve.', 'Solo a tenere tutto in ordine, in un posto solo, per chi ti aiuta. L\'app non fa diagnosi, non giudica i risultati e non sostituisce il medico.'],
      ['Dove sono.', 'Su server in Europa, cifrati, presso un fornitore specializzato.'],
      ['Per quanto tempo.', 'Finché serve a chi ti aiuta e tu sei d\'accordo. Se ritiri il permesso o chiedi di cancellare, i dati si cancellano. Le copie di sicurezza spariscono entro 30 giorni. Resta solo la prova che il permesso c\'era, senza dati sulla salute.'],
    ] },
    { titolo: 'Chi li vede', punti: [
      ['Solo le persone scelte.', 'Quelle che indichi adesso e quelle che i tuoi delegati faranno entrare, una per una. Far parte della famiglia non basta.'],
      ['Nessun altro.', 'Non le assicurazioni e non le aziende. Un medico li vede solo se tu o un tuo delegato lo fate entrare. I dati non si vendono e non si usano per la pubblicità.'],
      ['Chi gestisce Quadro Clinico.', 'Non guarda la tua scheda, tranne in due casi. Il primo è quando chi ti aiuta chiede assistenza e gliela apre, tutta o in parte, per 24 ore o 7 giorni. Il secondo è per rimediare a una perdita o a una violazione dei dati.'],
      ['Resta tutto scritto.', 'Ogni volta che qualcuno apre la tua scheda, resta scritto chi è stato e quando.'],
      ['L\'intelligenza artificiale.', 'Non legge i tuoi documenti senza un permesso apposito, separato da questo. Se un giorno te lo chiederanno, servirà solo a trascrivere i documenti. Il servizio lavora nell\'Unione europea e non li conserva. Puoi dire di no.'],
    ] },
    { titolo: 'Cosa puoi fare tu', punti: [
      ['Cambiare idea quando vuoi.', 'Puoi chiedere di vedere tutto, di correggere qualcosa, di sapere chi ha guardato, di togliere qualcuno o di cancellare tutto. Basta dirlo al tuo familiare o scrivere a supporto@quadroclinico.it.'],
      ['Cancellare tutto da te.', 'Se dai il permesso con il codice che arriva alla tua email, puoi cancellare tutto subito, dalla pagina app.quadroclinico.it/cancella-i-miei-dati: nessun familiare può fermarlo.'],
      ['Dire di no adesso.', 'L\'app non conserverà i tuoi dati sanitari. Per le tue cure non cambia niente.'],
    ] },
    { titolo: 'A chi rivolgerti', punti: [
      ['Il responsabile dei dati.', 'È Francesco Galiano, che gestisce Quadro Clinico. Puoi scrivergli a supporto@quadroclinico.it, anche senza passare dal tuo familiare. Per comunicazioni formali puoi usare anche la PEC francesco.galiano@pec-mail.it.'],
      ['Se qualcosa non va.', 'Puoi rivolgerti al Garante per la protezione dei dati personali (www.garanteprivacy.it).'],
    ] },
  ] as { titolo: string; punti: [string, string][] }[],
  chiusura: 'L\'informativa completa, con tutti i dettagli previsti dalla legge (articoli 13 e 14 del Regolamento europeo 2016/679), è su www.quadroclinico.it/privacy e il tuo familiare può stamparla per te.',
  dichiarazione: 'Acconsento che i dati sulla mia salute siano conservati e organizzati in Quadro Clinico, per le finalità descritte, e autorizzo le persone indicate a vedere e aggiornare la mia scheda. Chi indico come delegato può far entrare altri familiari o persone che mi aiutano, e togliere il loro accesso. Posso sapere in ogni momento chi vede la mia scheda e togliere chiunque, delegato compreso, o revocare questo consenso, senza conseguenze sulle mie cure.',
  dichiarazioneRappresentante: 'Dichiaro di aver letto l\'informativa e, per conto della persona rappresentata, acconsento che i dati sulla sua salute siano conservati e organizzati in Quadro Clinico e resi visibili alle persone indicate. Dichiaro che i miei poteri sono in vigore e che comunicherò se dovessero cessare o cambiare. Se sono un genitore, dichiaro che l\'altro genitore è d\'accordo, salvo che la responsabilità spetti solo a me. Quando possibile, ho informato la persona e ne ho tenuto conto.',
} as const;

/** Lo stesso contenuto, per chi segue sé stesso e lo legge dal suo account (0067): qui non c'è un familiare che chiede. */
export const INFORMATIVA_PER_SE = {
  versione: 'per-se-beta-2026-12',
  titolo: 'I dati sulla tua salute sono tuoi.',
  apertura: 'Qui trovi cosa succede ai tuoi dati su Quadro Clinico, chi li vede e cosa puoi fare.',
  sezioni: [
    { titolo: 'I tuoi dati', punti: [
      ['Cosa conserva l\'app.', 'I referti, gli esami, le visite, le medicine e gli appuntamenti che scrivi o carichi. Anche i tuoi dati anagrafici, compreso il codice fiscale.'],
      ['A cosa serve.', 'Solo a tenere tutto in ordine, in un posto solo. L\'app non fa diagnosi, non giudica i risultati e non sostituisce il medico.'],
      ['Dove sono.', 'Su server in Europa, cifrati, presso un fornitore specializzato.'],
      ['Per quanto tempo.', 'Finché vuoi tu. Se ritiri il consenso o cancelli la scheda, i dati si cancellano. Le copie di sicurezza spariscono entro 30 giorni. Resta solo la prova che il consenso c\'era, senza dati sulla salute.'],
    ] },
    { titolo: 'Chi li vede', punti: [
      ['Tu, e chi fai entrare.', 'Una persona per volta, e decidi tu cosa può fare. Chi indichi come delegato può far entrare altri. Far parte della famiglia non basta.'],
      ['Nessun altro.', 'Non le assicurazioni e non le aziende. I dati non si vendono e non si usano per la pubblicità.'],
      ['Chi gestisce Quadro Clinico.', 'Non guarda la tua scheda, tranne in due casi. Il primo è quando tu o un tuo delegato chiedete assistenza e gliela aprite, tutta o in parte, per 24 ore o 7 giorni. Il secondo è per rimediare a una perdita o a una violazione dei dati.'],
      ['Resta tutto scritto.', 'Ogni volta che qualcuno apre la tua scheda, resta scritto chi è stato e quando.'],
      ['L\'intelligenza artificiale.', 'Non legge i tuoi documenti senza un permesso apposito, separato da questo. Se un giorno te lo chiederemo, servirà solo a trascrivere i documenti. Il servizio lavora nell\'Unione europea e non li conserva. Puoi dire di no.'],
    ] },
    { titolo: 'Cosa puoi fare', punti: [
      ['Cambiare idea quando vuoi.', 'Dall\'app puoi vedere tutto, correggere, sapere chi ha guardato, togliere chiunque e cancellare la scheda. Puoi anche scrivere a supporto@quadroclinico.it.'],
      ['Cancellare tutto subito.', 'Dalla pagina app.quadroclinico.it/cancella-i-miei-dati, con un codice che arriva alla tua email. Nessuno può fermarlo.'],
      ['Dire di no adesso.', 'L\'app non conserverà i tuoi dati sanitari. Per le tue cure non cambia niente.'],
    ] },
    { titolo: 'A chi rivolgerti', punti: [
      ['Il responsabile dei dati.', 'È Francesco Galiano, che gestisce Quadro Clinico. Puoi scrivergli a supporto@quadroclinico.it. Per comunicazioni formali puoi usare anche la PEC francesco.galiano@pec-mail.it.'],
      ['Se qualcosa non va.', 'Puoi rivolgerti al Garante per la protezione dei dati personali (www.garanteprivacy.it).'],
    ] },
  ] as { titolo: string; punti: [string, string][] }[],
  chiusura: 'L\'informativa completa, con tutti i dettagli previsti dalla legge (articoli 13 e 14 del Regolamento europeo 2016/679), è su www.quadroclinico.it/privacy.',
  dichiarazione: 'Acconsento che i dati sulla mia salute siano conservati e organizzati in Quadro Clinico, per le finalità descritte. La mia scheda la vede solo chi faccio entrare. Chi indico come delegato può far entrare altre persone che mi aiutano, e togliere il loro accesso. Posso sapere in ogni momento chi vede la mia scheda, togliere chiunque, delegato compreso, o revocare questo consenso, senza conseguenze sulle mie cure.',
} as const;

/** Le versioni in cui la persona autorizza il delegato a far entrare altri. Con un testo più vecchio i delegati restano, ma per far entrare qualcuno serve il permesso nuovo. */
export const VERSIONI_CON_DELEGA: readonly string[] = ['assistito-beta-2026-12d', 'assistito-beta-2027-01', 'assistito-beta-2027-01b', 'per-se-beta-2026-12'];

/** Il testo esatto, in una forma sola: è questo che si impronta (SHA-256). */
export function testoInformativa(rappresentante = false): string {
  const i = INFORMATIVA_ASSISTITO;
  return [`${i.titolo} ${i.apertura}`, ...i.sezioni.flatMap((s) => [s.titolo, ...s.punti.map(([a, b]) => `${a} ${b}`)]), i.chiusura, rappresentante ? i.dichiarazioneRappresentante : i.dichiarazione].join('\n\n');
}

/** Come sopra, per chi segue sé stesso. */
export function testoPerSe(): string {
  const i = INFORMATIVA_PER_SE;
  return [`${i.titolo} ${i.apertura}`, ...i.sezioni.flatMap((s) => [s.titolo, ...s.punti.map(([a, b]) => `${a} ${b}`)]), i.chiusura, i.dichiarazione].join('\n\n');
}

/** Le versioni che spiegano l'assistenza: con un permesso più vecchio la scheda non si apre all'assistenza, prima si chiede quello nuovo. */
export const VERSIONI_CON_ASSISTENZA: readonly string[] = ['assistito-beta-2027-01', 'assistito-beta-2027-01b', 'per-se-beta-2026-12'];
