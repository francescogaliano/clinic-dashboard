---
title: "Valutazione d'impatto sulla protezione dei dati (DPIA)"
subtitle: "Quadro Clinico · QD-R01 · versione 1.0"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-R01 | 1.0 | 2026-12-19 | Bozza da rivedere con un legale |

<!-- copia: tutto quello che segue si rigenera da `docs/DPIA.md` -->

Bozza del 14/12/2026, da rivedere con un legale prima dell'uscita dalla prova. Segue l'art. 35 GDPR: descrizione,
necessità e proporzionalità, rischi per le persone, misure. Ogni misura rimanda a dove è implementata e provata.

## 1. Perché serve

Quadro tratta **dati sanitari** (art. 9) di persone che spesso non usano l'app di persona (anziani, persone fragili),
inseriti da familiari. Dati particolari + interessati vulnerabili + trattamento sistematico: la DPIA è dovuta.

## 2. Descrizione del trattamento

| Voce | Contenuto |
|---|---|
| Titolare | Francesco Galiano (finché non c'è una società) |
| Interessati | persona assistita; familiari e collaboratori che la seguono (utenti) |
| Dati della persona assistita | anagrafica essenziale, referti e allegati, esami e misure, medicine e dosi, appuntamenti, problemi, medici, contatti d'emergenza; la sua email, solo se vuole essere avvisata quando entra qualcuno |
| Dati degli utenti | email, nome, passkey (chiave pubblica), sessioni, accessi alle schede, registro delle azioni |
| Finalità | archiviare e organizzare la storia clinica per chi assiste; nessuna interpretazione clinica (regola 5) |
| Base giuridica | consenso esplicito della persona assistita o di chi la rappresenta (art. 9.2.a), raccolto con le prove del blocco 1; legittimo interesse per la sola anagrafica in attesa del permesso, per i dati di medici e contatti e per i conteggi d'uso (informativa, «Perché trattiamo i dati») |
| Destinatari | solo le persone nella lista di quella scheda, con l'accesso scelto da un delegato o dalla persona; essere in famiglia non basta (0049) |
| Fornitori | Cloudflare (Worker, D1, R2 in giurisdizione UE); Resend (email di servizio, senza dati sanitari né nomi di persone assistite) |
| AI | trascrizione dei documenti con Claude Haiku 4.5 su AWS Bedrock, solo in 6 Region UE, conservazione `none`; solo con il consenso `ai_estrazione` della persona e conferma di ogni campo; oggi in prova solo per il titolare, poi nei piani a pagamento (regola 6) |
| Conservazione | finché la scheda esiste; cestino 30 giorni; copie di sicurezza 30 giorni; registro 24 mesi; consensi 10 anni dopo la revoca (solo prova); account fermi: avviso a 24 mesi, cancellazione 60 giorni dopo |

## 3. Necessità e proporzionalità

- Si raccoglie solo ciò che l'utente inserisce per organizzare la cura; nessun dato raccolto in automatico da altre fonti.
- Niente profilazione, pubblicità, cessione o addestramento di modelli.
- Diritti esercitabili dall'app: accesso e portabilità (scarica i dati), rettifica, cancellazione (della scheda,
  dell'account, o dalla persona assistita con la pagina pubblica), revoca del consenso, «chi ha visto cosa».

## 4. Rischi e misure

Probabilità e gravità: B = bassa, M = media, A = alta. «Residuo» è il rischio dopo le misure.

| # | Rischio per le persone | Prima | Misure | Dove / prova | Residuo |
|---|---|---|---|---|---|
| R1 | Un estraneo entra in un account (furto di email o sessione) | M/A | passkey (una aggiunta dopo vale per le azioni gravi solo dopo 7 giorni); codici email a scadenza breve, 5 tentativi contati prima del confronto; con una passkey il solo codice non basta, serve una conferma, il codice di riserva (0063: solo l'impronta, 5 tentativi, una volta sola) o 3 giorni di avvisi (0062); sessioni con impronta del token, mai il token; conferma «chi sei» per le azioni gravi | `accesso.ts`, `ingressi.ts`, `decisioni.ts` · `accesso.test.ts`, `ingressi.test.ts`, `decisioni.test.ts` | B/A |
| R2 | Un familiare vede più di quanto deve, o tiene l'accesso dopo una lite | M/M | accessi scheda per scheda, con «solo le emergenze»; la persona con un account toglie chiunque; avviso quando entra qualcuno; registro «chi ha visto cosa» visibile ai delegati | `accessi.ts`, `chivisto.ts` · `accessi.test.ts`, `rotte.test.ts`, `chivisto.test.ts` | B/M |
| R3 | Un delegato elimina una scheda o toglie un altro delegato contro la sua volontà | M/A | decisioni condivise con conferma degli altri delegati, attese, cestino di 30 giorni, avvisi | `decisioni.ts`, `cestino.ts` · `decisioni.test.ts`, `cestino.test.ts` | B/M |
| R13 | Qualcuno si fa passare per la persona della scheda | B/A | il codice fiscale non basta e la risposta è sempre uguale; codice all'email del permesso, conferma di un delegato o documento; 5 tentativi l'ora; vale solo la prima email verificata; se conferma un delegato, 7 giorni di conferme verso gli altri delegati | `accessi.ts`, `decideLei` · `accessi.test.ts` | B/M |
| R4 | La persona assistita non sa di essere in Quadro o non è d'accordo | M/A | consenso con prova; pagina pubblica per chiedere la cancellazione; mai il suo nome nelle email | blocco 1, `/cancella-i-miei-dati` · `consenso*.test.ts` | B/M |
| R5 | Fuga di dati dal fornitore o da un bucket | B/A | dati in UE; allegati e copie in bucket privati; copie cifrate con chiave pubblica, privata solo offline | `copie.ts`, `infra/README.md` · `copie.test.ts` | B/A |
| R6 | Perdita dei dati (errore, cancellazione, guasto) | M/A | cestino 30 giorni; copie cifrate giornaliere del database e di ogni allegato; prova di ripristino documentata | `docs/RIPRISTINO.md` · `copie.test.ts` e prova reale su dev | B/M |
| R7 | Accesso abusivo da chi gestisce il servizio, o da un agente | B/A | regola 2 e 9 (nessuna lettura di righe di prod da agenti); accessi annotati; registro sigillato a catena | `docs/ACCESSI-AMMINISTRATIVI.md`, `conservazione.ts` · `conservazione.test.ts` | B/M |
| R8 | Registro manomesso per nascondere un accesso | B/M | sigillo giornaliero SHA-256 a catena; verifica che indica il giorno alterato | `conservazione.ts` · `conservazione.test.ts` | B/B |
| R9 | Dati tenuti più del necessario | M/M | conservazione automatica (sezione 2), a lotti, con riepilogo a soli conteggi | `conservazione.ts` · `conservazione.test.ts` | B/B |
| R10 | Un valore o un'indicazione letti come consiglio medico | M/A | nessuna soglia né giudizio (regola 5); conversioni di unità solo aritmetiche, con il valore originale sempre visibile | `packages/shared/src/unita.ts` | B/M |
| R11 | Dati reali in sviluppo o nei test | B/A | regola 1: solo il profilo inventato fuori da prod | `scripts/fixture-dimostrativa*.json` | B/B |
| R15 | Chi guarda la demo senza account ci scrive dati veri, o la usa per arrivare a schede vere | B/M | avviso fisso sullo schermo; copia separata per ognuno; cancellazione dopo 24 ore; elenco chiuso di ciò che un ospite può fare; vincoli nel database | `demo.ts`, 0064 · `demo.test.ts` | B/B |
| R12 | Violazione scoperta tardi o gestita male | B/A | procedura entro 72 ore con ruoli e passi | `docs/ACCESSI-AMMINISTRATIVI.md` | B/M |
| R14 | Un documento mandato all'AI resta al fornitore, viene usato per addestrare o letto da terzi; una trascrizione sbagliata viene salvata | M/A | profilo UE, conservazione `none` verificata in tutte le Region; nome e codice fiscale tolti dal testo; consenso separato; ogni campo confermato; `chiamate_ai` senza contenuto; attiva solo per il titolare finché non ci sono i piani | `bedrock.ts`, doc 26 · `sospensioni.test.ts` | B/M |

## 5. Rischi che restano aperti

- Testi pubblicati il 15/12/2026, ultime versioni: termini `beta-2027-01c`, informativa `beta-2027-01d` (23/12/2026): riletti con Claude, che non è un avvocato; non ancora rivisti da un legale.
- **La registrazione è aperta a tutti.** La valutazione della sezione 6 vale per numeri piccoli: si rifà a 100 schede vere, e comunque prima di promuovere il servizio o di farlo pagare. Alla stessa soglia si decide sul DPO.
- Le schede in attesa del permesso (solo anagrafica) oggi restano finché chi le ha create non le toglie: fissare una durata.
- Nessuna revisione legale finora; nessun DPO nominato (verificare se serve quando il servizio cresce).
- Un delegato con l'email compromessa e **senza** passkey resta il punto più debole: l'app la propone all'ingresso e nel quadro. Con una passkey il solo codice via email non fa più entrare (0062).
- Resend conserva gli indirizzi email negli Stati Uniti, con clausole contrattuali tipo e Data Privacy Framework: valutare un fornitore UE. Il Framework è in vigore ma c'è un ricorso alla Corte di giustizia (C-703/25 P): le clausole restano la base che regge da sola.
- AI: le foto e le scansioni partono con nome e codice fiscale leggibili; valutare di coprirli nel telefono prima dell'invio. AWS è una società statunitense anche se elabora in UE.

## 6. Esito

Con le misure della sezione 4 il rischio residuo è accettabile finché il servizio è in prova e gli utenti sono pochi. Dal 14/12/2026
chiunque può registrarsi: è una scelta del titolare, confermata il 22/12/2026, sotto la soglia di 100 schede della sezione 5. I punti
della sezione 5 vanno chiusi prima di promuoverlo o farlo pagare. Da rivedere a ogni cambiamento importante (AI, nuovi
fornitori, app per altri paesi) e comunque una volta l'anno.
