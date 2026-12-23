---
title: "Politica di conservazione e cancellazione"
subtitle: "Quadro Clinico · QD-L07 · versione 0.1"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-L07 | 0.1 | 2026-12-19 | Bozza da rivedere con un legale |


Le durate sono quelle dell'informativa (QD-L02, «Quanto conserviamo i dati») e sono applicate dal codice, non a mano.

| Dati | Durata | Dove è nel codice |
|---|---|---|
| Scheda e documenti | fino a eliminazione o revoca, poi subito | `cancellazioni.ts`, `consenso.ts` |
| Scheda in attesa del permesso (solo anagrafica) | finché chi l'ha creata la toglie; **durata massima da fissare** | — |
| Errori tecnici, senza dati personali | 30 giorni | `conservazione.ts` |
| Cestino | 30 giorni | lavoro programmato, punto 2 (`decisioni.ts`, `cestino.ts`) |
| Account inattivo | avviso a 24 mesi, cancellazione 60 giorni dopo | `conservazione.ts` |
| Copie cifrate | 30 giorni (regola del bucket R2 e `copie.ts`) | `copie.ts`, infrastruttura |
| Codici di accesso | validi 10 minuti, cancellati entro 30 giorni | `conservazione.ts` |
| Inviti | cancellati 90 giorni dopo scadenza o revoca | `conservazione.ts` |
| Sessioni | 7 giorni senza uso, 30 al massimo, cancellate 30 giorni dopo | `accesso.ts`, `conservazione.ts` |
| Ingressi da un dispositivo nuovo (tipo di dispositivo, orario, esito) | valgono 15 minuti, o 10 giorni se si aspettano i 3 giorni; cancellati 30 giorni dopo la scadenza | `ingressi.ts`, `conservazione.ts` |
| Codice di riserva (solo l'impronta) | finché vale; usato o sostituito, cancellato dopo 30 giorni; con l'account, subito | `conservazione.ts`, `cancellazioni.ts` |
| Demo senza account (ospite, sessione, famiglia inventata, impronta dell'indirizzo) | 24 ore, o prima uscendo o entrando con un account; il lavoro passa ogni ora | `demo.ts`, `decisioni.ts` |
| Registro delle attività | 24 mesi | `conservazione.ts` |
| Consensi | durata del trattamento + 10 anni | `conservazione.ts` |
| Registro delle chiamate AI | finché esiste la scheda, senza contenuto | `chiamate_ai` (cancellazione a cascata) |
| Documenti mandati all'AI | nessuna conservazione presso il fornitore | modalità `none` (QD-A01) |
| Messaggi al supporto | 24 mesi dalla chiusura | a mano, promemoria mensile automatico |

Le prove di ciascuna promessa sono nella matrice QD-T05.
