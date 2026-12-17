# Decisioni di Quadro, con il perché

Registro delle scelte del prodotto, dalla più vecchia. Ogni voce dice cosa si è deciso, perché, cosa si è scartato e
dove si vede nel codice. Le decisioni della vecchia app sono in `03-DECISIONI-E-PERCHE.md`. Le decisioni minute di
interfaccia e di modello fra le chat stanno nel documento di progetto `00-LAVORO-IN-PARALLELO`, «Decisioni comuni»:
qui c'è solo ciò che regge la struttura.

Una decisione nuova si aggiunge in fondo alla sezione giusta. Una decisione cambiata non si cancella: si scrive la nuova
con «(sostituisce …)».

## Piattaforma

| Data | Decisione | Perché | Scartato | Dove |
|---|---|---|---|---|
| 15/10/2026 | Cloudflare: Workers per l'API, D1 per il database, R2 per i file, tutto in giurisdizione UE | database relazionale gratuito, dati in Europa con un vincolo che non si toglie | Firebase (database a documenti, inadatto a dati fatti di relazioni); Supabase e GCP (a pagamento; il gratuito di Supabase va in pausa e non fa copie) | `infra/README.md` |
| 15/10/2026 | Regole di portabilità: SQL valido anche su Postgres, file per chiave logica con SHA-256, l'app parla solo con la sua API, login in un punto solo, id conservati | poter cambiare fornitore riscrivendo solo lo strato dati | — | `CLAUDE.md` regola 3 |
| 15/10/2026 | Le regole sui dati stanno nel database come vincoli; ogni errore storico diventa un vincolo con la sua prova | gli errori della vecchia app venivano da dati incoerenti | controlli solo nel codice | `scripts/prova-vincoli.mjs` |
| 12/2026 | Da strumento personale a **prodotto** per chi segue la salute di un familiare, costruito prima per Francesco e suo padre | — | — | doc 08 |
| 12/2026 | App web React + Vite, da impacchettare con Capacitor per gli store quando serviranno notifiche affidabili | un solo codice per telefono e computer | app native | `apps/web` |
| 12/2026 | Un Worker per ambiente (dev, staging, prod) che serve app e API sulla stessa origine | cookie e anti-CSRF semplici, niente CORS | app e API su domini separati | `wrangler.jsonc` |
| 12/2026 | Il codice arriva su Cloudflare solo dalla pipeline GitHub; produzione solo con il via di Francesco | ogni versione in prod è provata e voluta | pubblicazioni a mano | `.github/workflows/ci.yml` |
| 14/12/2026 | **Piano Workers Paid** (5 $/mese) | 30 s di CPU per richiesta e 15 minuti per il Cron: copie del database e lavori programmati senza acrobazie; Time Travel di D1 a 30 giorni | restare sul gratuito (10 ms di CPU, 50 query per invocazione) | `infra/README.md` |

## Dominio e sito

| Data | Decisione | Perché | Scartato | Dove |
|---|---|---|---|---|
| 10/12/2026 | Dominio `quadroclinico.it` su Register.it, **DNS lasciati su Register** | la casella di posta di Register funziona solo con i suoi DNS | spostare i nameserver su Cloudflare | doc 09 |
| 10/12/2026 | `app.` arriva al Worker attraverso un progetto Pages ponte, senza logica | senza zona Cloudflare un Worker non può avere un dominio suo; per il browser l'origine resta una | — | `apps/ponte` |
| 10/12/2026 | Sito di presentazione statico su `www.`, nato dai mockup, caratteri ospitati nel sito, `noindex` finché mancano i testi legali | niente servizi di terzi né cookie | Google Fonts, costruttori di siti | `sito/` |
| 14/12/2026 | Produzione senza indirizzo `workers.dev`; query string oscurata nei log | una sola porta d'ingresso; niente dati personali nei log | — | `wrangler.jsonc` |
| 15/12/2026 | Informativa completa in fondo a `/privacy` e termini in `/termini`; tolto il `noindex`; titolare con email e PEC, senza indirizzo di casa | i testi richiamati dall'app devono esistere; il resto del sito allineato ai testi (ruoli, consenso, eliminazione con conferma, dati conservati in UE ma elaborati anche fuori) | pagina `/informativa` separata (l'app rimanda già a `/privacy`) | `sito/` |
| aperta | Nome commerciale | criteri e scarti nel doc 09 | — | — |

