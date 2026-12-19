---
title: "Sviluppo sicuro e rilascio"
subtitle: "Quadro Clinico · QD-T06 · versione 1.0"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-T06 | 1.0 | 2026-12-19 | In vigore |


Regole del repository (CLAUDE.md), riassunte:
1. Il codice arriva su Cloudflare solo dalla pipeline GitHub: push su `main` → prove → migrazioni e pubblicazione su dev → staging → controllo `/api/salute`.
2. Prima di ogni push: controllo dei tipi, prove automatiche, build.
3. Produzione solo con richiesta o approvazione esplicita del titolare; prima si dice cosa va in produzione (commit, migrazioni), dopo si controlla l'esito.
4. Una migrazione già applicata non si modifica mai: se ne aggiunge una nuova.
5. Ogni rotta nuova è protetta per definizione; una pubblica va dichiarata con un motivo in `test/rotte.test.ts`.
6. Le prove sui vincoli contano solo errori di vincolo: una prova che passa per il motivo sbagliato non vale.
7. Dopo una scrittura l'API restituisce ciò che è stato salvato (riletto), mai l'oggetto ricevuto.
8. Dati sanitari mai fuori da produzione; gli agenti AI non leggono mai dati di produzione.
9. Ogni scelta di struttura va in `docs/DECISIONI.md` (QD-O03) nello stesso commit.

Strumenti di sviluppo: Claude (Anthropic) come assistente alla scrittura del codice, con le regole sopra; nessun accesso ai dati di produzione.
