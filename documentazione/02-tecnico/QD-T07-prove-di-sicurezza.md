---
title: "Prove di sicurezza: metodo e registro"
subtitle: "Quadro Clinico · QD-T07 · versione 1.0"
date: "2026-12-20"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-T07 | 1.0 | 2026-12-20 | In vigore |

Ogni prova di sicurezza su Quadro si documenta con lo **stesso modello** (`documentazione/modelli/MODELLO-prova-di-sicurezza.md`) e gli **stessi controlli**, numerati S01–S20, così le prove si confrontano nel tempo. Questo documento fissa il metodo e tiene il registro di tutte le prove. Completa QD-T02 (sicurezza informatica) e QD-T06 (sviluppo sicuro).

## 1. Quando si fa una prova

- prima di ogni passaggio verso persone esterne: prove con i tester, apertura al pubblico;
- dopo ogni cambiamento che tocca l'accesso, i permessi, l'amministrazione o i file;
- comunque **almeno ogni 3 mesi**;
- subito, se c'è il sospetto di una violazione (QD-L08).

La parte automatica, cioè S01, S02, S08, S09 e S20, è tra le prove che girano a ogni rilascio. Fra una prova documentata e l'altra continua a fare da sentinella.

## 2. Regole della prova

1. **Mai su produzione.** Le prove si fanno sul codice in locale (prove automatiche) e su dev o staging (workflow `prova-sicurezza`), con dati inventati (regole 1 e 9). Produzione esegue lo stesso codice, quindi i risultati valgono anche lì. Su produzione si controlla solo ciò che si vede dall'esterno senza dati (S15).
2. **Ogni controllo dichiara il metodo e lascia un'evidenza**: il nome della prova automatica, il numero dell'esecuzione su GitHub, l'output.
3. **Una prova che non può fallire non vale**: per i controlli automatici si verifica almeno una volta che falliscano rompendo apposta la protezione (prova di mutazione).
4. **Ogni problema riceve una gravità e una decisione**: si corregge entro i tempi sotto, oppure si accetta per iscritto con il motivo.
5. Il rapporto non contiene segreti, dati di persone o istruzioni per sfruttare un problema ancora aperto.

## 3. Gravità

| Gravità | Significato | Tempi |
|---|---|---|
| Critica | qualcuno vede o cambia dati sanitari di altri | blocca tutto: correzione e rilascio subito; si valuta QD-L08 |
| Alta | si entra al posto di un altro, o si aggira un permesso | correzione prima del rilascio successivo |
| Media | protezione indebolita, ma serve qualcos'altro per sfruttarla | entro 30 giorni |
| Bassa | buona pratica mancante, rischio minimo | entro la prova successiva |
| Informativa | osservazione, nessun rischio | solo annotata |

## 4. I controlli fissi

| ID | Controllo | Metodo |
|---|---|---|
| S01 | Un estraneo non vede né tocca i dati di un'altra famiglia, su nessuna rotta | prova `sicurezza-incroci` (estraneo): ogni rotta × ogni identificativo altrui; due giudici: risposta e database |
| S02 | Chi ha la sola lettura non scrive | prova `sicurezza-incroci` (sola lettura) |
| S03 | Il codice email non si indovina | tentativi sbagliati di fila → il codice si annulla |
| S04 | Non si scopre chi è iscritto | stessa risposta per email iscritta e non iscritta |
| S05 | Le richieste di codice a raffica vengono fermate | richieste ripetute → 429 |
| S06 | Il cookie di sessione è protetto | attributi `__Host-`, HttpOnly, Secure, SameSite=Strict |
| S07 | Le richieste da altri siti vengono rifiutate | Origin estranea o assente → 403; tipo non JSON → rifiutato |
| S08 | Il testo non entra nel database come comando | SQL nei campi → salvato come testo, tabelle intatte |
| S09 | I file vengono riconosciuti dal contenuto, non dal nome | firma dei byte; i tipi non ammessi sono rifiutati |
| S10 | I file scaricati non eseguono codice | download con `nosniff` e CSP `sandbox` |
| S11 | Il browser ha le protezioni | CSP, HSTS, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy |
| S12 | Connessione cifrata e aggiornata | TLS 1.1 rifiutato |
| S13 | Senza accesso non si entra | rotte private → 401 (anche `test/rotte.test.ts`) |
| S14 | Nessun permesso CORS ad altri siti | nessun `Access-Control-Allow-Origin` per origini estranee |
| S15 | L'indirizzo tecnico di produzione è spento | `quadro-prod.…workers.dev` non risponde 200 |
| S16 | Richieste troppo grandi o malformate vengono rifiutate | corpo di 3 MB → 413; JSON rotto → 400 |
| S17 | Gli indirizzi con «../» non escono dall'app | richiesta di un file di sistema |
| S18 | Il servizio regge un carico a raffica | 50 connessioni per 30 secondi: errori, tempi |
| S19 | Le librerie non hanno vulnerabilità note | `npm audit` nella pipeline, Dependabot |
| S20 | Il pannello dell'amministratore è chiuso agli altri | non amministratori → 404; limite di tentativi; avvisi (`pannello.test.ts`) |

Un controllo nuovo prende il numero successivo (S21…) e da quel momento entra in tutte le prove. Un controllo non si rinumera e non si toglie: se smette di servire, si segna «non più applicabile», con il motivo.

## 5. Registro delle prove

| Prova | Data | Ambiente e commit | Esito | Problemi aperti | Rapporto |
|---|---|---|---|---|---|
| PS-2026-01 | 2026-12-20 | locale + staging · `93a8406` | 20/20 superati | nessuno (1 osservazione) | QD-T07-PS-2026-01 |
| PS-2026-02 | 2026-12-21 | analisi del codice, in locale · `b1620ba` (nessun ambiente toccato) | conclusa; correzioni nella versione del 22/12/2026 | vedi rapporto | riservato: lo tiene il titolare, fuori dal repository |
