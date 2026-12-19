---
title: "Flussi dei dati"
subtitle: "Quadro Clinico · QD-T04 · versione 0.1"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-T04 | 0.1 | 2026-12-19 | Bozza da rivedere con un legale |


```
Telefono o computer ──HTTPS──▶ Cloudflare (Pages «ponte» ▶ Worker quadro-prod)
                                   ├─ D1 database (UE)
                                   ├─ R2 documenti (UE) ─▶ R2 copie cifrate (UE, 30 giorni)
                                   ├─ Resend: solo email di servizio (codici, inviti, avvisi; mai dati sanitari)
                                   └─ Amazon Bedrock, profilo UE (solo trascrizione con AI, solo col consenso)
                                         testo pseudonimizzato o pagine con nome coperto ─▶ trascrizione ─▶ telefono
```

| Flusso | Dati | Da | A | Protezione | Conservazione presso il destinatario |
|---|---|---|---|---|---|
| F1 Uso dell'app | tutti | browser | Worker | HTTPS, sessione, permessi per scheda | — |
| F2 Archivio | tutti | Worker | D1/R2 UE | cifratura del fornitore, vincoli | finché esiste la scheda |
| F3 Copie | tutti, cifrati | Worker | R2 UE | AES-256-GCM + RSA-OAEP-4096 | 30 giorni |
| F4 Email | indirizzo, codice, nome del familiare negli inviti | Worker | Resend (USA) | nessun dato sanitario, nessun nome di assistito | 30 giorni |
| F5 Trascrizione AI | il documento scelto, senza nome, codice fiscale e data di nascita | Worker | Bedrock (Region UE) | consenso, conservazione `none` verificata, registro | nessuna (eccetto contenuti illegali segnalati, per le condizioni del fornitore) |
| F6 Lettura nel telefono | il documento | telefono | nessuno | resta nel dispositivo | — |
| F7 Modelli per il confronto dei nomi (solo amministratore) | nessun dato personale: si scaricano pesi di modelli | Hugging Face | browser | Hugging Face vede l'indirizzo IP | cache del browser |
