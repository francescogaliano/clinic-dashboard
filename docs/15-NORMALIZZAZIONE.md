# Normalizzazione delle denominazioni: tappa 1 (13 dicembre 2026)

Motore locale, sperimentale, **dietro feature flag**: l'app non lo usa. Il percorso in uso resta
`packages/shared/src/risolvi.ts`. Codice in `packages/shared/src/normalizzazione/`, banco di prova in
`packages/shared/bench/`, prove in `apps/api/test/normalizzazione.test.ts`.

## Decisioni di Francesco (13 dicembre)
- Fuzzy ed embedding **solo come suggerimenti**: il nome identico resta automatico; il nome simile diventa
  una proposta da confermare (SUGGESTED_MATCH). Mai sopra un'incompatibilità esplicita.
- Anche l'**estrazione** dei valori dai referti, letta come elaborazione nel browser (testo dei PDF, OCR locale),
  senza API AI esterne.
- **A tappe:** 1) dizionario, regole, fuzzy, dataset e benchmark A/B; 2) embedding e benchmark C; 3) estrazione
  e deduplicazione; 4) mockup della revisione, poi dev.

## Cosa c'è
- **Dizionario versionato** (`dizionario.ts`, versione `2026.12.13-1`): 84 voci, 511 nomi. Parte dal catalogo
  (66 voci, id invariati) e aggiunge nomi inglesi, sigle, categoria, campione, proprietà (grandezza), termini
  discriminanti ed esclusioni esplicite. Dieci voci nuove servono a tenere distinti i parametri vicini: creatinina
  urinaria, bilirubina indiretta, T3 e T4 totali, PSA libero, colesterolo non-HDL, glicemia post-prandiale, BUN,
  microalbuminuria, proteine urinarie. I loro LOINC sono stati letti uno per uno su loinc.org; quelli del catalogo
  restano marcati «catalogo».
- **Licenze:** LOINC è gratuito anche per uso commerciale, con la nota di copyright (è in testa al dizionario).
  UCUM ha una licenza gratuita e revocabile; qui non c'è la tabella UCUM, solo le nostre grafie delle unità.
  La tabella LOINC completa (e la variante italiana) richiede un account: non è incorporata.
- **Normalizzazione** (`testo.ts`): Unicode, maiuscole, accenti, spazi e punteggiatura; codici interni del
  laboratorio, asterischi delle note, sigle puntate (V.C.M.). Prefissi di sistema (S-, P-, U-, dU-, fS-) e sezione del
  referto diventano il **campione**. HDL/LDL/non-HDL, diretta/indiretta, libero (FT3, fPSA), %/#, post-prandiale
  diventano **tratti** e non si perdono. I metodi (calcolato, Friedewald, enzimatico...) si annotano.
- **Motore** (`motore.ts`), quattro stati: EXACT_MATCH, SUGGESTED_MATCH, AMBIGUOUS, UNKNOWN. In ordine:
  LOINC, nome identico, stesse parole in altro ordine, stesse lettere a meno degli spazi, nome composto
  («Emoglobina (Hb)», «AST/GOT»). Poi, se attiva, la somiglianza (Damerau-Levenshtein con le confusioni
  tipiche dell'OCR a costo ridotto). Ogni candidato passa la validazione: campione, grandezza dell'unità, tratti.
  Sigle corte e parole con cifre non si avvicinano mai (T3/T4, HDL/LDL, CA 19-9/Ca). Il motore semantico della
  tappa 2 si aggancia come fornitore di candidati (`Opzioni.semantico`) e passa la stessa validazione.

## Benchmark (validazione: forme mai viste durante la taratura)
Dataset sintetico: 1.847 casi (sviluppo 1.034, validazione 813). Forme scritte a parte dal dizionario, divise a metà;
varianti di maiuscole, prefissi, codici, note ed errori di OCR; 58 parametri assenti dal dizionario; casi ambigui; contesto.
Soglie di B tarate solo sullo sviluppo: somiglianza ≥ 0,81, margine 0.

| | precisione | recall | accorpamenti automatici sbagliati | suggerimenti sbagliati | mancati | astensione corretta | top-3 | ms/nome |
|---|---|---|---|---|---|---|---|---|
| A sviluppo | 1,000 | 0,867 | 0 | 0 | 129 | 100% | 0,867 | 0,03 |
| **A validazione** | **1,000** | **0,767** | **0** | **0** | 174 | 100% | 0,767 | 0,03 |
| B sviluppo | 1,000 | 0,976 | 0 | 0 | 23 | 100% | 0,976 | 0,08 |
| **B validazione** | **1,000** | **0,854** | **0** | **0** | 109 | 100% | 0,854 | 0,6 |

Dimensione: dizionario 30 KB, modulo intero 29 KB minimizzato (10 KB compresso). Nessun modello da scaricare;
funziona offline e nel browser (TypeScript puro). Un referto di 40 righe: sotto i 25 ms.

## Cosa dicono i numeri
- **Zero errori in entrambe le configurazioni:** quando il motore non è sicuro, si astiene. I 109 mancati di B
  finiscono tutti fra i parametri «nuovi» o fra quelli da decidere, nessuno nel parametro sbagliato.
- **Il fuzzy rende**: +9 punti di recall in validazione, tutti sugli errori di OCR (da 4/95 a 69/95); sulle forme scritte bene non cambia niente.
- **Il limite vero è il vocabolario.** Il distacco fra sviluppo (0,976) e validazione (0,854) viene da sigle che il
  dizionario non ha (NEU%, LYM#, CREA, Mg, LD, FERR, VFG stimata, 25(OH)D). Sono abbreviazioni, il caso in cui gli
  embedding vanno peggio: la tappa 2 lo misurerà, ma la leva più forte sembra far crescere il dizionario e
  ricordare le conferme dell'utente come sinonimi personali (esistono già: `alias_analiti`).
- **Dataset sintetico:** misura le regole, non la varietà dei laboratori veri. Va affiancato da denominazioni vere
  raccolte con consenso (solo i nomi, senza valori).

## Come si rifà
```
npx tsx packages/shared/bench/genera-dataset.ts   # rigenera i due dataset (semi fissi)
npx tsx packages/shared/bench/benchmark.ts        # tara B sullo sviluppo, misura, scrive bench/risultati.json
```
