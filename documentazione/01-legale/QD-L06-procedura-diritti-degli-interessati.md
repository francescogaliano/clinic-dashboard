---
title: "Procedura per le richieste sui diritti (artt. 15-22 GDPR)"
subtitle: "Quadro Clinico · QD-L06 · versione 0.1"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-L06 | 0.1 | 2026-12-19 | Bozza da rivedere con un legale |


| Diritto | Dall'app, subito | Per richiesta a supporto@quadroclinico.it |
|---|---|---|
| Accesso e copia (15, 20) | «Scarica i dati» (esportazione completa, `apps/api/src/esporta.ts`) | entro un mese, prorogabile di due con motivazione |
| Rettifica (16) | si modifica ogni dato dalla scheda | sì |
| Cancellazione (17) | eliminazione della scheda (conferma di un secondo delegato o della persona, 7 giorni per fermarla); la persona seguita può cancellare da sé con il codice alla sua email (`/cancella-i-miei-dati`) | sì |
| Limitazione (18) | sospensione della scheda (tutte le rotte rispondono 423) | sì |
| Opposizione (21) | — | sì, per i trattamenti su legittimo interesse |
| Sapere chi ha visto | «Chi ha visto la scheda» (registro, 24 mesi) | sì |
| Revoca del consenso (7.3) | dall'app; per la trascrizione con AI dalla pagina di lettura | modulo C (QD-L03) |

## Come si risponde
1. Si registra la richiesta (data, chi, cosa) nella casella del supporto.
2. Si verifica l'identità: account, codice all'email o documento. Mai dati sanitari per email.
3. Se servono dati che il titolare non vede per lavoro ordinario, l'accesso segue QD-L08 e si annota.
4. Si risponde entro un mese da quando la richiesta arriva; se serve più tempo (al massimo altri due mesi), lo si dice entro il primo mese con il motivo. Anche un rifiuto si motiva, indicando il reclamo al Garante e il ricorso al giudice. Gratis, salvo richieste manifestamente infondate o eccessive.
5. Dopo una rettifica, una cancellazione o una limitazione si avvisano i destinatari a cui i dati erano stati comunicati (art. 19), se ce ne sono.
6. Chi chiede per un'altra persona dimostra il titolo: nomina, responsabilità genitoriale o delega scritta. Per una persona morta vale l'art. 2-terdecies del Codice privacy.
7. Reclamo: Garante per la protezione dei dati personali, www.garanteprivacy.it.
