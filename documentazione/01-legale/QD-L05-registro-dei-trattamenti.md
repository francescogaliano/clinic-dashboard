---
title: "Registro delle attività di trattamento (art. 30 GDPR)"
subtitle: "Quadro Clinico · QD-L05 · versione 0.1"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-L05 | 0.1 | 2026-12-19 | Bozza da rivedere con un legale |


Titolare: **Francesco Galiano**, persona fisica · supporto@quadroclinico.it · PEC francesco.galiano@pec-mail.it.
DPO: non nominato (fase di prova, trattamento non su larga scala; si rivaluta a 100 schede vere, vedi QD-R01 §5).

| # | Trattamento | Finalità | Interessati | Categorie di dati | Base giuridica | Destinatari | Trasferimenti extra UE | Conservazione | Misure (rimandi) |
|---|---|---|---|---|---|---|---|---|---|
| T1 | Account e accesso | far entrare, gestire l'account | utenti | email, nome, passkey (chiave pubblica), sessioni, ingressi in attesa di conferma (tipo di dispositivo, orario), impronta del codice di riserva, impronta IP | contratto (6.1.b) | Cloudflare (hosting), Resend (codici email) | Stati Uniti: DPF + SCC | account: fino a cancellazione o 24 mesi + 60 giorni di inattività; sessioni 7/30 giorni + 30 | QD-T02 §1-2 |
| T2 | Archivio sanitario della persona seguita | archiviare e organizzare, mostrare a chi è autorizzato | persone seguite | anagrafica, dati sanitari (art. 9) | consenso esplicito (9.2.a, 6.1.a) | Cloudflare | conservazione UE; elaborazione al bordo anche fuori UE: DPF + SCC | fino a eliminazione o revoca; cestino 30 giorni; copie 30 giorni | QD-T02, QD-T03 |
| T3 | Archivio dei propri dati («Sono io») | come T2 | utenti | dati sanitari propri | consenso esplicito | Cloudflare | come T2 | come T2 | come T2 |
| T4 | Trascrizione con AI | copiare un documento nei campi, da confermare | persone seguite | il documento scelto, pseudonimizzato | consenso esplicito e separato | AWS EMEA SARL (Bedrock, profilo UE) | elaborazione solo UE; gruppo statunitense: DPF + SCC | nessuna presso il fornitore (modalità `none`); registro senza contenuto finché esiste la scheda | QD-L04, QD-A01 |
| T5 | Registro delle attività e sicurezza | dimostrare chi ha visto cosa, prevenire abusi | utenti, persone seguite | chi, cosa, quando; mai contenuti clinici | obbligo (32, 6.1.c) e legittimo interesse (6.1.f) | Cloudflare | come T2 | 24 mesi, sigilli giornalieri | QD-T02 §5 |
| T6 | Consensi e deleghe | dimostrare il consenso | utenti, persone seguite, rappresentanti | consensi, prove, nomine | obbligo (7.1, 6.1.c) | Cloudflare | come T2 | durata del trattamento + 10 anni | QD-L03 |
| T7 | Email di servizio | codici, inviti, avvisi | utenti, persone seguite (codice del consenso) | indirizzo email; mai dati sanitari | contratto | Resend | Stati Uniti: DPF + SCC | 30 giorni presso il fornitore | QD-F01 |
| T8 | Supporto | rispondere alle richieste; assistenza su richiesta (dal 23/12/2026): vedere e, se permesso, correggere la parte di scheda aperta dall’utente, per il tempo scelto | chi scrive; la persona della scheda aperta | messaggi email e segnalazioni dall’app (testo, schermata, tipo di telefono); dati della parte di scheda aperta | contratto e art. 12; per la parte di scheda aperta, il consenso esplicito per l'archivio (9.2.a), solo se il permesso parla dell'assistenza | Register.it (casella), Cloudflare (segnalazioni), Resend (risposte) | UE; Resend: DPF + SCC | 24 mesi dalla chiusura | QD-L06 |
| T10 | Errori tecnici | accorgersi dei malfunzionamenti | nessun interessato identificabile: tipo d'errore, messaggio ripulito, schermata | — | legittimo interesse (6.1.f) e sicurezza (32) | Cloudflare, Resend (riepilogo agli amministratori) | come T2 | 30 giorni | QD-T02 §9 S4 |
| T11 | Scheda in attesa del permesso; ricerca di una scheda già esistente | chiedere il permesso, evitare doppioni, avvisare i delegati | persone da seguire | anagrafica e codice fiscale; mai dati sanitari | legittimo interesse (6.1.f) | Cloudflare | come T2 | finché chi l'ha creata la toglie (durata massima da fissare) | QD-T02 §2 |
| T12 | Dati di terzi nella scheda | sapere chi cura e chi chiamare | medici, contatti d'emergenza, persone citate nei documenti | nome, recapito, ruolo | legittimo interesse (6.1.f); informazione con QD-L02 (art. 14.5.b) | Cloudflare | come T2 | come T2 | — |
| T13 | Conteggi d'uso | capire se il servizio funziona | nessuno identificabile nel risultato | numeri totali | legittimo interesse (6.1.f) | — | — | non si conservano: si calcolano al momento | QD-T02 §2 |
| T14 | Demo senza account | far provare l'app, evitare abusi | chi guarda la demo | codice casuale, impronta IP, tipo di browser, orari; ciò che scrive nella famiglia inventata (gli si chiede di non scrivere dati veri) | legittimo interesse (6.1.f) | Cloudflare (hosting) | come T1 | 24 ore, o meno se esce o entra con un account; copie 30 giorni; registro 24 mesi senza nome | `demo.ts`, 0064 |
| T9 | Copie di sicurezza | ripristino | tutti | tutti i dati, cifrati | obbligo (32) | Cloudflare (R2, UE) | conservazione UE | 30 giorni | QD-T03 |

Aggiornare questo registro a ogni nuovo trattamento o fornitore, nello stesso rilascio (CHANGELOG).
