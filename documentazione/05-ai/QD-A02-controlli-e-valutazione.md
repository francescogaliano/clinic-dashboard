---
title: "Controlli e valutazione della trascrizione con AI"
subtitle: "Quadro Clinico · QD-A02 · versione 0.1"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-A02 | 0.1 | 2026-12-19 | Bozza da rivedere con un legale |


## Come si valuta
- Solo su documenti di prova inventati in sviluppo; sui documenti reali solo il titolare, in produzione, sul proprio telefono (regola 1).
- Per ogni documento: campi trovati, campi mancanti, campi sbagliati. Un campo sbagliato pesa più di uno mancante.
- Errori ricorrenti diventano un controllo deterministico in `controlla()` o un vincolo nel database (regola 4).

## Errori trovati e corretti
| Data | Errore | Correzione |
|---|---|---|
| 18/12/2026 | codice fiscale messo come numero di ricetta (NRE) | NRE accettato solo nel formato ufficiale e solo su ricette e impegnative; codici fiscali tolti da ogni campo |
| 18/12/2026 | nome del paziente come firmatario | firmatario accettato solo se ritrovato nel foglio e diverso dalla persona |
| 18/12/2026 | esami da fare senza dettagli | struttura dati per ogni passo che un documento può generare (`ISTRUZIONI_QUADRO`) |

## Modelli valutati e scartati
Lettura con regole e modelli di embedding nel telefono (doc 33 del progetto): utili per confrontare nomi di parametri, non per leggere un documento. Restano solo per il confronto dei nomi.
