---
title: "Come si gestisce questa documentazione"
subtitle: "Quadro Clinico · QD-O01 · versione 1.0"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-O01 | 1.0 | 2026-12-19 | In vigore |


1. Ogni documento ha un codice stabile (`QD-L01`…) e una tabella in testa con versione, data e stato.
2. Gli stati: **Bozza da rivedere con un legale** → **Rivisto** (con nome di chi ha rivisto e data) → **In vigore**.
3. Ogni modifica passa da un commit con messaggio in italiano; le versioni ufficiali sono tag `documentazione-vAAAA.MM.N` (es. `documentazione-v2026.12.1`).
4. La versione la crea il titolare da GitHub (Releases → Draft a new release → tag `documentazione-vAAAA.MM.N` → Publish). A ogni Release la pipeline (`.github/workflows/documentazione.yml`) riallinea le copie e crea i PDF di tutti i documenti e li allega a una Release di GitHub: quella è la copia «firmabile» di quella versione.
5. I documenti che nascono altrove nel repository (architettura, DPIA, termini, informativa…) qui sono copie con la loro testa: si riallineano con `python3 documentazione/scripts/copie.py`. In caso di differenza vale l'originale.
7. Quando cambia un documento ufficiale, nello stesso commit si aggiorna anche la sua versione qui e il `CHANGELOG.md`.
6. Il `CHANGELOG.md` dice cosa cambia in ogni versione.
