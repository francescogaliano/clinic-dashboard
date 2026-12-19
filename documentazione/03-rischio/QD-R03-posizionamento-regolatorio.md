---
title: "Posizionamento regolatorio: dispositivi medici (MDR) e AI Act"
subtitle: "Quadro Clinico · QD-R03 · versione 0.1"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-R03 | 0.1 | 2026-12-19 | Bozza da rivedere con un legale |


> Analisi del titolare, non parere legale. Va confermata da un consulente regolatorio prima del lancio a pagamento.

## 1. Regolamento sui dispositivi medici (UE 2017/745)
**Destinazione d'uso dichiarata.** Archiviare, organizzare e condividere fra familiari autorizzati i documenti e i dati sanitari di una persona, come li ha scritti il medico. Quadro non giudica valori, non fa diagnosi, non suggerisce terapie, non allerta su soglie.

**Perché, secondo il titolare, non è un dispositivo medico.** Un software è dispositivo medico quando ha una finalità medica propria (diagnosi, prevenzione, monitoraggio, previsione, prognosi, trattamento). Le linee guida MDCG 2019-11 indicano come esclusi i software che si limitano ad archiviare, comunicare o cercare dati senza elaborarli a beneficio del singolo paziente. Quadro resta in questo perimetro per scelta di progetto (regola 5).

**Come lo si mantiene vero.**
| Cosa | Dove |
|---|---|
| Nessun intervallo, soglia o giudizio nel catalogo | `packages/shared/src/catalogo.ts` (regola 5) |
| Conversioni solo aritmetiche fra unità della stessa grandezza, in lettura, col valore originale | `unita.ts` |
| Valori «da seguire» scelti dall'utente, mai dall'app | `analiti.seguito` |
| Testi dell'app e del sito senza promesse cliniche | revisione dei testi (doc 21, 24, 25 del progetto) |
| L'AI trascrive soltanto | istruzioni in `strutturaai.ts`, QD-A01 |

**Cosa farebbe cambiare la classificazione.** Allerte su valori, evidenziazione di valori «fuori norma» calcolata dall'app, suggerimenti terapeutici, punteggi di rischio, riassunti che interpretano. Ognuna di queste richiede prima una nuova valutazione.

## 2. AI Act (UE 2024/1689)
**Ruolo.** Quadro integra un modello di uso generale di un altro fornitore (Claude Haiku tramite Amazon Bedrock) in una funzione propria: è **deployer** e, per la funzione di trascrizione offerta agli utenti, probabilmente **fornitore** di un sistema di AI.

**Classe di rischio, secondo il titolare.** Non ad alto rischio: la funzione non è un componente di sicurezza di un dispositivo medico (vedi §1) e non rientra negli ambiti dell'Allegato III. Non è una pratica vietata.

**Obblighi che si ritengono applicabili.**
| Obbligo | Stato |
|---|---|
| Alfabetizzazione in materia di AI (art. 4) | il titolare è l'unico che la usa; da formalizzare se entra personale |
| Trasparenza (art. 50): dire che il contenuto è proposto da un'AI | l'app lo dice nella schermata di lettura e in «Come trattiamo i dati»; ogni campo va confermato |
| Supervisione umana | conferma campo per campo prima del salvataggio |
| Registro delle chiamate | `chiamate_ai` |

**Da verificare con il legale.** Qualifica di fornitore o solo deployer; se una trascrizione di documenti sanitari possa essere letta come «uso in ambito sanitario» rilevante; tempi di applicazione delle singole disposizioni.

## 3. GDPR e Codice privacy
Dati sanitari trattati su consenso esplicito (art. 9.2.a); DPIA svolta (QD-R01); misure di garanzia dell'art. 2-septies del Codice privacy citate nell'informativa. DPO non nominato in fase di prova (QD-L05).
