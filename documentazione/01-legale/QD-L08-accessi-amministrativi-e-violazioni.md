---
title: "Accessi amministrativi ai dati e gestione delle violazioni (72 ore)"
subtitle: "Quadro Clinico · QD-L08 · versione 1.0"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-L08 | 1.0 | 2026-12-19 | In vigore (copia di docs/ACCESSI-AMMINISTRATIVI.md) |

<!-- copia: tutto quello che segue si rigenera da `docs/ACCESSI-AMMINISTRATIVI.md` -->

Quello che l'informativa promette: il titolare del servizio entra nei dati delle persone **solo** per un problema
segnalato, un ripristino o una violazione, e **ogni accesso viene annotato** qui sotto. Questo documento è la procedura
e il registro. Vale per Francesco e per qualunque agente (Claude compreso).

## 1. Cosa non è un accesso ai dati

Si può fare senza annotare, perché non mostra righe di persone:

- configurazione di Cloudflare (Worker, secret, D1, R2, Cron), log del Worker, stato della pipeline;
- `/api/salute` e i conteggi già ammessi (numero di righe per tabella, numero di oggetti in un bucket);
- il registro sigillato: impronte e numero di righe per giorno (`registro_sigilli`).

Tutto il resto su `prod` è un accesso: leggere righe di qualunque tabella con dati di persone, scaricare un oggetto
da `quadro-prod-file` o da `quadro-backup-prod`, decifrare una copia di sicurezza, entrare nell'app come un'altra
persona.

## 2. Quando è permesso

Solo in uno di questi casi, e solo per il tempo e i dati che servono:

