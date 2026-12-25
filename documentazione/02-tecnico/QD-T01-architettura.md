---
title: "Architettura del sistema"
subtitle: "Quadro Clinico · QD-T01 · versione 1.0"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-T01 | 1.0 | 2026-12-19 | In vigore |

<!-- copia: tutto quello che segue si rigenera da `docs/ARCHITETTURA.md` -->

Fotografia del 15/12/2026 (produzione `c2ebdd2`, 39 migrazioni). Descrive il **prodotto**. La vecchia app
(HTML + Apps Script) è descritta in `02-MANUALE-TECNICO.md` e `03-DECISIONI-E-PERCHE.md` e resta solo come specifica.
Le scelte, con il perché e la data, sono in `DECISIONI.md`. Le regole di lavoro sono in `CLAUDE.md`.
Questo documento si aggiorna quando cambia un pezzo della struttura, non a ogni funzione nuova.

## 1. In una figura

```
 browser (telefono o computer)
   │  https://app.quadroclinico.it          https://www.quadroclinico.it
   ▼                                          ▼
 Pages «quadro-ponte-prod» (apps/ponte)      Pages «quadro-sito» (sito/, pagine statiche)
   │  passa la richiesta identica, nessuna logica
   ▼
 Worker «quadro-prod» (apps/api, Hono) ── serve l'app React (apps/web) e /api sulla stessa origine
   ├── D1  quadro-db-prod        (database, UE)
   ├── R2  quadro-files-prod     (documenti, UE)
   ├── R2  quadro-backup-prod    (copie cifrate, UE, si cancellano dopo 30 giorni)
   ├── Cron «11 * * * *»         (lavoro programmato ogni ora)
   ├── Resend                    (email: codici, inviti, avvisi; mai dati sanitari né nomi di assistiti)
   └── AWS Bedrock (AWS EMEA)    (trascrizione con Claude Haiku 4.5, profilo UE, conservazione none; oggi solo prova del titolare, con consenso ai_estrazione; privacy beta-2026-12b)
```

Tre ambienti uguali, con risorse separate: `dev` e `staging` (solo dati inventati) e `prod`. Gli identificativi sono
in `infra/README.md`. Tutto vive su un account Cloudflare dedicato, con il piano Workers Paid (5 $/mese) dal 14/12/2026.

## 2. Il codice

| Cartella | Cosa | Note |
|---|---|---|
| `apps/api` | API Hono su Workers | `src/index.ts` monta i moduli; `wrangler.jsonc` per gli ambienti |
| `apps/web` | app React + Vite | `App.tsx` (ingresso e accesso), `accesso/` (codice, passkey), `clinica/` (tutte le schermate) |
| `packages/shared` | contratti Zod comuni ad API e app | `index.ts` (tipi), `catalogo.ts`, `unita.ts`, `informativa.ts` (testi e versioni dei consensi), `codiceFiscale.ts` |
| `packages/shared/src/lettura`, `normalizzazione` | lettura dei referti nel telefono e riconoscimento dei parametri | dietro feature flag; doc 17 |
| `apps/web/src/lettura/ConfrontoNomi.tsx`, `modelli.ts` | confronto regole / modelli di embedding nella Prova lettura, solo amministratore (`GET /api/ammessi/io`); pesi da Hugging Face nella cache del browser | doc 33 |
| `packages/import-legacy` | ponte dal JSON della vecchia app | usato una volta per i dati del padre |
| `apps/ponte` | progetto Pages che inoltra al Worker | nessuna logica, risponde solo su `HOST_PUBBLICO` |
| `sito/` | sito di presentazione | nasce dai mockup con `scripts/sito-da-mockup.py`; `noindex` finché mancano i testi legali |
| `db/migrations` | schema SQL, 0001-0039 | applicate dalla pipeline; mai modificate dopo l'applicazione |
| `scripts/` | prove e strumenti | `prova-vincoli.mjs`, `leggi-copia.mjs`, fixture dimostrative |
| `infra/` | creazione delle risorse e note | `crea-risorse.sh`, `README.md` |
| `legacy/` | la vecchia app | specifica funzionale, non si estende |

### Moduli dell'API (`apps/api/src`)

