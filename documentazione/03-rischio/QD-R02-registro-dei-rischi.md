---
title: "Registro dei rischi"
subtitle: "Quadro Clinico · QD-R02 · versione 0.1"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-R02 | 0.1 | 2026-12-19 | Bozza da rivedere con un legale |


Scala: probabilità e impatto da 1 (basso) a 3 (alto); livello = P × I. Si rivede a ogni rilascio che cambia struttura o fornitori, e comunque ogni tre mesi.

| # | Rischio | Area | P | I | Livello | Misure in atto | Rischio residuo | Responsabile | Azione aperta |
|---|---|---|---|---|---|---|---|---|---|
| R1 | Accesso di un estraneo a una scheda | sicurezza | 1 | 3 | 3 | permessi per scheda, 404 a chi non è in lista, prova automatica su ogni rotta, accesso senza password | basso | titolare | — (S1 chiusa) |
| R2 | Furto di una sessione | sicurezza | 1 | 3 | 3 | cookie __Host HttpOnly SameSite=Strict, anti-CSRF, scadenze | basso | titolare | — |
| R3 | Perdita di dati (errore, cancellazione, guasto) | continuità | 1 | 3 | 3 | cestino 30 giorni, copie cifrate giornaliere, ripristino del fornitore 30 giorni, prove di ripristino (QD-T03) | basso | titolare | prova di ripristino periodica |
| R4 | Persona chiave: il titolare non è disponibile | continuità | 2 | 3 | 6 | chiave delle copie fuori dai fornitori | **medio** | titolare | procedura di emergenza e seconda custodia della chiave |
| R5 | Trascrizione AI sbagliata salvata come vera | qualità / AI | 2 | 2 | 4 | conferma dell'utente campo per campo, controlli deterministici, foglio accanto | basso | titolare | misurare gli errori sulla prova |
| R6 | Dati personali nel documento mandato all'AI | privacy / AI | 2 | 2 | 4 | pseudonimizzazione, copertura righe con nome nelle scansioni, conservazione `none` verificata, Region UE | basso | titolare | — |
| R7 | Il prodotto viene percepito come strumento clinico (MDR) | regolatorio | 2 | 3 | 6 | regola 5: nessun giudizio, soglia o allerta; testi rivisti; catalogo senza intervalli | **medio** | titolare | revisione legale di testi e sito (QD-R03) |
| R8 | Consenso della persona seguita non valido o non dimostrabile | legale | 2 | 3 | 6 | moduli A/B/C, prove del consenso, codice all'email, versioni dei testi | **medio** | titolare | revisione legale dei moduli |
| R9 | Trasferimento extra UE contestato (gruppi statunitensi) | legale | 1 | 2 | 2 | dati conservati nell'UE, DPF + SCC, email senza dati sanitari | basso | titolare | valutazione scritta del trasferimento per Cloudflare e Resend; seguire C-703/25 P |
| R10 | Violazione presso un fornitore | sicurezza | 1 | 3 | 3 | cifratura, segreti fuori dal codice, procedura 72 ore (QD-L08) | basso | titolare | — |
| R11 | Agente AI di sviluppo che accede ai dati di produzione | sicurezza | 1 | 3 | 3 | regole 2 e 9, dati inventati fuori da prod, nessuna credenziale di lettura righe | basso | titolare | — |
| R12 | Dipendenza vulnerabile nel codice | sicurezza | 2 | 2 | 4 | `npm audit` a ogni verifica, Dependabot ogni mese | basso | titolare | — (S5 chiusa) |
| R13 | Un familiare vede più di quanto la persona voglia | privacy | 2 | 2 | 4 | ruoli per scheda, la persona decide su tutti, «Chi ha visto», avvisi | basso | titolare | — |
| R14 | Il servizio cresce oltre la «prova con pochi utenti» senza rifare DPIA e scelta sul DPO: la registrazione è aperta | legale | 2 | 3 | 6 | soglia scritta: 100 schede vere (QD-R01 §5); numeri visibili nel pannello | **medio** | titolare | guardare il numero ogni mese |
| R15 | Quadro rientra fra i «sistemi di cartelle cliniche elettroniche» del Regolamento (UE) 2025/327 | regolatorio | 2 | 3 | 6 | nessun collegamento al fascicolo sanitario; destinazione d'uso scritta (QD-R03 §4) | **medio** | titolare | parere prima del lancio a pagamento |
