---
title: "Scheda del sistema di AI: trascrizione dei documenti"
subtitle: "Quadro Clinico · QD-A01 · versione 0.1"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-A01 | 0.1 | 2026-12-19 | Bozza da rivedere con un legale |


| Voce | Valore |
|---|---|
| Nome | Lettura con AI («✨ Da un documento, con l'AI») |
| Scopo | copiare il contenuto di un documento sanitario nei campi del percorso guidato, perché l'utente li controlli e li confermi |
| Cosa NON fa | interpretare, giudicare valori, diagnosticare, suggerire terapie, decidere qualcosa da solo |
| Modello | Claude Haiku 4.5 (Anthropic), tramite Amazon Bedrock, profilo di inferenza UE |
| Region | 6 Region UE (Svezia, Francia, Italia, Spagna, Irlanda, Germania); tutte verificate con conservazione `none` prima di ogni uso (cache 10 minuti) |
| Ingresso | il testo del documento senza nome, cognome, codice fiscale e data di nascita; per le scansioni, le pagine con le righe del nome e del codice fiscale coperte quando riconosciute |
| Uscita | dati strutturati (`LettoQuadro`) con lo schema fisso `STRUMENTO_QUADRO` |
| Controlli dopo | codici fiscali e segnaposto tolti da ogni campo; NRE solo nel formato `\d{4}[A-Z]\d{10}` e solo su ricette e impegnative; date valide; firmatario e numeri ritrovati nel foglio |
| Supervisione umana | il risultato apre il percorso guidato già compilato; nulla si salva senza conferma |
| Registro | `chiamate_ai`: quando, chi, per quale persona, modello, dimensioni, esito; mai il contenuto |
| Consenso | `ai_estrazione`, versione `beta-2026-12` |
| Chi può usarla oggi | solo l'amministratore (titolare) |
| Codice | `apps/api/src/letturaai.ts`, `strutturaai.ts`, `provaai.ts`; `apps/web/src/lettura/LetturaAi.tsx`, `clinica/daLettura.ts` |
| Prove automatiche | `apps/api/test/letturaai.test.ts` |
| Limiti noti | scrittura a mano poco leggibile; tabelle molto dense; nomi di farmaci abbreviati (si propone, decide l'utente) |
