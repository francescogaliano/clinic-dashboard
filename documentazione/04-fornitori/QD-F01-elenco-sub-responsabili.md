---
title: "Fornitori e sub-responsabili del trattamento"
subtitle: "Quadro Clinico · QD-F01 · versione 0.1"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-F01 | 0.1 | 2026-12-19 | Verificato il 19/12/2026; documenti dei fornitori da scaricare in allegati/fornitori |


| Fornitore | Servizio | Dati che riceve | Dove sono i dati | Ruolo | Accordo sul trattamento | Trasferimento extra UE | Certificazioni (da allegare) |
|---|---|---|---|---|---|---|---|
| Cloudflare, Inc. | Workers, D1, R2, Pages, DNS del progetto | tutti i dati dell'app | D1 e R2 in giurisdizione UE; elaborazione al bordo anche fuori UE | responsabile (art. 28) | Cloudflare Customer DPA v6.3 (20/6/2025), parte dei termini del servizio: https://www.cloudflare.com/cloudflare-customer-dpa/ | DPF + SCC (nel DPA) | ISO 27001, ISO 27701, SOC 2 Type II (dal portale fiduciario di Cloudflare) |
| Amazon Web Services EMEA SARL | Amazon Bedrock, profilo di inferenza UE (6 Region UE) | il documento da trascrivere, pseudonimizzato | solo Region UE; conservazione `none` | responsabile | AWS GDPR DPA, incluso nei Service Terms e applicato automaticamente: https://aws.amazon.com/service-terms/ e https://d1.awsstatic.com/legal/aws-dpa/aws-dpa.pdf | gruppo statunitense: DPF + SCC (nel DPA) | ISO 27001, 27017, 27018, SOC 2, C5 (da AWS Artifact) |
| Plus Five Five, Inc. («Resend») | invio delle email di servizio | indirizzo email, codici, inviti; mai dati sanitari né nomi di assistiti | Stati Uniti | responsabile | DPA già firmato da Resend e valido dalla creazione dell'account: https://resend.com/legal/dpa (PDF: https://resend.com/static/documents/resend-dpa-signed.pdf) | DPF + SCC | SOC 2 Type II (su richiesta) |
| Register.it S.p.A. | dominio quadroclinico.it, casella del supporto | i messaggi al supporto | Italia / UE | responsabile | condizioni del servizio e nomina a responsabile di Register.it (da scaricare dall'area clienti) | — | da verificare |
| GitHub, Inc. | codice sorgente, pipeline | nessun dato personale degli utenti (solo il codice e i dati inventati) | Stati Uniti | non tratta dati degli utenti | — | — | — |
| Hugging Face | modelli per il confronto dei nomi, solo amministratore | indirizzo IP del browser che scarica | — | non tratta dati degli utenti | — | — | — |
| Anthropic | assistente allo sviluppo (Claude) | nessun dato di produzione (regole 2 e 9) | — | non tratta dati degli utenti | — | — | — |

## Note da riportare nei documenti
- **Bedrock, conservazione `none`.** La documentazione AWS indica che con questa modalità i contenuti non vengono scritti su memoria durevole né condivisi con il fornitore del modello; fanno eccezione i contenuti segnalati come materiale illecito (ad esempio abusi su minori), che possono essere conservati e esaminati. L'informativa (QD-L02) lo dice. La modalità si imposta Region per Region: il Worker la verifica su tutte le Region del profilo UE prima di chiamare (QD-A01).
- **Cloudflare.** La giurisdizione UE di D1 e R2 riguarda dove i dati sono conservati; le richieste possono essere elaborate nel centro più vicino all'utente. L'informativa lo dice.

- **Resend.** Aderisce al Data Privacy Framework dal 13/3/2025; le clausole contrattuali tipo del suo DPA valgono anche se l'adesione venisse meno (verificato il 22/12/2026, https://resend.com/security/gdpr).
- **Data Privacy Framework.** In vigore. Il Tribunale UE ha respinto il ricorso il 3/9/2025 (T-553/23); l'appello alla Corte di giustizia (C-703/25 P) è pendente. Se cade, restano le clausole contrattuali tipo: servirà una valutazione del trasferimento scritta per Cloudflare e Resend (da fare).

## Come si aggiorna
1. Ogni nuovo fornitore entra qui, nel registro dei trattamenti (QD-L05) e nell'informativa, nello stesso rilascio.
2. Ogni sei mesi si ricontrollano i link e le versioni dei DPA; la data di verifica va in testa a questo documento.
3. Le copie dei documenti dei fornitori vanno in `allegati/fornitori/` con la data nel nome (es. `2026-12-19-cloudflare-dpa-v6.3.pdf`). Le scarica il titolare: alcune richiedono l'accesso all'account (AWS Artifact, portale Cloudflare).
