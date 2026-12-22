/*
 * Il testo che la persona assistita legge prima di dare il consenso (doc 19, blocco 1). È parola per parola la
 * sezione «Informativa per te» del documento pubblicabile (versione assistito-beta-2027-01, 22/12/2026: assistenza, conservazione, basi in una frase; dalla 12d chi si indica come delegato può far entrare altri),
 * la stessa versione stampata nei Moduli A e B. I consensi raccolti con la versione precedente restano validi. Ogni volta che il testo
 * cambia, cambia la versione: l'impronta SHA-256 del testo esatto mostrato resta nella prova del consenso.
 */
export const INFORMATIVA_ASSISTITO = {
  versione: 'assistito-beta-2027-01',
  titolo: 'Un tuo familiare vuole tenere in ordine le informazioni sulla tua salute',
  apertura: 'con un\'app che si chiama Quadro Clinico. Prima di farlo, ti chiediamo il permesso. Qui ti spieghiamo cosa succede, in poche righe.',
  paragrafi: [
    ['Cosa conserva l\'app.', 'I tuoi referti, gli esami, le visite, le medicine che prendi, gli appuntamenti e i tuoi dati anagrafici, compreso il codice fiscale.'],
    ['A cosa serve.', 'Solo a tenere tutto in ordine, in un posto solo, per chi ti aiuta. L\'app non fa diagnosi, non giudica i risultati e non sostituisce il medico.'],
    ['Chi lo vede.', 'Solo le persone che indichi adesso e quelle che i tuoi delegati faranno entrare, una per una: far parte della famiglia non basta. Nessun altro: non i medici, non le assicurazioni, non le aziende. I dati non si vendono e non si usano per pubblicità. Chi gestisce Quadro Clinico non guarda la tua scheda: può vederne una parte solo se chi ti aiuta chiede assistenza e gliela apre, per 24 ore o 7 giorni, oppure per rimediare a una perdita o a una violazione dei dati. Anche questo resta scritto.'],
    ['Per quanto tempo.', 'Finché serve a chi ti aiuta e tu sei d\'accordo. Se ritiri il permesso o chiedi di cancellare, i dati si cancellano; le copie di sicurezza spariscono entro 30 giorni. Resta solo la prova che il permesso c\'era, senza dati sulla salute.'],
    ['Dove sono.', 'Su server in Europa, cifrati, presso un fornitore specializzato. Ogni volta che qualcuno apre la tua scheda, resta scritto chi è stato e quando.'],
    ['L\'intelligenza artificiale.', 'Nessun servizio di intelligenza artificiale legge i tuoi documenti, a meno che tu non abbia dato un permesso apposito. Chi ti aiuta potrà chiederti questo permesso in più, separato da questo, per far trascrivere i documenti da un\'intelligenza artificiale che lavora nell\'Unione europea e non li conserva. Senza quel permesso non succede.'],
    ['Chi è responsabile.', 'Francesco Galiano, che gestisce Quadro Clinico. Puoi scrivergli a supporto@quadroclinico.it, anche senza passare dal tuo familiare. Per comunicazioni formali puoi usare anche la PEC francesco.galiano@pec-mail.it.'],
    ['Puoi cambiare idea quando vuoi.', 'Puoi chiedere di vedere tutto, di correggere qualcosa, di sapere chi ha guardato, di togliere qualcuno, oppure di cancellare tutto. Basta dirlo al tuo familiare o scrivere all\'indirizzo qui sopra. Se hai dato il permesso con il codice arrivato alla tua email, puoi anche cancellare tutto da te, subito, dalla pagina app.quadroclinico.it/cancella-i-miei-dati: nessun familiare può fermarlo. Se dici di no adesso, l\'app non conserverà i tuoi dati sanitari, e non ci saranno conseguenze sulle tue cure.'],
    ['Se qualcosa non va,', 'puoi rivolgerti al Garante per la protezione dei dati personali (www.garanteprivacy.it).'],
  ] as [string, string][],
  chiusura: 'L\'informativa completa, con tutti i dettagli previsti dalla legge (articoli 13 e 14 del Regolamento europeo 2016/679), è su www.quadroclinico.it/privacy e il tuo familiare può stamparla per te.',
  dichiarazione: 'Acconsento che i dati sulla mia salute siano conservati e organizzati in Quadro Clinico, per le finalità descritte, e autorizzo le persone indicate a vedere e aggiornare la mia scheda. Chi indico come delegato può far entrare altri familiari o persone che mi aiutano, e togliere il loro accesso. Posso sapere in ogni momento chi vede la mia scheda e togliere chiunque, delegato compreso, o revocare questo consenso, senza conseguenze sulle mie cure.',
  dichiarazioneRappresentante: 'Dichiaro di aver letto l\'informativa e, per conto della persona rappresentata, acconsento che i dati sulla sua salute siano conservati e organizzati in Quadro Clinico e resi visibili alle persone indicate. Dichiaro che i miei poteri sono in vigore e che comunicherò se dovessero cessare o cambiare; se sono un genitore, che l\'altro genitore è d\'accordo, salvo che la responsabilità spetti solo a me. Quando possibile, ho informato la persona e ne ho tenuto conto.',
} as const;

/** Le versioni in cui la persona autorizza il delegato a far entrare altri. Con un testo più vecchio i delegati restano, ma per far entrare qualcuno serve il permesso nuovo. */
export const VERSIONI_CON_DELEGA: readonly string[] = ['assistito-beta-2026-12d', 'assistito-beta-2027-01'];

/** Il testo esatto, in una forma sola: è questo che si impronta (SHA-256). */
export function testoInformativa(rappresentante = false): string {
  const i = INFORMATIVA_ASSISTITO;
  return [`${i.titolo} ${i.apertura}`, ...i.paragrafi.map(([a, b]) => `${a} ${b}`), i.chiusura, rappresentante ? i.dichiarazioneRappresentante : i.dichiarazione].join('\n\n');
}

/** Le versioni che spiegano l'assistenza: con un permesso più vecchio la scheda non si apre all'assistenza, prima si chiede quello nuovo. */
export const VERSIONI_CON_ASSISTENZA: readonly string[] = ['assistito-beta-2027-01'];