| Area | Moduli |
|---|---|
| Ingresso e identità | `accesso.ts` (codice email, sessioni, cookie `__Host-quadro`, maggiorenni), `passkey.ts`, `ingressi.ts` (dispositivo nuovo: conferma, blocco, attesa di 3 giorni, codice di riserva), `ammessi.ts` (solo su invito e amministratori), `sicurezza.ts` (intestazioni, anti-CSRF), `cripto.ts` |
| Famiglie e permessi | `accessi.ts` (famiglie, accessi a una scheda, inviti, richieste di entrare, «Questa scheda è tua?», foglio d'emergenza), `spazi.ts` (consensi dell'account, persone, parentele), `permessi.ts` (`ruoloSullaPersona`, `farEntrare`, `decideLei`, `puo`), `comuni.ts` (`accessoPersona`: ruolo, bozza, sospensione) |
| Dati clinici | `eventi.ts` (visite, esami, referti, allegati), `misure.ts` (valori), `farmaci.ts`, `agenda.ts` (impegni e scadenze), `passaggi.ts`, `percorsi.ts`, `legami.ts`, `schede.ts`, `pannelli.ts`, `profilo.ts`, `documenti.ts`, `provenienze.ts`, `cronologia.ts`, `importa.ts` |
| Privacy | `consenso.ts` (permesso della persona assistita), `decisioni.ts` (decisioni condivise, lavoro programmato), `cestino.ts`, `cancellazioni.ts` (unica strada per togliere una persona o un account), `esporta.ts`, `chivisto.ts`, `conservazione.ts` (pulizia, inattivi, sigilli, controlli periodici), `copie.ts` (copie cifrate), `sospensioni.ts`, `registro.ts` |
| Servizio | `email.ts` (Resend), `ambiente.ts`, `env.ts`, `sviluppo.ts` (note di sviluppo, solo fuori da prod), `prova.ts` e `famiglia-inventata.ts` (la famiglia per provare), `demo-locale.ts` (la demo senza account: non gira sul server, vedi §4.11) |

## 3. I dati

Il database è SQLite (D1), scritto in SQL compatibile anche con Postgres (regola 3). Le regole sui dati stanno nel
database come vincoli (regola 4). `scripts/prova-vincoli.mjs` verifica che ogni errore noto sia rifiutato con un
errore di vincolo.