1. **Problema segnalato**: una persona chiede aiuto per iscritto (email all'indirizzo dell'informativa, o richiesta nell'app) su un dato
   preciso. Si guarda solo quello.
2. **Ripristino**: dopo una perdita di dati, seguendo `docs/RIPRISTINO.md`.
3. **Violazione**: per capire cosa è successo e chi è coinvolto (sezione 4).

Mai per curiosità, statistiche, prove o sviluppo: per quelli ci sono i conteggi e i dati inventati di
`scripts/fixture-dimostrativa*.json`.

## 3. Come si annota

Prima di cominciare si aggiunge una riga in fondo al registro (sezione 5), la si completa a fine lavoro e si fa il
commit. La riga non contiene dati sanitari né nomi di persone assistite: solo identificativi tecnici.

| Campo | Cosa scrivere |
|---|---|
| Data | giorno e ora di inizio e di fine (ora italiana) |
| Chi | chi ha avuto accesso (persona o agente, e chi lo ha autorizzato) |
| Perché | problema segnalato / ripristino / violazione, in una riga |
| Cosa | tabelle, chiavi R2 o copie toccate, e se si è solo letto o anche modificato |
| Richiesta collegata | riferimento all'email o alla richiesta, o al numero della violazione |

## 4. Violazioni di dati: cosa fare entro 72 ore

Una violazione è qualunque evento che rende i dati leggibili, modificabili o persi da chi non doveva: un secret o un
token finito in chiaro, un accesso non riconosciuto nei log, un bucket reso pubblico, un file mandato alla persona
sbagliata, un dispositivo con una sessione aperta perso o rubato, una copia di sicurezza o la chiave privata finita
fuori posto.

**Ora 0 — appena ci si accorge.** Si annota l'ora: le 72 ore dell'art. 33 GDPR partono da qui.

1. **Contenere** (entro la prima ora):
   - revocare il secret o il token esposto e crearne uno nuovo (`wrangler secret put`, API token Cloudflare,
     `RESEND_API_KEY`);
   - chiudere le sessioni coinvolte (`DELETE FROM sessioni WHERE …` sui soli utenti coinvolti, annotato qui);
   - se serve, fermare il servizio con la variabile `REGISTRAZIONE=invito` e un deploy, o togliere la rotta.
2. **Capire** (entro 24 ore): quali persone, quali dati, da quando, se i dati erano cifrati (allegati e copie sì,
   in R2), se l'accesso è confermato o solo possibile. Prove: log del Worker, `registro_accessi`,
   `verificaRegistro()` sui giorni sigillati (una riga cambiata o tolta si vede).
3. **Decidere** (entro 48 ore), e scriverlo nel registro con il motivo:
   - **notifica al Garante** (art. 33) salvo che sia improbabile un rischio per le persone: con dati sanitari quasi sempre sì,
     salvo che i dati fossero cifrati e la chiave al sicuro. Procedura online sul sito del Garante;
   - **avviso alle persone** (art. 34) se il rischio è elevato: email ai delegati delle schede coinvolte, senza
     il nome della persona assistita né dati sanitari, con cosa è successo, cosa abbiamo fatto, cosa possono fare.
4. **Notificare** entro 72 ore dall'ora 0. Se qualcosa non è ancora chiaro si notifica comunque e si integra dopo.
5. **Chiudere**: una riga nella tabella delle violazioni (sotto) e, se la causa è un errore che il database può
   impedire, un vincolo nuovo (regola 4).

Anche una violazione che non va notificata si annota: l'art. 33.5 chiede di documentarle tutte.

## 4 bis. Richieste al supporto che non aprono dati

L'informativa promette alcune risposte su richiesta, a supporto@quadroclinico.it, entro un mese. Non sono accessi ai
dati e non si annotano nel registro qui sotto.

- **Elenco dei fornitori** («te lo mandiamo su richiesta»). Si risponde con questo elenco, da tenere aggiornato
  insieme a `docs/ARCHITETTURA.md`:

  | Fornitore | Paese | Cosa fa | Dati |
  |---|---|---|---|
  | Cloudflare, Inc. e sue società | USA; dati conservati nell'UE | ospita l'app, il database, i documenti e le copie cifrate | tutti i dati dell'app |
  | Resend (Plus Five Five, Inc.) | USA | invia le email di accesso, inviti e avvisi | indirizzo di chi riceve, compresa la persona seguita per il codice del consenso e la ricevuta; nelle richieste di aiuto il nome del familiare che chiede; mai dati sanitari né il nome della persona seguita |
  | Register.it S.p.A. | Italia | dominio e casella del supporto | i messaggi che ci scrivono |
  | Amazon Web Services EMEA SARL | Lussemburgo; elaborazione solo nell'UE (gruppo USA) | trascrizione con l'intelligenza artificiale, solo quando è attiva e con il consenso separato | il documento scelto |

  Con l'elenco si mandano, se chieste, le garanzie per il trasferimento negli USA (Data Privacy Framework e clausole
  contrattuali tipo).
- **Copia delle garanzie per gli USA**: come sopra.
- **Versioni precedenti dei testi**: dal repo (`sito/` nella storia di git) o dai PDF pubblicati.

## 4 ter. Segnalazioni di contenuti (Regolamento UE 2022/2065, artt. 16-18)

Quadro conserva contenuti caricati dagli utenti: è un servizio di hosting, e queste regole valgono anche per chi è piccolo.

1. La segnalazione arriva a supporto@quadroclinico.it, anche da chi non ha un account. Si risponde **subito** che è arrivata.
2. Si valuta senza aprire i dati, se si può: cosa, dove, perché è illecito. Se bisogna guardare, vale la sezione 2 e si annota.
3. Si decide senza ritardo. Se si limita un contenuto, una scheda (sospensione) o un account, si scrive a chi lo usa: cosa,
   per quale fatto, su quale regola dei termini o della legge, e come contestarlo.
4. A chi ha segnalato si comunica la decisione e come contestarla.
5. Se il contenuto fa sospettare un reato che minaccia la vita o la sicurezza di qualcuno, si avvisano le autorità (art. 18).

## 5. Registro degli accessi

| Data | Chi | Perché | Cosa | Richiesta collegata |
|---|---|---|---|---|
| | | | | |

## 6. Registro delle violazioni

| N. | Ora 0 | Cosa è successo | Persone e dati coinvolti | Notifica Garante | Avviso alle persone | Misure prese |
|---|---|---|---|---|---|---|
| | | | | | | |
