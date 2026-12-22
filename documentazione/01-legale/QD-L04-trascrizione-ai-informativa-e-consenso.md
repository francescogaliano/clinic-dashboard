---
title: "Trascrizione con l'intelligenza artificiale: informativa e consenso"
subtitle: "Quadro Clinico · QD-L04 · versione beta-2026-12"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-L04 | beta-2026-12 | 2026-12-19 | In uso: solo per l'amministratore, consenso ai_estrazione |


## A cosa serve questo documento
Raccoglie in un posto solo cosa promettiamo sulla trascrizione con l'intelligenza artificiale, come si dà e si toglie il consenso
e dove lo fa il codice. Il testo che vale per gli utenti è la sezione «La trascrizione con l'intelligenza artificiale» dell'informativa
(QD-L02); quello per la persona seguita è in QD-L03. Qui ci sono anche la scheda tecnica (QD-A01) e i controlli (QD-A02).

## Stato
- Attiva solo per l'amministratore (titolare), in produzione dal 18/12/2026, sui documenti di un familiare che ha dato il consenso separato.
- Per gli altri utenti l'app mostra «arriva con Quadro Pro» e non manda niente.

## Il consenso
| Cosa | Come |
|---|---|
| Chi lo dà | la persona seguita o il suo rappresentante legale; nella prova, lo registra chi la segue dichiarando di averlo raccolto |
| Separato | sì: tipo `ai_estrazione`, distinto da quello per l'archivio (`dati_salute`) |
| Versione del testo | `beta-2026-12` (`VERSIONI_DOCUMENTI.ai_estrazione`) |
| Senza consenso | il server rifiuta la chiamata (HTTP 403) e non manda niente |
| Revoca | in ogni momento dalla pagina di lettura («Togli il permesso»): da lì nessuna chiamata parte più |
| Prova | riga in `consensi` (chi, quando, versione, metodo, nota) |

## Cosa promettiamo e dove è nel codice
| Promessa | Codice | Prova automatica |
|---|---|---|
| Senza consenso non parte niente | `apps/api/src/letturaai.ts` (`consensoAi`) | `apps/api/test/letturaai.test.ts` |
| Dal testo si tolgono nome, cognome, codice fiscale, data di nascita | `pseudonimizzaPersona` in `letturaai.ts` | stesso test (il testo inviato non li contiene) |
| Nelle scansioni si coprono le righe con il nome e il codice fiscale, quando la lettura nel telefono le riconosce | `pagineCoperte` in `apps/web/src/lettura/LetturaAi.tsx` | — (da aggiungere) |
| Conservazione a zero controllata prima di chiamare, in tutte le Region del profilo UE | `conservazioneZero` in `letturaai.ts` | — (da aggiungere) |
| Ogni chiamata registrata senza contenuto | tabella `chiamate_ai` | stesso test |
| Niente si salva senza conferma | la lettura apre il percorso guidato; si salva solo alla fine | `apps/api/test/racconto.test.ts` |
| Trascrive soltanto, nessun giudizio | istruzioni in `apps/api/src/strutturaai.ts` | — |
| Il risultato si controlla col foglio | `controlla()` in `strutturaai.ts` (codici fiscali e segnaposto tolti, NRE, date, numeri e firmatario ritrovati) | `letturaai.test.ts` |

## Da sistemare prima di aprirla agli utenti
1. Testo dell'informativa: dire che nelle foto le righe con nome e codice fiscale si coprono quando vengono riconosciute (oggi dice che possono restare leggibili: è prudente e resta vero).
2. Consenso raccolto dalla persona stessa (oggi lo registra chi la segue): con il codice alla sua email, come per il consenso all'archivio.
3. Valutazione AI Act (QD-R03 §2) vista da un legale.
4. Far leggere alla persona un testo apposito, breve, prima del permesso per l'AI: chi lo registra per lei deve poterlo dimostrare (art. 7.1 GDPR).