## Regole di prodotto

| Data | Decisione | Perché | Dove |
|---|---|---|---|
| 17/12/2026 | **Il giorno di un esame è quello in cui è stato fatto, mai quello dell'esito**. «È arrivato: carico il referto» apre il caricamento, non la modifica dell'esame; «Segna fatto · oggi» dal menu del percorso non c'è più: si chiede sempre quando (`Andata`) | registrando l'esito un esame si era ritrovato con la data in cui l'esito è arrivato | `Esito.tsx`, `Andata.tsx`, `Binario.tsx`, prova in `agenda.test.ts` |
| 17/12/2026 | **Ogni passo dice da chi nasce, con il nome di tutte le origini**; tornando dal medico che aveva mandato da un altro specialista, in «Cosa portare» ci sono anche gli esami chiesti insieme a quella visita. Solo se si sa che il medico è diverso, e se nessuno li ha già guardati | «dalla visita del…» non diceva quale, e il foglio seguiva un'origine sola | `catena.ts`, `Binario.tsx`, prova in `catena.test.ts` |
| 17/12/2026 | **«Da prenotare» solo per ciò che si prenota** (visite, esami, vaccini, ricoveri…); sentire il medico, un certificato, un promemoria sono «da fare». Per sentire il medico si può dire il giorno | una telefonata si leggeva «da prenotare entro» | `siPrenota` e `daFissare` in `comuni.ts` |
| 17/12/2026 | **Un documento in un pannello si apre e si modifica**: la riga apre il file, «modifica» apre lo stesso foglio dell'Archivio (nome, tipo, data, file, elimina). «L'esito» mostra quello che c'è già, ognuno da cambiare | da un pannello si poteva solo aprire, e «L'esito» lasciava solo aggiungere | `DocInScheda` in `Documenti.tsx`, `FoglioEsitoFatto` in `Evento.tsx` |
| 17/12/2026 | **L'esito è arrivato solo con un referto o una lettera di dimissione** (o valori, testo del referto, «segnato arrivato»): impegnative, ricette, fatture non contano | un esame con solo l'impegnativa risultava «Esito arrivato» e spariva dagli esiti da ricevere | `haReferto` in `comuni.ts`, `percorsi.ts`, prove in `agenda.test.ts` e `referto.test.ts` |
| 12/2026 | **Niente interpretazione clinica**: nessuna soglia, giudizio, diagnosi o allarme; il catalogo non ha intervalli | resta fuori dal regolamento sui dispositivi medici (MDR) | `CLAUDE.md` regola 5 |
| 16/12/2026 | **Percorsi: una vista sola**. Le schede delle Linee tengono tutti i loro pezzi; la linea dentro diventa una metropolitana con il ramo che scende dal passo che l'ha chiesto e un ＋ solo in fondo alla linea e al ramo (canvas NP1). Il link alla Mappa non c'è più | due viste dello stesso percorso confondevano («troppo complicato», prima prova di un amico) | `Cammino.tsx` |
| 16/12/2026 | **Passo intermedio** sulla linea: nessun segno nuovo, si tocca la fermata e nel fumetto c'è «＋ un passo dopo questo». Se dopo c'è già qualcosa si chiede se quello nasce dal passo nuovo: sì = si mette in mezzo, no = esce di lato come ramo (sostituisce «da decidere») | i ＋ fra ogni fermata erano troppo fitti; «nasce da» dice chi ha chiesto cosa, e spostarlo da solo potrebbe scrivere una cosa falsa | `Cammino.tsx` (da fare) |
| 16/12/2026 | **I rami si vedono sulla linea**: la linea è la strada verso il prossimo passo, il resto scende dalla fermata che l'ha chiesto e, se serve a una visita dopo, rientra | in una fila sola non si capiva da dove venisse ogni cosa; niente da compilare: i rami si ricavano da «nasce da» | `rami.ts`, canvas BR |
| 16/12/2026 | **Un passo si sposta scegliendo la fermata sul disegno**, non da un elenco di nomi; si può staccare, e si sceglie se ciò che ne nasce viene con lui. Dare un nome a un ramo o chiuderlo: non fatto | Francesco: «bisogna poter selezionare anche visivamente, molto importante l'aspetto di navigazione visiva» | `Sposta.tsx`, canvas BR |
| 16/12/2026 | Esami chiesti insieme su una riga sola, con un binario sotto e uno sopra. **Superata la sera stessa** | i due binari insieme sembravano un giro circolare, e l'esame non ancora guardato restava da solo | canvas CF, CV |
| 16/12/2026 | **Sulla linea solo le visite, gli esami sotto, uno per riga**: escono da chi li ha chiesti e arrivano a chi li ha guardati, sempre verso destra. La linea resta in alto, non al centro | Francesco: la PET è un esame e non deve stare fra le visite; in alto le visite sono sempre alla stessa altezza e le righe sotto non si dividono in due | `rami.ts`, canvas SC1–SC12 |
| 17/12/2026 | **Un pulsante solo per collegare, spostare e staccare**, guidato: cosa vuoi fare, prima, dopo, controlla (sostituisce «Sposta o stacca» del 16/12). Lo schema prima · questo · dopo resta sempre in vista, con ciò che c'è già preselezionato; più passi per lato, anche di percorsi diversi. Scartata una schermata unica «chi l'ha chiesto, chi l'ha guardato» | un esame chiesto da due medici non si riusciva a collegare a chi l'ha guardato; Francesco: ogni scelta deve guidare a un prima e un dopo | `Collega.tsx`, `legami.ts` |
| 17/12/2026 | **Più passi dallo stesso lato si disegnano alla pari**, non in colonna, nella scheda e nella pagina del percorso | in colonna sembravano uno figlio dell'altro | `Scheda.tsx`, `Binario.tsx` |
| 17/12/2026 | **I collegamenti si salvano solo con una conferma**, e il suggerimento «chi l'ha guardato?» sta dentro «Collega, sposta o stacca», col perché di ogni proposta. Tolto «Sì, collega» dal fumetto | salvava subito e sulla linea confondeva (Francesco) | `Collega.tsx`, `legami.ts` |
| 17/12/2026 | **Pomate, medicazioni, cerotti sono cure come le medicine**, distinte dall'unità, senza un campo nuovo; in un sintomo se ne segnano quante se ne vuole. Un rimedio senza medicine (ghiaccio, riposo) resta testo | in un sintomo si sceglieva una sola medicina e le pomate non si riconoscevano | `scorte.ts`, `CureUsate.tsx` |
| 17/12/2026 | **Il percorso delle medicine vale per tutte le cure: cambiano le parole, non i passi**. Il primo giorno nessuna dose è «in ritardo» | funzionava già, ma diceva «si prende» di una garza; chi inserisce una cura alle 11 non ha saltato la dose delle 8. L'ora di inserimento non è salvata: si guarda il giorno d'inizio | `scorte.ts`, `PercorsoMedicina.tsx`, `Oggi.tsx` |
| 16/12/2026 | **Più origini si scelgono subito**, anche fra le cose ancora da fare, e un esame può servire a più visite; accendendo un esame si spegne la visita che l'ha chiesto | «fai questi esami e poi torna» è il caso più comune | 0046, `Guidato.tsx`, `racconto.ts` |
| 16/12/2026 | **Una visita si salva in una scrittura sola**, con tutto ciò che ne nasce: o entra tutto o niente; una chiave scelta dal telefono evita i doppioni se si ripreme Salva | prima erano tante chiamate in fila: un errore a metà lasciava la visita monca e il secondo Salva la raddoppiava | `visite.ts`, 0042 |
| 16/12/2026 | **Un passo incompleto si può salvare, se lo decide chi scrive** («Non lo so», «Basta così: salvo quello che c'è»): `da_completare` dice cosa ha lasciato per dopo. L'app non lo deduce e non blocca | chi assiste spesso non sa tutto subito; meglio una visita con un pezzo da finire che una visita non scritta | 0042 |
| 16/12/2026 | **Ciò che il percorso chiede ha sempre un posto dove stare**: niente domande la cui risposta non si salva | per una visita fatta il modulo chiedeva chi accompagnava, pubblico o privato, indirizzo, telefono e codice, e li perdeva | 0042, `Guidato.tsx` |
| 16/12/2026 | Esami sulla stessa ricetta: **impegni separati con la stessa ricetta** (`ricetta_gruppo`), mostrati insieme | un holter e un prelievo si fanno in giorni diversi e hanno ognuno il suo referto: un impegno solo non si potrebbe chiudere a metà | 0042 |
| 16/12/2026 | Oggi: tre numeri grandi al posto della frase, titolo «Le cose da fare» e freccia verso la scheda, medicine di oggi chiuse in una riga (canvas NO1). Pannello di una visita: data a foglio di calendario, percorso a vista in cima, parti piatte (canvas NE1) | leggibilità; meno testo, legami visibili | `Oggi.tsx`, `Evento.tsx` |
| 12/2026 | Conversione delle unità solo aritmetica, in lettura, con il valore originale sempre visibile | la misura stampata è la fonte | `packages/shared/src/unita.ts` |
| 12/2026 | Riconoscimento dei parametri deterministico (LOINC, nome, sinonimo, catalogo); con più candidati non si sceglie; fondere e separare li decide l'utente | nessun errore silenzioso sui valori | `risolvi.ts`, coda «Da sistemare» |
| 13/12/2026 | **Il referto è un documento**: da un esame non nasce mai una diagnosi; la diagnosi nasce da una visita se il medico la dice. Anche l'API lo rifiuta | evitare che l'app «diagnostichi» | doc 00 |
| 13/12/2026 | **Lettura dei referti solo nel telefono**: nessun fornitore di AI esterno, nemmeno europeo (sostituisce «AI solo per trascrivere con fornitore UE») | dati sanitari: non escono | doc 17 |
| 15/12/2026 | **Si riapre la lettura con AI** (sostituisce «solo nel telefono» del 13/12): trascrizione con Claude Haiku 4.5 su AWS Bedrock, profilo UE (6 Region UE), conservazione `none` in tutte, solo nei piani a pagamento; oggi in prova solo per il titolare in produzione, con consenso `ai_estrazione` della persona; ogni campo confermato dall'utente; ogni chiamata in `chiamate_ai` senza contenuto. Informativa `beta-2026-12b` e informativa della persona `assistito-beta-2026-12c` lo dichiarano prima dell'attivazione | la lettura nel telefono dava risultati inutilizzabili; sui documenti inventati Haiku 4.5 non lascia passare valori sbagliati senza segnalarli | solo telefono; fornitori senza Region UE; modelli 5.5 (non ancora concessi all'account) | doc 26, `privacy.html` |
| 12/2026 | Mai dati sanitari reali fuori da produzione; sviluppo con il profilo inventato | — | regola 1 |
| 15/12/2026 | **Valori in tre viste**: ultimo esame (accanto a quello di prima), tutti i valori per area con la loro linea, «da seguire». Il grafico di un valore ha il tempo in mesi fino a oggi, i numeri sui punti, la fascia «scritta sul referto» e sotto, sulla stessa scala, medicine e visite dello stesso periodo. Niente rosso/verde | si legge da sé senza giudicare (regola 5) | mockup Val0-Val5, `Valori.tsx` |
| 15/12/2026 | «Da seguire» lo sceglie la persona (stella sul valore), l'app non propone | proporre sarebbe già un giudizio clinico | 0040 |
| 15/12/2026 | **Versioni dei documenti**: la nuova prende il posto della vecchia (elenco, collegamento, avviso di scadenza); la vecchia resta dentro con il suo file e la sua «valida fino al». Togliendo la nuova torna in uso quella di prima. Niente si sovrascrive | rinnovi di esenzioni e piani terapeutici senza doppioni, senza perdere la storia | mockup Ver0-Ver4, 0041 |
| 15/12/2026 | Tema chiaro o scuro a scelta in «Il tuo account», predefinito chiaro, salvato sul dispositivo | il chiaro è più immediato per chi non è abituato; è una preferenza di vista, non un dato | `tema.ts` |
| 16/12/2026 | Una visita fatta si racconta un passo per volta e **si salva una volta sola**; un pezzo manca solo se chi scrive lo salta o dice «Basta così», e resta segnato finché non lo si scrive | nessuna informazione persa e nessuna visita a metà | moduli in fila dopo la visita (si interrompevano); dedurre da soli cosa manca | `PercorsoVisita.tsx`, `racconto.ts`, `visite.ts` |
| 16/12/2026 | Da una fermata della linea si aggiunge un passo dopo di lei; di ciò che veniva dopo **si chiede chi l'ha chiesto**, e senza risposta resta dov'è | l'app non può sapere da dove nasce una cosa | spostare da soli i passi successivi; una scelta dentro il fumetto | `Cammino.tsx`, `passiDopo`, `poi` in `NuovaVisita` |
| 16/12/2026 | Un sospetto o una diagnosi da escludere si leggono sempre così, anche nei fogli per il medico | scritti come diagnosi sarebbero falsi | — | `nomeDiagnosi` in `DaScrivere.tsx` |
| 16/12/2026 | **Ogni inserimento è un percorso guidato**, con la stessa forma; il ＋, le Linee e i bottoni «aggiungi» usano un elenco solo di voci | chi scrive impara una forma sola; niente voci diverse da schermo a schermo | moduli diversi per ogni cosa | `cose.ts`, `Aggiungi.tsx`, `Guidato.tsx` |
| 16/12/2026 | **Una forma sola per tutte le schede** (visita, esame, diagnosi, medicina, cosa da fare): dove sta, cosa manca, il contenuto a righe, due bottoni in fondo; «Da dove nasce» si sceglie toccando la linea | Francesco: più pulizia nella lettura e indizi visivi; la scheda della visita era l'unica rifatta | una scheda diversa per ogni tipo; parti vuote sempre visibili | `Scheda.tsx`, `Origini.tsx` |
| 16/12/2026 | I percorsi guidati e il ＋ nuovo valgono **in tutti gli ambienti**; i moduli e l'elenco di prima sono tolti | via di Francesco: «si porta tutto in produzione» | tenere due strade (una per dev, una per prod) | `Modulo.tsx`, `cose.ts` |
| 16/12/2026 | **Cosa portare si sceglie dall'archivio** (referti, esami, visite di altri medici, documenti, andamenti, elenco delle medicine), non si scrive; l'app propone e dice il perché, non sceglie. «Da sapere» con sei caselle diventa «Prepararsi», con le sole domande che servono a quel tipo di impegno | Francesco: «le cose da portare oltre ad una lista possono essere esami, risultati di altre visite, referti, documenti… mettendoci nei panni di chi utilizza lo strumento»; il giorno della visita tutto si apre dal telefono | tenere il testo libero; collegare da soli le righe scritte a mano (si propone «è questa?») | `0043_cartellina.sql`, `cartellina.ts`, `Prepararsi.tsx` |
| 16/12/2026 | **Un impegno si chiude da una domanda sola, «Com'è andata?»**: fatta (quel giorno o un altro), già scritta, rimandata, non si farà più; poi si racconta subito, precompilata, o si segna e basta | prima «fatto», «sposta la data» e «non si farà» erano in posti diversi, e dopo «fatto» si riscriveva tutto | fogli separati; «Segna fatto oggi» con un tocco (metteva il giorno sbagliato) | `Andata.tsx` |
| 16/12/2026 | «Apri e cambia» usa le stesse schermate dell'inserimento, già compilate; documento, valore, diagnosi, medico, apparecchio e profilo sono percorsi a una domanda per volta | chi inserisce e chi corregge fa lo stesso gesto: due interfacce per la stessa cosa confondono e si disallineano (scartato: tenere anche i moduli con tutti i campi) | `APassi.tsx`, `CambiaPassi.tsx` |
| 16/12/2026 | Cambiando una risposta si salva solo quella: il nome del medico com'è sul referto resta finché non si cambia il medico | una correzione dell'ora non deve riscrivere altro | `CambiaPassi.tsx` |
| 16/12/2026 | Il medico di base è un medico della rubrica segnato «di base», non un testo nel profilo; accanto, gli altri medici di riferimento | servivano orari, email e note, e due posti per la stessa persona si contraddicono; niente si perde: un numero diverso va nelle note | 0044, `medicobase.ts`, `ProfiloPassi.tsx` |
| 16/12/2026 | Chi chiamare in emergenza: più persone in ordine, con parentela scelta da un elenco e due numeri | chi legge il foglio deve sapere chi sta chiamando, e avere un'alternativa | 0044, `relazioni.ts` |
| 16/12/2026 | Se la rete cade durante un salvataggio l'app riprova da sola, e il server riconosce ciò che era già entrato | chi è in ospedale ha spesso poca linea: un doppione in un archivio clinico confonde, e controllare a mano non è compito suo (scartato: confrontare i contenuti, due misure uguali possono essere vere) | 0045, `invio.ts`, `invii.ts` |
| 17/12/2026 | **Il passato va al suo posto**: una cosa vecchia si attacca all'ultima visita che c'era già quel giorno (mai a un esame: vorrebbe dire «l'ha guardato»); se è venuta prima di tutte sta nel percorso senza cambiare chi lo apre. Un percorso chiuso riprende, e una diagnosi passata è «tornata», solo con una cosa venuta dopo | collegando dal Diario finiva tutto in fondo, e una visita di anni fa riapriva storie chiuse | chiedere ogni volta dove metterla (c'è già «Collega, sposta o stacca») | `passato.ts`, `FaParte.tsx` |
| 17/12/2026 | **Ciò che è finito allora è finito allora**: un percorso chiuso prende il giorno del suo ultimo passo, una diagnosi chiede quando è passata («non lo so» vale); il giorno si corregge, mai nel futuro né prima dell'inizio | prendevano la data del tocco: una storia del 2023 finiva in «Chiusi · 2026» | — | `percorsi.ts`, `schede.ts` |
| 17/12/2026 | Sul computer il foglio di un passo prende tutta la larghezza del pannello, su due colonne | era un riquadro di 420 px nell'angolo (nota di sviluppo) | — | `aggiunte.css`, `.bin-foglio` |

## Accesso e famiglie

| Data | Decisione | Perché | Scartato | Dove |
|---|---|---|---|---|
| 12/2026 | Niente password: codice di 6 cifre via email (10 minuti, una volta) o passkey (Face ID, impronta) | nessuna password da rubare o dimenticare | password; Cloudflare Access (piano di ottobre) | `accesso.ts`, `passkey.ts` |
| 12/2026 | Un solo cookie di sessione `__Host-quadro`; nel database solo l'impronta del token | segreti mai in chiaro (regola 7) | token nel browser | `accesso.ts` |
| 12/2026 | Famiglie (spazi) con ruoli per persona: responsabile, aiuta, guarda | chi assiste non è uno solo | condivisione di singole schede | `spazi.ts` |
| 12/2026 | Chi non è nella famiglia non sa che la scheda esiste; stesso codice fiscale altrove: avviso al responsabile dell'altra famiglia, risposta identica | niente scoperte involontarie | — | `spazi.ts` |
| 14/12/2026 | Solo su invito, poi **registrazione aperta** la sera stessa (sostituisce «solo su invito») | segnale per il go-to-market; il meccanismo resta pronto (`REGISTRAZIONE=invito`) | — | `ammessi.ts` |
| 14/12/2026 | **Maggiorenni** con una dichiarazione «Ho almeno 18 anni», senza documento, data di nascita o codice fiscale | i documenti di tutti sono più rischio che protezione e una foto non prova l'età; il controllo forte resta sul consenso della persona assistita | documento d'identità; codice fiscale (si può copiare, ed è un identificativo da custodire); data di nascita. Per il futuro: SPID o CIE | `accesso.ts` |
| 15/12/2026 | Invito, non obbligo, alla passkey per chi è responsabile | è il punto più debole della DPIA (email rubata) | passkey obbligatoria | `InvitoPasskey.tsx` |
| 17/12/2026 | **«Prova con una famiglia inventata»**, su richiesta e mai da sola: Ada (78) e Leo (6), con date vicine a oggi. È un gruppo segnato `spazi.prova`: niente inviti, file, importazioni, spostamenti, persone vere, né cambi di identità; nessun consenso registrato, perché non c'è nessuno a cui chiederlo; si toglie subito e tutta, o da sola dopo 14 giorni; una per utente | chi entra vuole vedere l'app piena prima di scriverci i suoi; i blocchi impediscono che diventi una famiglia vera senza il permesso della persona | un profilo già pronto per tutti (si confonde con i dati veri); una demo senza salvataggi (non si prova davvero) | 0047, `prova.ts`, `famiglia-inventata.ts` |

## Privacy

| Data | Decisione | Perché | Scartato | Dove |
|---|---|---|---|---|
| 14/12/2026 | **Privacy prima di tutto**: le funzioni nuove si fermano finché quello che promettono i testi non è vero e provato | si apre con dati reali prima del legale | — | doc 19, `PROMESSE.md` |
| 14/12/2026 | Il consenso sui dati sanitari lo dà la **persona assistita** o il suo rappresentante, con una prova (codice alla sua email, firma col dito e documento, modulo); senza, la scheda resta in bozza | art. 9 GDPR: i dati sono suoi, non del familiare | consenso dato dal familiare | `consenso.ts` |
| 14/12/2026 | Mai il nome della persona assistita né dati sanitari nelle email | Resend conserva le email negli USA | — | `email.ts` |
| 14/12/2026 | **Una sola strada per cancellare** (`eliminaPersona`, `eseguiCancellaAccount`) e prove che non resti niente | la cancellazione deve essere vera | cancellazioni sparse | `cancellazioni.ts` |
| 14/12/2026 | **Decisioni condivise**: le azioni gravi richiedono chi sei, un secondo responsabile (mai chi chiede, mai uno arrivato da meno di 7 giorni) e 7 giorni per fermarle; con una richiesta aperta i ruoli non si toccano | attriti familiari e colpi di mano | conferma del solo richiedente | `decisioni.ts` |
| 14/12/2026 | **Cestino** di 30 giorni per ogni cosa tolta; avviso oltre 10 in un giorno | errori e sabotaggi si rimediano | cancellazione immediata | `cestino.ts` |
| 14/12/2026 | La persona assistita cancella da sola, subito, da una pagina pubblica con il codice alla sua email | deve poterlo fare senza il familiare | passare dal responsabile | `decisioni.ts` |
| 14/12/2026 | Scaricare i dati: JSON dall'API, ZIP costruito nel browser | il Worker non deve impacchettare file | ZIP lato server | `esporta.ts`, `Scarica.tsx` |
| 14/12/2026 | «Chi ha visto cosa» per ogni persona, visibile ai responsabili e incluso nello scarico | promesso nelle informative; regola 8 | — | `chivisto.ts` |
| 14/12/2026 | **Copie di sicurezza tutte su Cloudflare UE** (opzione B): file al caricamento e database ogni giorno, cifrati QCB1 (AES-GCM + RSA-OAEP), 30 giorni | i dati non escono dall'UE e dal fornitore che li ha già | copia da GitHub Actions (dati in chiaro fuori dall'UE); nessuna copia | `copie.ts`, `RIPRISTINO.md` |
| 14/12/2026 | La chiave privata delle copie la tiene solo Francesco (due copie, una offline); il Worker ha solo la pubblica | chi entra nel Worker non legge le copie | chiave nei secret | `infra/README.md` |
| 14/12/2026 | Conservazione: codici 30 giorni, sessioni 30 giorni dopo la scadenza, inviti 90 giorni, registro 24 mesi, consensi revocati 10 anni, account fermi avviso a 24 mesi e cancellazione 60 giorni dopo | minimizzazione; i consensi servono come prova | — (non esiste un obbligo di 90 giorni) | `conservazione.ts` |
| 14/12/2026 | **Registro sigillato** un giorno alla volta (SHA-256 a catena) e verificato ogni settimana | un'alterazione si vede con il giorno preciso | catena riga per riga (scritture più lente e contese) | `conservazione.ts` |
| 14/12/2026 | **Nessun agente legge righe di prod**; gli accessi del titolare solo per problemi segnalati, ripristini e violazioni, annotati | regola 9 | — | `ACCESSI-AMMINISTRATIVI.md` |
| 14/12/2026 | Procedura scritta per le violazioni entro 72 ore; DPIA semplice; RPO e RTO dichiarati | GDPR artt. 33-35 | — | `DPIA.md`, `RIPRISTINO.md` |
| 14/12/2026 | **Schede sospese**: l'amministratore le cerca dal codice fiscale senza vederne i dati; la famiglia non apre, non scrive, non scarica; nulla si cancella; si chiude riattivando o cancellando con il riferimento di una richiesta | promesso nei termini; serve nei conflitti | sospendere cancellando, o senza scadenza visibile | `sospensioni.ts` |
| 14/12/2026 | Nessuna scadenza automatica per una sospensione, ma un elenco con da quanti giorni | una decisione così la prende una persona | scadenza automatica | `sospensioni.ts` |

## Testi legali

| Data | Decisione | Perché | Scartato | Dove |
|---|---|---|---|---|
| 15/12/2026 | L'app fa accettare i testi pubblicati sul sito, con la stessa versione (`beta-2026-12`); nell'app solo una sintesi e il link al testo completo | un testo solo, verificabile; chi accetta sa cosa accetta | copiare i testi interi nell'app (due versioni da tenere uguali) | `documenti.ts`, `VERSIONI_DOCUMENTI` |
| 15/12/2026 | Un testo legale cambia in tre posti insieme: documento pubblicabile, sito, versione nell'app | evitare che l'app faccia accettare testi che non esistono | — | doc 25 |
| 15/12/2026 | Modifiche annunciate con `PROSSIME_VERSIONI` (annuncio, entrata in vigore, cosa cambia): avviso nell'app fino a quel giorno, poi la versione passa in vigore da sola e va riaccettata; una prova esige almeno 15 giorni | Termini §8 | togliere la promessa dai termini | `index.ts` (shared), `AvvisoTesti.tsx` |
| 15/12/2026 | Le dichiarazioni di chi aggiunge una persona dicono che la scheda resta in bozza finché arriva il permesso con una prova | prima sembravano sostituire il consenso della persona | — | `documenti.ts` |

## Decisioni aperte

| Tema | Stato |
|---|---|
| Email: passare da Resend a Cloudflare Email Sending | 15/12: **per ora si resta su Resend** (Francesco: non è urgente). Si riprende prima di aprire a molti utenti; nelle email restano solo codici e avvisi senza nomi |
| Decesso della persona assistita (12 mesi ai familiari) | al legale; non implementato |
| Testi legali | pubblicati il 15/12 (`beta-2026-12`), app allineata il 15/12 (doc 25) |
| Revisione legale, DPO | ultima cosa, prima di aprire a molti |
| Verifica dell'età più forte (SPID o CIE) | solo se servirà (pagamenti, richiesta del legale) |
| Cruscotto operativo con metriche e KPI | rimandato da Francesco |
