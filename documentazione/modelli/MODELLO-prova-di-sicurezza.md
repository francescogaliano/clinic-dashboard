---
title: "Prova di sicurezza PS-AAAA-NN"
subtitle: "Quadro Clinico · QD-T07-PS-AAAA-NN"
date: "AAAA-MM-GG"
author: "Francesco Galiano, titolare"
---

<!-- MODELLO FISSO (QD-T07). Copia questo file in documentazione/02-tecnico/QD-T07-PS-AAAA-NN.md e compila tutte le sezioni.
     Non togliere sezioni né controlli: se un controllo non si è fatto, si scrive «non eseguito» e perché. -->

| Codice | Prova | Data | Esito |
|---|---|---|---|
| QD-T07-PS-AAAA-NN | PS-AAAA-NN | AAAA-MM-GG | __/20 superati |

## 1. In breve
<!-- Tre righe al massimo: cosa si è provato, cosa si è trovato, cosa resta da fare. -->

## 2. Dati della prova

| Voce | Valore |
|---|---|
| Motivo | <!-- periodica / prima delle prove con persone / dopo un cambiamento / sospetto di violazione --> |
| Ambienti | <!-- locale (prove automatiche) · staging · dev. Mai prod. --> |
| Commit provato | |
| Esecuzioni | <!-- link o numero dell'esecuzione GitHub di `prova-sicurezza` e di `ci` --> |
| Eseguita da | <!-- persona o agente, e chi ha approvato --> |
| Dati usati | solo inventati (famiglia inventata, profili di prova) |
| Prova precedente | PS-…… |

## 3. Perimetro
- **Dentro:** <!-- API (tutte le rotte), app web, intestazioni, accesso, pannello, file… -->
- **Fuori:** <!-- produzione, attacchi all'infrastruttura di Cloudflare, ingegneria sociale… -->

## 4. Controlli

| ID | Controllo | Metodo ed evidenza | Esito | Note |
|---|---|---|---|---|
| S01 | Estraneo: nessun dato altrui, su nessuna rotta | | | |
| S02 | Sola lettura: nessuna scrittura | | | |
| S03 | Codice email non indovinabile | | | |
| S04 | Nessuna scoperta di chi è iscritto | | | |
| S05 | Raffica di richieste di codice fermata | | | |
| S06 | Cookie di sessione protetto | | | |
| S07 | Richieste da altri siti rifiutate | | | |
| S08 | Testo che non entra nel database come comando | | | |
| S09 | File riconosciuti dal contenuto | | | |
| S10 | File scaricati che non eseguono codice | | | |
| S11 | Protezioni del browser | | | |
| S12 | TLS aggiornato | | | |
| S13 | Senza accesso non si entra | | | |
| S14 | Nessun CORS ad altri siti | | | |
| S15 | Indirizzo tecnico di prod spento | | | |
| S16 | Richieste enormi o malformate rifiutate | | | |
| S17 | Niente uscite con «../» | | | |
| S18 | Carico a raffica | | | |
| S19 | Librerie senza vulnerabilità note | | | |
| S20 | Pannello chiuso agli altri | | | |

Esito: ✅ superato · ❌ fallito · ⚠️ superato con osservazione · — non eseguito (con il motivo).

## 5. Prova che le prove funzionano (mutazione)
<!-- Quale protezione si è rotta apposta, quale prova è fallita come doveva, e il ripristino. -->

## 6. Problemi trovati

| # | Controllo | Gravità | Descrizione (senza istruzioni per sfruttarlo) | Decisione | Correzione (commit) | Stato |
|---|---|---|---|---|---|---|

## 7. Limiti di questa prova
<!-- Cosa non è stato coperto e perché. -->

## 8. Confronto con la prova precedente
<!-- Controlli migliorati o peggiorati, problemi chiusi, novità del prodotto provate per la prima volta. -->

## 9. Azioni e prossima prova
- Prossima prova entro: AAAA-MM-GG
- Azioni:

## 10. Approvazione
| Ruolo | Nome | Data |
|---|---|---|
| Titolare | Francesco Galiano | |
