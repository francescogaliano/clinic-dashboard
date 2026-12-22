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

**Perché, secondo il titolare, non è un dispositivo medico.** Un software è dispositivo medico quando ha una finalità medica propria (diagnosi, prevenzione, monitoraggio, previsione, prognosi, trattamento). Le linee guida MDCG 2019-11 (rev. 1, giugno 2025) indicano come esclusi i software che si limitano ad archiviare, comunicare o cercare dati senza elaborarli a beneficio del singolo paziente. Quadro resta in questo perimetro per scelta di progetto (regola 5).

**Come lo si mantiene vero.**
| Cosa | Dove |
|---|---|
| Nessun intervallo, soglia o giudizio nel catalogo | `packages/shared/src/catalogo.ts` (regola 5) |
| Conversioni solo aritmetiche fra unità della stessa grandezza, in lettura, col valore originale | `unita.ts` |
| Valori «da seguire» scelti dall'utente, mai dall'app | `analiti.seguito` |
| Testi dell'app e del sito senza promesse cliniche | revisione dei testi (doc 21, 24, 25 del progetto) |
| L'AI trascrive soltanto | istruzioni in `strutturaai.ts`, QD-A01 |

**Funzioni da far vedere a chi valuta.** Non bastano le parole: conta cosa fa il software. Promemoria delle dosi, conto delle scorte, andamento dei valori nel tempo, sintomi e decorso, sedute di una terapia a cicli. Secondo il titolare ripetono ciò che è scritto o prescritto, senza elaborarlo per una decisione clinica.

**Cosa farebbe cambiare la classificazione.** Allerte su valori, evidenziazione di valori «fuori norma» calcolata dall'app, suggerimenti terapeutici, punteggi di rischio, riassunti che interpretano. Ognuna di queste richiede prima una nuova valutazione.

## 2. AI Act (UE 2024/1689)
**Ruolo.** Quadro integra un modello di uso generale di un altro fornitore (Claude Haiku tramite Amazon Bedrock) in una funzione propria: è **deployer** e, per la funzione di trascrizione offerta agli utenti, probabilmente **fornitore** di un sistema di AI.

**Classe di rischio, secondo il titolare.** Non ad alto rischio: la funzione non è un componente di sicurezza di un dispositivo medico (vedi §1) e non rientra negli ambiti dell'Allegato III. Non è una pratica vietata.

**Date (aggiornate al 22/12/2026).** Il Regolamento (UE) 2026/1744 («Digital Omnibus» sull'AI, in vigore dal 27/7/2026) ha spostato gli obblighi per i sistemi ad alto rischio dell'Allegato III al 2/12/2027 e quelli dell'Allegato I al 2/8/2028. Non ha spostato la trasparenza dell'art. 50, che vale dal 2/8/2026.

**Obblighi che si ritengono applicabili.**
| Obbligo | Stato |
|---|---|
| Alfabetizzazione in materia di AI (art. 4) | il titolare è l'unico che la usa; da formalizzare se entra personale |
| Trasparenza (art. 50): dire che il contenuto è proposto da un'AI | l'app lo dice nella schermata di lettura e in «Come trattiamo i dati»; ogni campo va confermato |
| Supervisione umana | conferma campo per campo prima del salvataggio |
| Registro delle chiamate | `chiamate_ai` |

**Da verificare con il legale.** Qualifica di fornitore o solo deployer; se una trascrizione di documenti sanitari possa essere letta come «uso in ambito sanitario» rilevante; coordinamento con la legge italiana sull'intelligenza artificiale (l. 132/2025).

## 3. GDPR e Codice privacy
Dati sanitari trattati su consenso esplicito (art. 9.2.a); DPIA svolta (QD-R01); misure di garanzia dell'art. 2-septies del Codice privacy citate nell'informativa. DPO non nominato in fase di prova (QD-L05).

## 4. Spazio europeo dei dati sanitari (UE 2025/327)
**Perché riguarda Quadro.** Il regolamento chiama «sistema di cartelle cliniche elettroniche» un software che conserva, importa, esporta, modifica o mostra dati sanitari elettronici delle categorie prioritarie (referti, esami, ricette, lettere di dimissione), quando il fabbricante lo destina ai professionisti che curano **oppure ai pazienti che accedono ai loro dati sanitari elettronici** (art. 2.2.k). La definizione è larga: la Commissione porta come esempio l'app che si collega al servizio di accesso ai dati per i pazienti.

**Posizione del titolare, da confermare.** Oggi Quadro non si collega a nessun fascicolo o sistema sanitario: chi segue una persona ci copia e carica documenti che ha già. Non è destinato ai professionisti. Il punto dubbio è «pazienti che accedono ai loro dati».

**Se ci rientrasse.** Requisiti di interoperabilità e di registro, documentazione tecnica, marcatura CE, iscrizione nella banca dati europea. Il regolamento si applica in generale dal 26/3/2027; le componenti per le prime categorie di dati dal 2029, per le altre dal 2031.

**Cosa lo renderebbe quasi certo.** Collegarsi al Fascicolo sanitario elettronico o importare da lì in automatico. Prima di costruirlo serve un parere. Vale anche per l'etichetta delle «applicazioni per il benessere» che dichiarano di essere interoperabili.

## 5. Servizi digitali (UE 2022/2065) e commercio elettronico (d.lgs. 70/2003)
| Tema | Posizione |
|---|---|
| Quadro è un servizio di hosting | conserva contenuti caricati dagli utenti; non è una piattaforma online, perché non li diffonde al pubblico |
| Obblighi che valgono anche per chi è piccolo | punto di contatto, regole sui contenuti nei termini, segnalazioni e motivazione delle decisioni: Termini §5 e QD-L08 §4 ter |
| Dati del prestatore (art. 7 d.lgs. 70/2003) | nome, email e PEC pubblicati; il domicilio non è indicato nei testi: **da decidere con il legale** |
| Accessibilità dei servizi (d.lgs. 82/2022) | le microimprese che forniscono servizi sono esentate; si rivaluta con i piani a pagamento |

## 6. Fonti (consultate il 22/12/2026)
- Regolamento (UE) 2025/327: https://eur-lex.europa.eu/eli/reg/2025/327/oj · pagina della Commissione: https://health.ec.europa.eu/ehealth-digital-health-and-care/certification-ehr-systems_en
- MDCG 2019-11 rev. 1: https://health.ec.europa.eu/latest-updates/update-mdcg-2019-11-rev1-qualification-and-classification-software-regulation-eu-2017745-and-2025-06-17_en
- Rinvii dell'AI Act: https://cdp.cooley.com/digital-ai-omnibus-delays-key-deadlines-introduces-new-rules/
- D.lgs. 70/2003, art. 7: https://www.normattiva.it/eli/id/2003/04/14//003G0090/CONSOLIDATED
