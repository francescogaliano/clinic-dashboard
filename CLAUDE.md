# Quadro — regole del progetto

Prodotto per chi segue la salute di un familiare: archivio di referti, esami, medicine,
appuntamenti e storia clinica. Nome tecnico `quadro`; il nome commerciale non è ancora deciso.
Si lavora in italiano: codice, commenti, messaggi di commit e comunicazione con Francesco.

## Architettura
- Monorepo npm: `apps/api` (Hono su Cloudflare Workers), `apps/web` (React + Vite), `packages/shared`
  (contratti Zod condivisi), `packages/import-legacy` (ponte dal vecchio formato JSON dell'app).
- Un Worker per ambiente (`quadro-dev`, `quadro-staging`, `quadro-prod`) serve app e `/api` sulla stessa origine.
- Dominio pubblico `app.quadroclinico.it`: DNS su Register.it, quindi si entra da un progetto Pages che fa
  da ponte verso il Worker (`apps/ponte`, vedi `infra/README.md`). Nel ponte non va mai messa logica.
- Sito di presentazione `www.quadroclinico.it`: pagine statiche in `sito/` (progetto Pages `quadro-sito`,
  workflow `sito.yml`). Nasce dai mockup del canvas con `scripts/sito-da-mockup.py`; niente servizi di terzi
  (caratteri ospitati nel sito), niente segnaposto in pubblico, informativa in fondo a `/privacy` e termini in `/termini`
  (pubblicati il 15/12/2026): ogni frase del sito deve dire il vero quanto i testi legali.
- Database D1 e file R2 in giurisdizione UE, uno per ambiente (vedi `infra/README.md`).
- Migrazioni in `db/migrations`, applicate dalla pipeline. Mai modificare una migrazione già applicata
  in dev/staging/prod: se ne aggiunge una nuova.
- `legacy/` contiene la vecchia app (HTML + Apps Script): è la specifica funzionale, non codice da estendere.

## Come si lavora
- Il codice arriva su Cloudflare **solo dalla pipeline GitHub** (`.github/workflows/ci.yml`).
  Push su `main` → test → migrazioni e deploy su dev → controllo `/api/salute`.
- Con il connettore Cloudflare si può ispezionare e correggere configurazione e risorse.
- **Produzione**: Claude puo' avviarla (`gh workflow run ci.yml --ref main -f produzione=true`) SOLO dopo
  una richiesta o un'approvazione esplicita di Francesco in quella conversazione, mai di sua iniziativa e mai
  per «completare» un altro compito. Prima dice cosa va in produzione (commit e migrazioni nuove), dopo
  controlla l'esito della pipeline e `/api/salute` di prod.
- Prima di ogni push: `npm run typecheck && npm test && npm run build`.
- Una prova che passa per il motivo sbagliato è peggio di nessuna prova: le prove sui vincoli
  contano solo errori di vincolo (`constraint failed`).
- Modifiche parziali: mai `.partial()` su uno schema con `.default()`. Zod applica i predefiniti anche ai
  campi non inviati e una modifica del solo titolo cancellerebbe il referto. Si separa una base senza
  predefiniti (per le modifiche) dallo schema di creazione (vedi `CampiEvento` in `packages/shared`).
- Riferimenti fra dati (origine, collegamenti, aree): il database controlla che esistano, l'API deve
  controllare che appartengano alla STESSA persona.
- Dopo una scrittura l'API restituisce cio' che e' stato SALVATO (riletto dal database), mai l'oggetto
  ricevuto: altrimenti un campo perso nel database non si vede nelle risposte ne' nei test.
- Ogni rotta nuova sotto `/api` e' protetta per definizione: `test/rotte.test.ts` verifica che tutte,
  tranne le pubbliche dichiarate, rispondano 401 senza accesso. Una rotta pubblica nuova va aggiunta
  esplicitamente a `PUBBLICHE` in quel test, con un motivo.
- Mappatura referto -> parametro: deterministica (LOINC, nome, sinonimo, a meno di maiuscole e spazi,
  poi catalogo di riferimento `packages/shared/src/catalogo.ts`); identita' = nome + grandezza; con piu'
  candidati non si sceglie. Fondere, separare e collegare al catalogo sono sempre decisioni dell'utente
  (la coda «Da sistemare» propone, non applica).
- Unita': conversione SOLO aritmetica fra unita' della stessa grandezza (`packages/shared/src/unita.ts`),
  solo in lettura, mostrando sempre anche il valore originale. Nel database la misura resta come stampata.
  Mai massa <-> moli, mEq <-> mmol, HbA1c % <-> mmol/mol: sono grandezze diverse.
- Il catalogo non contiene intervalli, soglie o giudizi (regola 5): solo nomi, LOINC, grandezza e unita'.

## Regole non negoziabili
1. **Mai dati sanitari reali fuori da produzione.** Niente export veri nel repo, nei test o in dev/staging:
   si usano `scripts/fixture-dimostrativa*.json` (profilo inventato).
2. **Claude non legge mai il contenuto di tabelle o file di `prod`.** Può vedere configurazione, log,
   stato e conteggi; mai righe con dati di persone.
3. **Portabilità.** SQL compatibile SQLite e Postgres; i file si puntano per chiave logica
   (`persone/<id>/allegati/<id>.<ext>`) con impronta SHA-256, mai per URL del fornitore.
4. **Le regole stanno nel database.** Ogni errore di modello noto diventa un vincolo (vedi `scripts/prova-vincoli.mjs`).
5. **Niente interpretazione clinica.** Il prodotto archivia e organizza; non giudica valori, non fa diagnosi,
   non allerta su soglie. È ciò che lo tiene fuori dal regolamento sui dispositivi medici (MDR).
6. **AI solo per trascrivere**, con consenso `ai_estrazione`, dati pseudonimizzati, fornitore UE senza
   conservazione né addestramento, conferma dell'utente prima di salvare, ogni chiamata in `chiamate_ai`.
7. **Segreti mai in chiaro**: né nel repo né nel database (solo impronte di token e codici).
8. **Si registrano anche le letture** (`registro_accessi`), mai contenuti clinici nei log.
9. **Nessun agente interroga prod.** Su `prod` Claude e ogni altro agente vedono solo configurazione, log, stato,
   `/api/salute` e conteggi (righe per tabella, oggetti per bucket, sigilli del registro). Nessuna query che restituisca
   righe, nessun download da R2, nessuna copia decifrata, neanche per aiutare: ogni accesso ai dati lo fa Francesco,
   per i motivi e con l'annotazione di `docs/ACCESSI-AMMINISTRATIVI.md`. Lo stesso vale per una violazione: l'agente
   aiuta a contenerla e a scrivere, non apre i dati.

## Documenti
- **`docs/ARCHITETTURA.md`** (com'è fatto il prodotto) e **`docs/DECISIONI.md`** (ogni scelta, con data e perché): si aggiornano nello stesso commit di ogni cambiamento di struttura o di scelta.
- `docs/DPIA.md` (valutazione d'impatto), `docs/RIPRISTINO.md` (copie di sicurezza e prova di ripristino), `docs/ACCESSI-AMMINISTRATIVI.md` (accessi ai dati e violazioni entro 72 ore).
- **`documentazione/`**: documentazione ufficiale con codici QD-… (indice in `documentazione/README.md`). Quando cambia un testo legale, un fornitore o una misura di sicurezza, si aggiorna il documento QD corrispondente e `documentazione/CHANGELOG.md` nello stesso commit.
- **Prove di sicurezza**: ogni prova si documenta con il modello fisso `documentazione/modelli/MODELLO-prova-di-sicurezza.md` (controlli S01–S20, mai su prod) in `documentazione/02-tecnico/QD-T07-PS-AAAA-NN.md`, e si aggiunge una riga al registro di QD-T07.
- `docs/02-MANUALE-TECNICO.md`, `docs/03-DECISIONI-E-PERCHE.md`, `docs/04-COME-LAVORARE.md`: la vecchia app.
- `docs/07-PIANO-UPGRADE.md`: il piano di ottobre (superato in parte dalla scelta di fare un prodotto).
