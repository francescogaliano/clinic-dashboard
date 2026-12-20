# Quadro Clinico · documentazione ufficiale

Cartella versionata, dentro il repository del prodotto, di tutti i documenti legali, tecnici, di rischio, dei fornitori e sull'AI di Quadro Clinico.
Titolare: Francesco Galiano · supporto@quadroclinico.it

> **Attenzione.** Le bozze sono state preparate dal titolare con l'aiuto di Claude (Anthropic), che non è un avvocato.
> Ogni documento in stato «Bozza da rivedere con un legale» va rivisto prima di essere usato come documento ufficiale.

## Come si legge
- Ogni documento ha un **codice stabile** e una tabella in testa con versione, data e stato.
- Le **versioni ufficiali** sono i tag `documentazione-vAAAA.MM.N`: per ognuna la Release di GitHub contiene tutti i PDF.
- Cosa cambia fra una versione e l'altra: `CHANGELOG.md`. Come si gestisce tutto: QD-O01.
- I documenti che nascono altrove (`docs/*.md`, `sito/termini.html`, `sito/privacy.html`) qui sono copie: `python3 documentazione/scripts/copie.py` le riallinea, e la pipeline lo fa prima di ogni PDF.

## Indice
| Codice | Documento | Versione | Stato |
|---|---|---|---|
| QD-L01 | [Termini d'uso](01-legale/QD-L01-termini-d-uso.md) | beta-2027-01 | Pubblicato su www.quadroclinico.it/termini; vale dal 2/1/2027 |
| QD-L02 | [Informativa privacy per chi usa l'app](01-legale/QD-L02-informativa-privacy-utenti.md) | beta-2026-12b | Pubblicato su www.quadroclinico.it/privacy |
| QD-L03 | [Informativa e moduli per la persona assistita (A consenso, B rappresentante legale, C revoca)](01-legale/QD-L03-informativa-e-moduli-persona-assistita.md) | assistito-beta-2026-12b | In uso nell'app (testo e versione nel codice, packages/shared/src/informativa.ts) |
| QD-L04 | [Trascrizione con l'intelligenza artificiale: informativa e consenso](01-legale/QD-L04-trascrizione-ai-informativa-e-consenso.md) | beta-2026-12 | In uso: solo per l'amministratore, consenso ai_estrazione |
| QD-L05 | [Registro delle attività di trattamento (art. 30 GDPR)](01-legale/QD-L05-registro-dei-trattamenti.md) | 0.1 | Bozza da rivedere con un legale |
| QD-L06 | [Procedura per le richieste sui diritti (artt. 15-22 GDPR)](01-legale/QD-L06-procedura-diritti-degli-interessati.md) | 0.1 | Bozza da rivedere con un legale |
| QD-L07 | [Politica di conservazione e cancellazione](01-legale/QD-L07-politica-di-conservazione.md) | 0.1 | Bozza da rivedere con un legale |
| QD-L08 | [Accessi amministrativi ai dati e gestione delle violazioni (72 ore)](01-legale/QD-L08-accessi-amministrativi-e-violazioni.md) | 1.0 | In vigore (copia di docs/ACCESSI-AMMINISTRATIVI.md) |
| QD-L09 | [Modello di accordo sul trattamento (art. 28) per clienti aziendali](01-legale/QD-L09-modello-accordo-responsabile-b2b.md) | 0.1 | Schema da far scrivere a un legale; non usare così |
| QD-L10 | [Cookie e memoria del browser](01-legale/QD-L10-cookie-e-memoria-del-browser.md) | beta-2026-12b | Come pubblicato in QD-L02 |
| QD-T01 | [Architettura del sistema](02-tecnico/QD-T01-architettura.md) | 1.0 | In vigore |
| QD-T02 | [Sicurezza informatica: misure tecniche e organizzative (art. 32 GDPR)](02-tecnico/QD-T02-sicurezza-informatica.md) | 0.1 | Bozza da rivedere con un legale |
| QD-T03 | [Copie di sicurezza e ripristino (RPO, RTO, prove)](02-tecnico/QD-T03-copie-e-ripristino.md) | 1.0 | In vigore |
| QD-T04 | [Flussi dei dati](02-tecnico/QD-T04-flussi-dei-dati.md) | 0.1 | Bozza da rivedere con un legale |
| QD-T05 | [Matrice: ogni promessa dei testi, il codice che la mantiene, la prova](02-tecnico/QD-T05-promesse-e-prove.md) | 1.0 | In vigore |
| QD-T06 | [Sviluppo sicuro e rilascio](02-tecnico/QD-T06-sviluppo-sicuro-e-rilascio.md) | 1.0 | In vigore |
| QD-T07 | [Prove di sicurezza: metodo e registro](02-tecnico/QD-T07-prove-di-sicurezza.md) | 1.0 | In vigore |
| QD-T07-PS-2026-01 | [Prova di sicurezza PS-2026-01 (20/12/2026)](02-tecnico/QD-T07-PS-2026-01.md) | — | Approvazione del titolare |
| QD-R01 | [Valutazione d'impatto sulla protezione dei dati (DPIA)](03-rischio/QD-R01-valutazione-d-impatto-dpia.md) | 1.0 | Bozza da rivedere con un legale |
| QD-R02 | [Registro dei rischi](03-rischio/QD-R02-registro-dei-rischi.md) | 0.1 | Bozza da rivedere con un legale |
| QD-R03 | [Posizionamento regolatorio: dispositivi medici (MDR) e AI Act](03-rischio/QD-R03-posizionamento-regolatorio.md) | 0.1 | Bozza da rivedere con un legale |
| QD-F01 | [Fornitori e sub-responsabili del trattamento](04-fornitori/QD-F01-elenco-sub-responsabili.md) | 0.1 | Verificato il 19/12/2026; documenti dei fornitori da scaricare in allegati/fornitori |
| QD-A01 | [Scheda del sistema di AI: trascrizione dei documenti](05-ai/QD-A01-scheda-del-sistema-ai.md) | 0.1 | Bozza da rivedere con un legale |
| QD-A02 | [Controlli e valutazione della trascrizione con AI](05-ai/QD-A02-controlli-e-valutazione.md) | 0.1 | Bozza da rivedere con un legale |
| QD-O01 | [Come si gestisce questa documentazione](06-operativo/QD-O01-gestione-delle-versioni-della-documentazione.md) | 1.0 | In vigore |
| QD-O02 | [Continuità operativa e persona chiave](06-operativo/QD-O02-continuita-e-persona-chiave.md) | 0.1 | Bozza da rivedere con un legale |
| QD-O03 | [Registro delle decisioni (con data e perché)](06-operativo/QD-O03-registro-delle-decisioni.md) | 1.0 | In vigore |
| QD-O04 | [Amministrazione del sistema e accesso di emergenza](06-operativo/QD-O04-amministrazione-e-accesso-di-emergenza.md) | 1.0 | In vigore |

## Cartelle
- `01-legale` testi per gli utenti, consensi, registro dei trattamenti, procedure GDPR
- `02-tecnico` architettura, sicurezza, copie, flussi dei dati, sviluppo
- `03-rischio` DPIA, registro dei rischi, MDR e AI Act
- `04-fornitori` sub-responsabili e accordi; le copie dei documenti in `allegati/fornitori`
- `05-ai` scheda e controlli della trascrizione con AI
- `06-operativo` gestione della documentazione, continuità, registro delle decisioni

## Da fare prima della revisione legale (2/1/2027)
1. Scaricare i documenti dei fornitori in `allegati/fornitori` (elenco nel README della cartella).
2. Far rivedere: QD-L01, L02, L03, L04, L05, R01, R03.
3. Chiudere le lacune di sicurezza S1 e S5 (QD-T02 §9) e le azioni medie del registro dei rischi (R4, R7, R8, R12).
