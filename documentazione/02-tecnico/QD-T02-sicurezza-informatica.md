---
title: "Sicurezza informatica: misure tecniche e organizzative (art. 32 GDPR)"
subtitle: "Quadro Clinico · QD-T02 · versione 0.1"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-T02 | 0.1 | 2026-12-19 | Bozza da rivedere con un legale |


Fotografia del 19/12/2026, produzione `69b98e8`. Ogni misura indica dove sta; ciò che manca è scritto nella sezione 9.

## 1. Identità e accesso
- Accesso senza password: codice a 6 cifre per email (10 minuti, una volta sola, al massimo 5 tentativi, contati prima del confronto; all'ora 5 codici per email dallo stesso indirizzo IP, 10 per email e 20 per indirizzo IP; 30 al giorno per email) oppure **passkey** (WebAuthn: sul server solo la chiave pubblica).
- **Dispositivo nuovo** (0062): chi ha una passkey non entra con il solo codice. Serve la passkey, oppure la conferma con passkey da un dispositivo già dentro, oppure 3 giorni di attesa con avvisi via email e nell'app, che chi è dentro può bloccare.
- **Codice di riserva** (0063): 16 caratteri, mostrati una volta sola; con il codice via email fa entrare subito chi ha perso l'unico dispositivo. Nel database c'è solo l'impronta (HMAC); 5 tentativi per ingresso, contati prima del confronto; vale una volta; l'uso arriva per email. Non si può rileggere né rimandare: se ne crea uno nuovo con la passkey.
- Una passkey aggiunta a chi ne ha già una fa entrare subito, ma conferma le azioni importanti solo dopo 7 giorni; una di più di 7 giorni si toglie solo confermando con una passkey. Ogni aggiunta e rimozione arriva per email.
- La risposta alla richiesta di codice è uguale per email registrate e no: non si scopre chi usa il servizio.
- Sessione: token casuale di 256 bit; nel database solo l'impronta SHA-256. Cookie `__Host-quadro`, HttpOnly, Secure, SameSite=Strict. Scadenza 7 giorni senza uso, 30 al massimo.
- Codici e indirizzi IP conservati solo come impronta HMAC-SHA256 con chiave segreta (`apps/api/src/cripto.ts`).
- Maggiore età dichiarata all'ingresso; account non valido senza termini e privacy della versione corrente.

## 2. Autorizzazione
- Ogni rotta sotto `/api` è protetta per definizione; una prova automatica (`apps/api/test/rotte.test.ts`) verifica che tutte, tranne le pubbliche dichiarate, rispondano 401 senza accesso.
- Permessi per scheda (`ruoloSullaPersona`): chi non è nella lista riceve 404 e non sa che la scheda esiste.
- Riferimenti fra dati: il database ne controlla l'esistenza, l'API che appartengano alla stessa persona.
- Azioni gravi con doppia conferma e 7 giorni per fermarle (`richieste_gestione`).
- Amministratore: elenco nel secret `AMMINISTRATORI`; vede configurazione e conteggi, mai dati delle persone (regola 9). Il pannello (`#/pannello`) si apre con la passkey a ogni ingresso, si chiude dopo 30 minuti; senza passkey: codici di recupero monouso o chiave d’emergenza nei segreti del Worker, con email a ogni uso; 5 tentativi l’ora. Dietro la stessa porta stanno le schede sospese, gli invitati e i rappresentanti. Una passkey nuova di chi amministra apre il pannello solo se aggiunta a pannello aperto.

## 3. Applicazione web
- Anti-CSRF: ogni richiesta che modifica deve venire dalla stessa origine (`stessaOrigine`), in aggiunta a SameSite=Strict.
- Limiti di dimensione delle richieste (`bodyLimit`) sulle rotte sensibili; tetti su inviti, email, documenti e importazioni.
- Le intestazioni di sicurezza valgono per ogni pagina, anche servita direttamente come file (`apps/web/public/_headers`, provato uguale a quelle del Worker).
- I documenti scaricati sono serviti con `Content-Security-Policy: sandbox` e `X-Content-Type-Options: nosniff`.
- Validazione di ogni ingresso con schemi Zod condivisi (`packages/shared`).

## 4. Dati
- Database D1 e file R2 in **giurisdizione UE**, uno per ambiente; il vincolo è fissato alla creazione.
- Cifratura a riposo e in transito garantita dal fornitore (QD-F01); collegamenti solo HTTPS.
- File puntati per chiave logica con impronta SHA-256, mai per URL del fornitore.
- Le regole sui dati stanno nel database come vincoli; `scripts/prova-vincoli.mjs` verifica che ogni errore noto sia rifiutato.
- Dati sanitari mai fuori da produzione: dev e staging usano solo dati inventati (regola 1).

## 5. Tracciabilità
- `registro_accessi`: chi ha visto, creato, modificato o eliminato cosa; mai contenuti clinici; 24 mesi.
- **Sigilli giornalieri** del registro (`registro_sigilli`), verificati ogni settimana: una modifica del passato si vede.
- `chiamate_ai`: ogni trascrizione con AI, senza contenuto.

## 6. Copie e continuità
- Copia cifrata (AES-256-GCM, chiave avvolta con RSA-OAEP-4096) di ogni file e del database ogni giorno; chiave privata solo presso il titolare, fuori da Cloudflare e GitHub; 30 giorni. Dettagli e prove in QD-T03.

## 7. Segreti
- Mai in chiaro nel repository né nel database (regola 7): secret di Cloudflare (`AUTH_SEGRETO`, `RESEND_API_KEY`, `BEDROCK_API_KEY`, `BACKUP_CHIAVE_PUBBLICA`, `AMMINISTRATORI`).
- Account del fornitore cloud con autenticazione a due fattori.

## 8. Sviluppo e rilascio
- Il codice arriva in produzione solo dalla pipeline GitHub, dopo controllo dei tipi, prove automatiche (oltre 800) e build; migrazioni applicate dalla pipeline e mai modificate dopo (QD-O01).
- Produzione solo con il via esplicito del titolare; dopo ogni rilascio si controlla `/api/salute`.
- Gli agenti AI di sviluppo non leggono mai dati di produzione (regole 2 e 9).
- Stress test di sicurezza (20/12/2026). Fra le prove automatiche c'è `sicurezza-incroci`: un utente estraneo prova ogni rotta dell'API con ogni identificativo di un'altra famiglia, e chi ha la sola lettura prova a scrivere. Nessuna risposta deve contenere dati altrui e nessuna riga altrui deve cambiare. Dall'esterno, solo su dev e staging (workflow `prova-sicurezza`), si controllano intestazioni, TLS 1.2 o superiore, la risposta 401 senza accesso, il rifiuto di origini estranee e CORS, l'indirizzo tecnico di produzione spento, i corpi oltre misura e il carico a raffica. Esito del 20/12/2026: nessun problema trovato. Ogni prova si documenta con il modello fisso di QD-T07 (controlli S01–S20).
- Gli attrezzi per provare (profili inventati, permesso «dimostrativo», cancellazione immediata dell'account) esistono solo fuori da produzione: lì le loro rotte rispondono 404 e una prova lo verifica.

## 9. Lacune note e piano
| # | Lacuna | Rischio | Azione proposta | Entro |
|---|---|---|---|---|
| S1 | ~~Mancano intestazioni di sicurezza globali sull'app~~ | — | **fatto il 19/12/2026**: CSP (solo file nostri; Hugging Face solo per scaricare i modelli), HSTS, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy, COOP sulle pagine (`apps/api/src/intestazioni.ts`, prova in `test/intestazioni.test.ts`) | — |
| S2 | Nessun test di penetrazione esterno | medio | uno prima dell'apertura al pubblico pagante | prima del lancio Pro |
| S3 | Una sola persona con accesso amministrativo (rischio persona chiave) | medio | procedura di emergenza scritta (QD-O02) e chiave privata delle copie custodita in due posti: la seconda custodia la decide il titolare. Per il pannello: codici di recupero e chiave d’emergenza (19/12/2026) | subito |
| S4 | Errori: ~~nessun avviso~~ **fatto il 19/12/2026**: errori dell'app e del server contati per giorno senza utenti né dati (tabella `errori`, 30 giorni) e riepilogo quotidiano via email agli amministratori; e un avviso quando in un'ora si superano 30 accessi rifiutati (al massimo uno ogni 6 ore) | — | — | — |
| S5 | ~~Dipendenze npm non controllate~~ **fatto il 19/12/2026**: `npm audit` nella pipeline (blocca le falle alte nelle librerie che vanno in produzione) e Dependabot ogni mese (dal 21/12/2026, era ogni settimana). Strumenti di prova aggiornati (vitest 5): nessuna falla nota | — | — | — |
