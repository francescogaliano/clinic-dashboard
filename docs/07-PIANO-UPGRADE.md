# Upgrade di architettura — decisioni e piano

Avviato il 15 ottobre 2026. Integra 01–06.

## Decisione
- **Cloudflare, piano gratuito**: Pages (app), Workers (API), D1 in giurisdizione UE (database relazionale), R2 in UE (file), Cloudflare Access (login per la famiglia), GitHub Actions (CI/CD).
- Scartati: Firebase (database a documenti, inadatto a un modello fatto di relazioni); Supabase Pro e GCP (a pagamento; Supabase gratuito va in pausa e non fa backup).
- Gemini: va verificato che la chiave sia a pagamento (il piano gratuito può usare i contenuti); altrimenti niente dati identificativi.

## Regole di portabilità (non negoziabili)
1. **SQL standard**, compatibile SQLite (D1) e Postgres. Niente funzioni di un solo dialetto; i timestamp li scrive l'API.
2. **I file non si puntano mai con un URL del fornitore.** Ogni allegato ha una chiave logica `persone/<persona>/allegati/<id>.<ext>` e un'impronta SHA-256. L'URL lo genera l'API al momento. Migrare = copiare i file con le stesse chiavi; il database non cambia. `drive_url` resta solo come storico.
3. **L'app parla solo con la propria API** (`/api/...`), mai direttamente con D1 o R2. Cambiare fornitore = riscrivere lo strato dati dell'API, non l'app.
4. **Il login è un'identità (email) che arriva all'API**, non logica sparsa nell'app. Cambiare sistema di login = cambiare un punto solo.
5. **Gli id esistenti si conservano.** I parametri ricevono un id stabile (`an_…`), il nome resta unico.

## Repository
```
app/quadro-clinico-v11.html     l'app (cambia solo lo strato AS di sincronizzazione)
api/src/mappa.js                DB dell'app <-> righe delle tabelle (unico punto che conosce entrambe le forme)
db/migrations/0001_schema.sql   schema v1: 25 tabelle, vincoli dalle lezioni del 03
scripts/prova-andata-ritorno.mjs  dati veri -> SQLite con vincoli -> DB: deve dare 0 differenze
scripts/prova-vincoli.mjs       10 errori storici che il database deve rifiutare
legacy/                         Apps Script attuale, per il periodo di transizione
docs/                           02, 03, 04
```

## Stato al 15 ottobre 2026
- Schema v1 scritto e caricato in SQLite con chiavi esterne attive.
- Andata e ritorno sui dati reali (export 10/09 migrato a v17): **0 differenze**, a parte l'id aggiunto ai 168 parametri. Righe: 168 parametri, 93 misure, 7 eventi, 7 impegni, 9 allegati, 42 pannelli (269 righe), 4 farmaci, 10 condizioni, 4 medici.
- Integrità dei dati reali: nessun riferimento orfano, nessun nome duplicato, nessun impegno con data ed entro insieme.
- Vincoli: tutti e 10 i casi storici rifiutati dal database.

## Fasi
1. ✅ Schema + traduzione + prove (fatto, in locale)
2. API su Worker: `GET /api/persone`, `GET /api/persona/:id` (tutto il DB), `PUT /api/persona/:id` (salva le differenze, in un unico batch atomico), `POST/GET /api/allegati`, `POST /api/gemini`. Prove in locale con wrangler, senza account.
3. Nell'app: sostituire `AS._post`/`load`/`save`/`list` con chiamate all'API. Nessuna altra funzione toccata.
4. CI/CD: a ogni PR sintassi + regressione Playwright sulle 7 schede + andata-ritorno + vincoli; al merge su main migrazioni D1 + deploy Pages/Worker.
5. Migrazione dati: export fresco dall'app -> import -> verifica conteggi. I 9 allegati Drive: funzione Apps Script che li legge per ID e li carica sull'API con l'impronta.
6. Periodo in parallelo (1–2 settimane) con Apps Script in sola lettura, poi spegnimento.

## Cosa serve da Francesco
- Account Cloudflare (gratuito) e account GitHub con un repo privato vuoto, da collegare alla sessione.
- L'HTML se modificato dopo il 9 ottobre, e un export JSON fresco dall'app.
- Le email dei familiari che devono accedere.
- Verifica del tipo di chiave Gemini (gratuita o a pagamento).
