# Normalizzazione delle denominazioni: tappa 2, embedding locali (13 dicembre 2026)

Segue `15-NORMALIZZAZIONE.md`. Sempre dietro feature flag: l'app non usa niente di tutto questo.

## Cosa c'è
- **Motore semantico indipendente** (`packages/shared/src/normalizzazione/semantico.ts`, senza dipendenze):
  - l'indice del dizionario si precalcola durante la build: 511 nomi, vettori a 8 bit, 278 KB;
  - nel dispositivo si calcolano solo gli embedding dei nomi del referto, in un passaggio;
  - produce candidati ordinati e non decide nulla: validazione, astensione e i quattro stati restano in `motore.ts`;
  - se l'indice è di un'altra versione del dizionario, viene rifiutato.
- **Embedder** (`bench-semantico/embedder.mjs`): tokenizzatore di tokenizers.js, ONNX Runtime (Web nel browser, Node
  nelle prove), media dei token e normalizzazione. Uso diretto di ONNX Runtime, non della pipeline di Transformers.js:
  così i file arrivano come byte dalla stessa origine dell'app, senza download automatici dal Hub.
- **Banco** in `bench-semantico/`, fuori dai workspace: la pipeline e l'app non installano ONNX Runtime.
  `scarica-modelli.sh` prende i modelli e ne controlla l'impronta. `precalcola.ts` costruisce gli indici.
  `benchmark-c.ts` misura C e D, `browser.mjs` misura dentro Chrome.

## Modelli
| | multilingual-e5-small | paraphrase-multilingual-MiniLM-L12-v2 |
|---|---|---|
| Licenza | MIT | Apache-2.0 |
| File ONNX int8 (Xenova) | 118 MB | 118 MB |
| Parametri | 118 M (quasi tutti nella tabella del vocabolario da 250.000 parole) | 118 M |

Hugging Face non è raggiungibile da questo ambiente. I pesi sono stati presi da due pacchetti npm che li ripubblicano
senza modifiche, e il loro SHA-256 **coincide** con quello mostrato da Hugging Face per `onnx/model_quantized.onnx`
dei due repository Xenova. Per la produzione i file andrebbero comunque presi dalla fonte e serviti dall'app stessa.
Non esiste un'alternativa multilingue molto più leggera con la stessa qualità: il peso viene quasi tutto dal vocabolario.

## Benchmark (validazione)
Le soglie di ogni configurazione sono tarate solo sullo sviluppo.
| Configurazione | Recall | Precisione | Abbinamenti automatici sbagliati | Proposte sbagliate | Astensione corretta | Top-3 |
|---|---|---|---|---|---|---|
| A · regole | 0,767 | 1,000 | 0 | 0 | 100% | 0,767 |
| B · regole + fuzzy | 0,854 | 1,000 | 0 | 0 | 100% | 0,854 |
| **C · regole + e5** | **0,924** | 0,987 | 0 | **9** | 94% | 0,934 |
| C · regole + MiniLM | 0,856 | 0,992 | 0 | 5 | 100% | 0,874 |
| D · regole + fuzzy + e5 | 0,854 | 1,000 | 0 | 0 | 100% | 0,854 |
| D · regole + fuzzy + MiniLM | 0,862 | 1,000 | 0 | 0 | 100% | 0,866 |

- **C con e5** prende molte più forme mai viste: 155 su 162 contro 142 su 162. Ma 9 delle sue proposte sono
  sbagliate: «FERR» → Ferro (era Ferritina), «Aptoglobina» → Emoglobina, «Potassio urine 24 ore» → Proteine urinarie,
  «Creatniinuria» → Creatinina.
- **MiniLM** sbaglia in modo più pericoloso: «CREA» → Folati. Prima delle regole qui sotto proponeva anche
  «Vitamina A» → Vitamina D e «T4 libera» (con errore di OCR) → T4 totale.