| Gruppo | Tabelle principali | Migrazioni |
|---|---|---|
| Identità e accesso | `utenti`, `sessioni`, `codici_accesso`, `passkey`, `sfide_passkey`, `ingressi`, `codici_riserva`, `ammessi` | 0001, 0003, 0015, 0037, 0039, 0062, 0063 |
| Famiglie | `spazi`, `membri` (ruoli `titolare`/`editore`/`lettore`, `titolare_dal`), `inviti`, `parentele`, `richieste_accesso` | 0001, 0013, 0014, 0036 |
| Persona assistita | `persone` (anagrafica, `stato` bozza/attiva), `consensi` (con `prova`: codice, firma, modulo, o `account` per la propria scheda), `consenso_codici` | 0001, 0008, 0035, 0067 |
| Clinica | `eventi` (visite, esami, referti), `allegati`, `misure`, `analiti` (parametri) con `alias_analiti`, `aree`, `pannelli`, `farmaci`, `farmaci_fasi`, `dosi_prese`, `scadenze` (impegni) con `passaggi`, `problemi` (diagnosi e condizioni) con `problemi_volte`, `presidi`, `medici`, `monitoraggi`, `collegamenti`, `percorsi_*`, `esiti_evento` | 0002-0034 |
| Versioni dei documenti | `allegati.sostituito_da` (la versione che ne ha preso il posto, `ON DELETE SET NULL`, indice unico: una fila) e `allegati.versione`; negli elenchi solo quelle in uso; `POST /allegati/:id/versione`, `GET /allegati/:id/versioni` | 0041 |
| Il racconto di una visita | `POST /persone/:id/visite` (`visite.ts`, contratto `NuovaVisita`): la visita, i medici nuovi, gli impegni che chiude, diagnosi, medicine (nuove, cambi, smesse), cose da fare, domande e ciò che il medico ha guardato, in **una transazione sola**. Le cose nuove si richiamano con «n:<k>». `salvataggi` (chiave del telefono e impronta, 30 giorni) rende ripetibile il Salva. Le INSERT sono le stesse delle rotte semplici (`inserisciEvento`, `inserisciImpegno`, `inserisciFarmaco`…). I file si caricano dopo | 0042 |
| Cosa in più si sa di un passo | `eventi`: `data_precisa` («mese» = il giorno non si ricorda, `data` è il primo del mese), `data_fine`, `momento`, `genere`, `accompagna`, `canale`, `indirizzo`, `telefono`, `codice`; `eventi_medici` (gli altri medici presenti); `da_completare` su eventi, impegni e medicine; `deciso_da` (con più medici, chi l'ha deciso) | 0042 |
| Percorsi oltre «nasce da» | `percorso_suo` = nasce da un passo ma apre un percorso suo; `percorso_id` = nasce altrove ma sta in quel percorso; `scadenze.percorso_nome` = il percorso che aprirà quando sarà fatto. Li legge `staSotto` (`racconto.ts`), usata da `albero` e `percorsi` | 0042 |
| Cosa prepara cosa | `scadenze.per_id` (la prima) e `preparativi` (le altre): un esame da fare può servire a più visite. Niente giri: lo controlla l'API (`creaCiclo`) | 0046 |
| Domande per il medico | `domande`: aperta, risposta (con la visita in cui è arrivata) o chiusa. Prima della visita restano in `scadenze.domande` | 0042 |
| Terapie a cicli | `terapie` (lo schema), `terapia_sedute` (previsione; poi `scadenza_id` quando è in agenda, `evento_id` per le sedute già fatte all'inserimento), `terapia_prima`, `terapia_medicine` (quando si prende una medicina di casa), `terapia_scelte` (cosa si fa di ogni cosa legata dopo un rinvio). Il giorno vero viene dall'evento, poi dall'agenda, poi dalla previsione. Conti sul calendario in `packages/shared/src/terapie.ts`, rotte in `apps/api/src/terapie.ts`; web: `Terapia.tsx`, `TerapiaPassi.tsx`, `Rinvio.tsx` |
| Chi vede una scheda | Uno **spazio è la lista di accessi di UNA scheda** (`membri`: `titolare` = delegato, `caregiver` = aiuta, `lettore` = guarda, `solo_emergenze` = solo il foglio d'emergenza). `persone.di_utente` = di chi è la scheda, se ha un account; `delega_libera` = i delegati fanno entrare altri da soli; `email_avvisi` = l'email lasciata per gli avvisi. `famiglie`, `famiglie_membri` e `spazi_famiglie` sono un'etichetta: non danno poteri e non aprono niente; una scheda può stare in nessuna, una o più famiglie, e ognuno vede solo i nomi delle sue. `inviti_schede` = cosa apre un invito; `inviti.famiglia_id` vuoto = l'invitato non entra in famiglia. Le email di chi segue una scheda le vedono i delegati e chi è in una famiglia con loro (`emailNote`); gli altri solo i nomi. Solo la famiglia inventata ha più persone in uno spazio | 0049, 0050 «Chi vede» apre con una frase su di chi sono i dati e chi decide, calcolata da `mia`, `di_utente`, `delega_libera`, `rappresentata`, `far_entrare` e `permesso_dal` (giorno dell'ultimo permesso con una prova non revocato; null per chi vede solo le emergenze). Chi rappresenta per legge sta in `rappresentanti` (0058: account o nome ed email, tipo, estremi, `tolto`); `farEntrare` su una scheda rappresentata dice «si» solo a un rappresentante in carica. Chi non è rappresentante propone: i rappresentanti decidono in «Richieste» o dal link pubblico `/decidi#token` (`decisioni_rappresentante`, 0059). |
| La famiglia inventata | `spazi.prova` (0/1, una per utente): `inProva()` in `prova.ts` la riconosce. **Una rotta nuova che fa entrare file, persone o identità vere deve controllarla** e rispondere 409 | 0047 |
| Ripristino di una scheda | `ripristini` (richiesta, foto in R2 finché aperta, solo conteggi per chi amministra) | 0057 |
| Sintomo nel tempo | `eventi.durata/rimedio/link_immagini`, `sintomo_medicine` (dose e periodo propri, collegata alla cura), `decorso`, `decorso_prese` | 0056 |
| Assistenza su richiesta | `assistenze`, `assistenza_modifiche` (ambito, scadenza, correzioni con prima/dopo, annullabili) | 0055 |
| Service desk | `segnalazioni` (dall’app o email annotate; diritti con scadenza; 24 mesi dalla chiusura) | 0054 |
| Pannello | `pannello_aperture` (sessione, modo passkey/recupero/emergenza, ultimo uso: 30 minuti), `codici_recupero` (impronte, monouso) | 0053 |
| Errori tecnici | `errori` (giorno, origine app/server, tipo, messaggio ripulito, percorso senza id, volte): nessun utente né dato; 30 giorni; riepilogo quotidiano agli amministratori | 0052 |
| Chi segue la scheda | `segue` (voci scelte in «Chi segui?» o accettate da una proposta), `segue_proposte` (sì, non ora con il ciclo, mai), `persone.segue_chiesto`, `persone.segue_proposte`. Cambiano solo l'ordine nel ＋ e la riga del ciclo in Oggi; la deduzione guarda solo il tipo di cose inserite (`clinica/fenotipi.ts`) | 0051 |
| Valori «da seguire» | `analiti.seguito` (0/1): lo sceglie chi segue la persona, mai l'app | 0040 |
| Catalogo e parametri | il catalogo di riferimento è codice (`packages/shared/src/catalogo.ts`: nomi, LOINC, grandezza, unità; mai intervalli né giudizi); nel database le unioni annullabili (`fusioni`) e le `provenienze` | 0010-0012 |
| Privacy | `registro_accessi`, `registro_sigilli`, `richieste_gestione`, `cestino`, `avvisi_cestino`, `sospensioni`, `chiamate_ai` (vuota: regola 6) | 0001, 0036, 0038, 0039 |

- **File**: in R2 con chiave logica `persone/<id>/allegati/<id>.<ext>` e impronta SHA-256, mai con URL del fornitore.
  Le copie cifrate stanno in `quadro-backup-*` (`file/…` e `db/<giorno>.qcb`).
- **Date**: i timestamp li scrive l'API in ISO UTC; l'app li mostra con `giornoDi()` nel fuso del telefono.
- **Tema chiaro o scuro**: preferenza di vista salvata sul dispositivo (`apps/web/src/tema.ts`, `localStorage`), predefinito chiaro; non va al server.
- **Unità**: la misura resta come stampata; le conversioni sono solo aritmetiche, in lettura (`unita.ts`).

## 4. Chi può fare cosa

1. **Sessione**: dopo il codice email o la passkey, cookie `__Host-quadro` (HttpOnly, Secure, SameSite=Strict). Nel
   database c'è solo l'impronta del token. La sessione scade dopo 7 giorni senza uso e comunque dopo 30.
2. **Account valido**: termini e privacy della versione corrente, più la dichiarazione dei 18 anni
   (`consensiAccountValidi`). Senza, si legge ma non si creano famiglie, persone né inviti.
3. **Accesso alla scheda**: `ruoloSullaPersona` dalla lista di quella scheda; chi non c'è, anche se è in famiglia, riceve 404
   e non sa che la scheda esiste. Chi ha «solo le emergenze» riceve 404 ovunque, tranne `GET /persone/:id/emergenza`.
   Chi fa entrare: `farEntrare` (la persona sempre; un delegato se lei lo lascia libero e il permesso dato ha il testo con la
   delega, `VERSIONI_CON_DELEGA`). Un invito si ricontrolla quando si accetta. La persona decide su tutti (`decideLei`); se l'ha
   riconosciuta un delegato, per 7 giorni verso gli altri delegati valgono ancora le conferme.
4. **Stato della persona**: in `bozza` (manca il consenso con prova) si scrive solo l'anagrafica; se è `sospesa`
   ogni rotta risponde 423.
5. **Azioni gravi** (eliminare una scheda, togliere un altro delegato, cancellare l'account) passano da
   `richieste_gestione`: conferma di chi sei, conferma di un secondo delegato (della persona, se ha un account), 7 giorni per fermarle.
6. **Amministratore**: le email nel secret `AMMINISTRATORI`. Vede solo `/api/pannello/*`, `/api/amministrazione/*` e
   `/api/ammessi`, tutte dietro la stessa porta (`porta.ts`): il pannello aperto su quella sessione negli ultimi 30 minuti.
   Mai i dati delle persone (regola 9).
7. **Codici di 6 cifre**: tutti passano da `tentativi.ts`. Il tentativo si prende prima di confrontare, con una sola istruzione;
   cinque per codice, e nel database un codice usato non torna nuovo (0061). I limiti sulle richieste (`creaCodice`) contano e
   inseriscono nella stessa istruzione.
8. **Passkey** (0061, `conferma_dal`): per entrare valgono subito; per confermare le azioni importanti la prima vale subito,
   una in più dopo 7 giorni; quella di chi amministra solo se aggiunta a pannello aperto. Una di più di 7 giorni si toglie
   confermando con una passkey.
9. **L'email della persona** (`consensi.identita`): vale come identità (cancellare i propri dati, «questa scheda è la mia») solo
   quella verificata per prima, o la stessa; un consenso raccolto dopo con un'altra email vale come consenso, non come identità.
10. **Dispositivo nuovo** (0062, `ingressi.ts`): se l'account ha una passkey valida, il codice giusto non apre una sessione ma un
   ingresso in attesa (15 minuti). Il browser tiene un gettone di 32 byte e chiede ogni 3 secondi com'è andata; la sessione nasce lì,
   una volta sola, dopo «Sì, sono io» confermato con la passkey da un altro dispositivo. «No» non chiede la passkey. Chi non ha più
   nessun dispositivo chiede l'attesa: 3 giorni con avvisi, poi un codice nuovo basta (entro 7 giorni). Il database impedisce di
   accorciare l'attesa, di averne due e di riaprire un ingresso bloccato. **Codice di riserva** (0063): 16 caratteri creati quando si
   attiva la passkey e mostrati una volta sola; con il codice via email fa entrare subito. Si conserva solo l'impronta (HMAC), si
   sbaglia al massimo 5 volte per ingresso, vale una volta e ne nasce uno nuovo. Rifarlo chiede la passkey.
11. **La demo senza account** sta tutta nel browser. `apps/web/src/demo/` scarica SQLite in WebAssembly e un database vuoto fatto dalle
   migrazioni (`base-demo.mjs`, a ogni build), poi risponde lui a ogni `fetch` verso `/api` con le rotte di `demo-locale.ts`. Al server non arriva
   niente di ciò che si legge o si scrive: solo un +1 anonimo sui totali del giorno (`POST /api/conta-demo`, tabella `demo_conteggi`, 0066). Una copia sta in IndexedDB (`quadro-demo`) per 24 ore. Si può solo ciò che è in `ospitePuo()`: inviti, email, file e AI chiedono un account.
   `/demo` è l'indirizzo da condividere: la apre senza passaggi. Una rotta nuova della scheda, per funzionare nella demo, va aggiunta lì.

Ogni rotta sotto `/api` è protetta per definizione: `test/rotte.test.ts` lo verifica, tranne le rotte pubbliche
dichiarate (accesso, conteggio delle demo, salute, cancellazione da parte della persona assistita).

## 5. Il lavoro programmato (ogni ora, `lavoriProgrammati()`)

In ordine, a lotti, ripreso al giro dopo se non finisce:

1. richieste di gestione scadute o pronte (saltate se la persona è sospesa);
2. svuotamento del cestino dopo 30 giorni (saltato se la persona è sospesa);
3. i file di persone eliminate che il magazzino non aveva tolto (`file_da_togliere`): si riprova;
4. sigillo dei giorni finiti del registro;
5. pulizia: codici, sfide, sessioni, inviti, registro oltre 24 mesi, consensi revocati da 10 anni;
6. account fermi: avviso a 24 mesi, cancellazione 60 giorni dopo;
7. ogni settimana la verifica dei sigilli, ogni mese il promemoria del supporto (email agli amministratori);
8. copia cifrata del database del giorno e recupero delle copie di file mancanti: per ultima, perché è il lavoro più pesante.
   Se da due giorni non c'è una copia nuova, email agli amministratori;
9. una riga di riepilogo nel registro, solo con i conteggi.

## 6. Copie e ripristino

Ogni file caricato e ogni giorno il database (compresso con gzip) vengono copiati in formato QCB1:
- i dati sono cifrati con AES-256-GCM;
- la chiave AES è a sua volta cifrata con RSA-OAEP-4096 e la chiave pubblica nel secret `BACKUP_CHIAVE_PUBBLICA`;
- la chiave privata ce l'ha solo Francesco, fuori da Cloudflare e da GitHub.

Le copie si cancellano dopo 30 giorni. RPO, RTO, procedura e prove di ripristino sono in `RIPRISTINO.md`.

## 7. Dalla scrittura alla produzione

1. In locale: `npm run typecheck`, `npm test`, `npm run build` con esito 0; `node scripts/prova-vincoli.mjs` con 0 ✗.
   Le prove dell'API girano su SQLite in memoria (`test/aiuti.ts`), con R2 e posta finti.
2. Push su `main`: la pipeline (`.github/workflows/ci.yml`) rifà le prove, applica le migrazioni e pubblica su dev,
   poi su staging, e controlla `/api/salute`.
3. Produzione: `gh workflow run ci.yml --ref main -f produzione=true`, solo con il via di Francesco nella
   conversazione. La pipeline ripassa da dev e staging e controlla `/api/salute` di prod dal dominio.
4. Interfacce: prima il mockup sul canvas con dati inventati, partendo dalle schermate reali, poi dev, poi produzione.

## 8. Documenti collegati

| Documento | Cosa |
|---|---|
| `CLAUDE.md` | regole non negoziabili e modo di lavorare |
| `docs/DECISIONI.md` | tutte le scelte, con data e perché |
| `docs/DPIA.md` | rischi per le persone e misure |
| `docs/PROMESSE.md` | ogni promessa dei testi legali → codice → prova |
| `docs/RIPRISTINO.md` | copie, ripristino, prove fatte |
| `docs/ACCESSI-AMMINISTRATIVI.md` | quando il titolare può vedere i dati; violazioni entro 72 ore |
| `docs/17-LETTURA-DOCUMENTI.md` | lettura dei referti nel telefono |
| `infra/README.md` | risorse Cloudflare, dominio, pubblicazione |
| `documentazione/` | documentazione ufficiale versionata (legale, tecnica, rischio, fornitori, AI), PDF per versione |
| progetto, `00-LAVORO-IN-PARALLELO` | stato dei rami e decisioni comuni fra le chat |


### 16/12/2026 · Linee, Oggi, pannello della visita
- **Il disegno di un percorso** (`rami.ts`, logica pura; prove in `rami.test.ts`, canvas SC1–SC12). Cinque regole: sulla linea solo le tappe (visite, telefonate col medico, pronto soccorso, ricoveri, interventi); ogni esame scende da chi l'ha chiesto e risale in chi l'ha guardato, sempre verso destra; se nessuno l'ha guardato la sua linea si ferma; «oggi» vale per tutte le righe, a sinistra il fatto e a destra il da fare; gli esami alla pari stanno uno sotto l'altro, al massimo quattro righe per tappa, poi «+N». `dividi` decide chi sta sulla linea, da dove viene (`da`) e dove va (`a`); `disponi` mette le fermate in colonne (tempo) e righe e calcola i binari per la larghezza che c'è: le visite vecchie finiscono in «…N». Un binario non passa mai dietro una fermata che non c'entra: se serve gira intorno. La prova su 3.000 storie intrecciate controlla questo, che nessun passo si perda e che nessun filo manchi. `LineaMetro` (`Cammino.tsx`) disegna soltanto.
- **L'icona di una fermata** (`fermata.ts`, logica pura; prove in `fermata.test.ts`): che cos'è, o la zona del corpo se è diversa da quella del percorso. La stessa in Linee, percorso aperto, schede annidate e disegno dei legami.
- Una visita di un altro specialista chiesta di lato (area diversa, e il suo risultato torna a chi l'ha chiesta) sta sotto, come un esame. Un percorso che comincia da un esame ce l'ha come prima fermata.
- **Confluenze** (0046): `scadenze.per_id` è la prima cosa che un impegno prepara, `preparativi` le altre (`Impegno.anche_per`; `servePer` in `rami.ts` le legge tutte). `NuovoImpegno.aspetta` scrive in una volta la visita e le cose da fare prima. Gli esami fatti che preparavano una visita sono proposti come origini quando la si racconta (`aggancio`), e aggiunti da soli se la si segna fatta senza raccontarla.
- `Linea` (`PezziVisita.tsx`) con `filoOn` raccoglie più origini con un filo d'oro.
- **Collega, sposta o stacca** (`Collega.tsx`, richiesta `collega`, `e:ID` o `s:ID`; logica pura in `legami.ts`, prove in `prima-dopo.test.ts`, canvas CL): un pulsante solo da fumetto, scheda e menu della pressione lunga. Quattro passi: cosa vuoi fare, prima, dopo, controlla; un lato senza scelte si salta. Prima e dopo tengono più passi, di più percorsi, e partono da ciò che c'è già. Nessuna struttura nuova: «prima» è `origine_id`, `anche_da` o `percorso_id` del passo, «dopo» è lo stesso visto dall'altra parte, o `per_id`/`anche_per` per un esame da fare. `pezzi()` calcola le scritture: chi perde la sua origine principale resta nel proprio percorso, e ciò che il passo mosso non porta con sé torna dov'era lui. `azioni.legami` salva tutto o niente, con un solo «Annulla». Uscire con qualcosa di cambiato chiede sempre (`uscita`); si salva solo da «Conferma e salva».
- **Passi in comune fra percorsi** (`ospite` in `legami.ts`): un esame compare in ogni percorso in cui è stato chiesto o guardato, con il segno ⇄; una visita che ha solo guardato un esame in comune resta nel suo. Se un esame fatto non risulta guardato, il primo passo di «Collega, sposta o stacca» propone fino a tre visite col perché (`chiGuarda`: ha guardato gli esami chiesti insieme, la prima dopo, la prossima in agenda); toccarne una porta al controllo.
- **Dove sta** (`DoveSta` in `Scheda.tsx`) mette alla pari i passi che stanno dallo stesso lato, ognuno col suo filo. La pagina del percorso (`Binario.tsx`) riceve gli stessi legami del disegno in orizzontale (`dividi` di `rami.ts`): sulla linea le visite, gli esami su un ramo che rientra in chi li ha guardati.
- **Che cos'è una cura**: pomate, medicazioni, cerotti, spray sono `farmaci` come le compresse; lo dice `unita` (una delle `UNITA` di `scorte.ts`), altrimenti il nome (`unitaDi`, `famigliaCura`, `icoCura`). In un sintomo si segnano più cose usate insieme (`CureUsate.tsx`, logica in `usate.ts`, prove in `cure-usate.test.ts`): una dose per ognuna, i nomi nel testo, le nuove entrano nelle cure al bisogno. Le parole seguono la cura (`paroleCura`: si prende, si mette, si fa); passi, ordine e dati del percorso sono gli stessi per tutte. Di una pomata non si chiede la scorta (`siConta`). Cambiando unità, la dose scritta la segue (`doseConUnita`). Il giorno in cui una cura comincia nessuna dose è «in ritardo» (`inRitardo`).
- `FoglioBasso` si chiude toccando fuori solo se il tocco è cominciato fuori: altrimenti il dito che si alza dopo una pressione lunga richiudeva il menu appena aperto.
- Il percorso della visita fatta: `racconto.ts` (logica pura: bozza, proposte, ciò che resta, corpo di `NuovaVisita`; prove in `racconto.test.ts`), `PercorsoVisita.tsx` (le schermate), `PezziVisita.tsx` (liste, barra, linea). `Modulo.tsx` lo apre per `visita`, `sentito`, `visita-fatta-da:ID` e `racconta:ID`. `racconta:ID` viene dal fumetto di una fermata o dai ＋ delle Linee. Le medicine riusano `PercorsoMedicina` con `raccogli` (restituisce, non salva). I file si caricano dopo il salvataggio; se uno non passa, la visita resta salvata e si riprova solo il file.
- **Percorsi guidati per tutto** (tutti gli ambienti dal 16/12/2026): `cose.ts` è l'elenco unico delle cose da aggiungere (＋, Linee, racconto, porte di prima con `portaA`); `Aggiungi.tsx` è il ＋; `Guidato.tsx` con `guidata` mostra le sue domande a passi (`gruppi`) con i pezzi di `PezziVisita.tsx` per esami fatti e da fare, visite e altre cose da fare, sentire il medico, promemoria e sintomi. Le scelte dentro un percorso si disegnano come liste nuove grazie al contesto `NelPercorso`. Riprovando un salvataggio fallito a metà, `una()` non ripete ciò che è già entrato.
- **Le schede hanno una forma sola** (tutti gli ambienti): `Scheda.tsx` dà i pezzi comuni (`DoveSta`: la linea «da dove viene · questa · cosa viene dopo» con le icone; `Fondo`: «Apri e cambia» e l'uscita), usati da `Evento.tsx`, `Impegno.tsx`, `QuadroClinico.tsx` e `Cure.tsx` con la classe `.im.sn`. «Manca» elenca solo ciò che manca; una parte vuota di una cosa fatta non si mostra. La `Linea` di `PezziVisita.tsx` è la stessa nel percorso, nelle schede e in `FoglioNasceDa` (`Origini.tsx`), dove le fermate si toccano.
- **La cartellina** (0043): cosa portare a un impegno è una riga di `cartellina` che rimanda alla cosa vera (`passo`, `documento`, `parametro`, oppure `medicine` e `riepilogo` che l'app prepara); gli oggetti e le cose scritte a mano restano in `scadenze.porta`. Viaggia dentro l'impegno (`Impegno.cartellina`, scritta intera con `PATCH /agenda/:id`). Segue le versioni dei documenti, le fusioni di passi e parametri, il cestino. `cartellina.ts` (pura, prove in `cartellina-proposte.test.ts`) propone a gruppi dicendo perché; `Prepararsi.tsx` è il percorso (`prepararsi:ID[:domanda]`), la scelta riusata da `Guidato.tsx` e la lista nella scheda (a sinistra si spunta, a destra si apre il file).
- **«Com'è andata?»** (`Andata.tsx`, richiesta `andata:ID[:caso]`): l'unica strada per chiudere, rimandare o rinunciare a un impegno, da scheda, Oggi, Agenda e menu. Raccontando, `Richiesta.impegno` e `giorno` precompilano `PercorsoVisita` (si parte da «Cosa ha detto») e `Guidato` (dal referto); ciò che era nella cartellina viene per primo in «Cosa ha guardato».
- **Inserire e cambiare sono la stessa cosa** (16/12/2026): `APassi.tsx` è il motore (una domanda per volta, frase intera in cima, riassunto, uscita a metà, indietro). Inserendo si parte dalla prima domanda; cambiando si parte dal riassunto già compilato e si tocca solo la risposta che serve; `da` apre una domanda sola (`eventi:quando`, `agenda:ricetta`, `farmaci:scorta`…). I passi stanno in `SchedePassi.tsx` (medico, apparecchio, valore, diagnosi, profilo), `DocumentoPassi.tsx` e `CambiaPassi.tsx` (passo fatto, cosa da fare, medicina, parametro, decisioni, prima/dopo). `Modulo.tsx` sceglie il percorso dalle tabelle `CAMBIA` (c'è un id) e `NUOVE`: i vecchi moduli con tutti i campi e i fogli `FoglioQuando`, `FoglioPrenotato`, `FoglioRicetta`… non ci sono più. Salvando parte solo ciò che è cambiato.
- Ogni tipo di passo usa `SchedaEvento`: sintomi, misure e terapie (`SEMPLICI`) non aspettano un esito e non chiedono «portato al medico». Anche «non si farà» ha la forma comune.
- **I medici di riferimento** (0044): `medici.di_base` (uno solo per persona, indice unico) e `medici.preferito`. Il medico di base sta in rubrica con orari, email e note; `Profilo.mdb_*` si legge da lì. Le colonne `persone.mdb_*` servono solo a una scheda in bozza: quando arriva il permesso (`consenso.ts`) e dopo un import, `medicobase.ts` le porta in rubrica e le svuota. Segnare un altro medico di base lascia il primo fra quelli di riferimento.
- **Chi chiamare**: `contatti_emergenza` ha `legame` (parole di `LEGAMI` in `relazioni.ts`, stesso elenco nel CHECK) e `tel2`; l'ordine è quello in cui chiamare. `ProfiloPassi.tsx` apre una persona per volta dentro la domanda (`dentro` in `APassi`).
- **Il foglio d'emergenza** si apre dal menu della persona e dalla sua scheda (`emergenza`), anche in sola lettura; i numeri si toccano per chiamare.
- **Niente doppioni se la rete cade** (0045): ogni POST che crea una cosa clinica porta `X-Invio`, una chiave scelta dal telefono (`apps/web/src/invio.ts`). Se la risposta si perde si riprova da soli due volte con la stessa chiave, poi si avvisa; ripremendo Salva con lo stesso contenuto (entro 10 minuti) la chiave è ancora quella. Sul server `invii.ts`, chiamato da `richiediUtente`, prenota la chiave: già entrata → 200 `{id, ripetuta: true}`; in corso → 409 con `X-Invio: in-corso`; rifiutata → si libera. La tabella `invii` tiene solo un'impronta e l'id, per un giorno. Una rotta nuova che crea va aggiunta a `PROTETTE` se la risposta serve solo per l'id; i file si caricano con `inviaFile`. `useUna` resta per i salvataggi a più pezzi; il racconto di una visita ha la sua chiave (0042). Resta fuori il caso in cui, dopo l'avviso, si cambia il contenuto prima di riprovare: è un invio nuovo.
- «Indietro» di un passo (`ritorno.tsx`): la freccia in alto a sinistra dei moduli e il tasto indietro del telefono fanno la stessa cosa. Una schermata a passi usa `usePasso`; `Modulo` ricorda da dove si è venuti (`passaA`) e, finiti i passi, torna lì o esce chiedendo se c'è qualcosa di scritto. `Quadro` (`popstate`) passa da `ritornoAperto`.
- Ciò che resta da completare: `DaScrivere.tsx` (`restaDaCompletare`, `senzaCome`), in Oggi e in «Cosa manca». Le date con solo il mese si scrivono con `cortoEv`, `delEv`, `ilEv` (`comuni.ts`).
- `Oggi.tsx`: numeri a tre caselle, `og-freccia` sotto il giorno scelto, `Medicine` chiusa finché non si tocca.
- `Evento.tsx`: `DoveSta` (nasce da → questo → nati) al posto della catena «Da dove nasce, dove porta»; le `Parte` dentro `.im` sono piatte.