- **D**: quando gli embedding si affiancano al fuzzy, la taratura alza la soglia fino a renderli quasi inutili (+0,8 punti con MiniLM, 0 con e5).
- **La lezione:** gli embedding aiutano proprio dove le parole sono diverse, ed è lì che confondono parametri vicini.
  Per e5 «HDL» e «LDL» sono più simili (0,978) di «Glicemia» e «Blood glucose» (0,889).

## Regole aggiunte in questa tappa (valgono per fuzzy e semantico)
Introdotte dopo aver visto gli errori di MiniLM: valgono come principi, ma i numeri di validazione non sono più del
tutto «ciechi».
- Un termine discriminante storpiato dall'OCR («libear», «dirctta») porta ad AMBIGUOUS: i candidati si mostrano,
  non si propone.
- Lettere singole e cifre non si avvicinano mai (Vitamina A/D, B6/B12, Proteina C/S).
- Una parola che cambia il significato («legato», «rapporto», «specifico», «ionizzato», «eritrocitari»...) deve comparire
  anche nel candidato.
Effetto su B: sviluppo da 0,976 a 0,974, validazione invariata.

## Misure nel browser (Chrome headless, un thread, file dalla stessa origine)
| | CPU | Caricamento modello | Referto di 40 righe | RAM in più |
|---|---|---|---|---|
| e5 | normale | 3,3 s | 0,7 s | ~780 MB |
| e5 | 4× più lenta (telefono medio) | 11,7 s | 1,5 s | ~880 MB |
| e5 | 6× (telefono economico) | 15,6 s | 2,5 s | ~650 MB |
| MiniLM | 4× | 11,7 s | 1,6 s | ~870 MB |
| Senza modello (solo A+B) | 4× | 0 | 0,1 s | ~70 MB |

- **Offline e rete:** in tutte le prove, nessuna richiesta fuori dall'origine dell'app. Con il modello assente il motore
  deterministico lavora da solo, senza errori.
- **Da scaricare in più:** modello 118 MB, ONNX Runtime 14,8 MB di wasm più circa 0,4 MB di JS, indice 0,3 MB.
  Il download (circa un minuto su 4G, stima) non è misurato: i file venivano dal disco.
- **Limiti delle misure:** il rallentamento simula la CPU, non la memoria di un telefono vero. 650–880 MB sono oltre il
  limite oltre cui Safari su iPhone tende a chiudere la pagina. Servirebbe una prova su dispositivi reali.

## Raccomandazione per i primi utenti
**B: regole + fuzzy, senza embedding.**
1. **Sicurezza:** zero abbinamenti automatici e zero proposte sbagliate. In una prova con famiglie e dati veri ogni
   proposta sbagliata è un rischio: chi conferma in fretta mette un valore nel parametro sbagliato.
2. **Costo:** e5 aggiunge 7 punti di recall al prezzo di 118 MB di download, circa 12 s di caricamento e quasi 900 MB di
   RAM su un telefono medio, cioè una pagina che rischia di chiudersi.
3. **Leva migliore:** i nomi mancati sono quasi tutti sigle (NEU%, CREA, LD, FERR, 25(OH)D). Si recuperano meglio:
   - facendo crescere il dizionario;
   - ricordando le conferme dell'utente come sinonimi della persona (`alias_analiti` esiste già): una sigla confermata
     una volta non si richiede più.
4. **Embedding da riconsiderare** solo come opzione facoltativa su computer, con e5, a una soglia più alta e dopo una
   prova su denominazioni vere.

## Come si rifà
```
cd bench-semantico && npm install && ./scarica-modelli.sh
npx tsx precalcola.ts      # indici in packages/shared/bench/indici/
npx tsx benchmark-c.ts     # C e D, scrive packages/shared/bench/risultati-semantico.json
node browser.mjs           # misure in Chrome, scrive packages/shared/bench/risultati-browser.json
```
