# Manuale tecnico — Quadro clinico

Stato al **9 ottobre 2026**. Versione database: **17**.

---

## 1. Forma del progetto

| | |
|---|---|
| **File principale** | `quadro-clinico-v11.html` · 572 KB · 231 funzioni |
| **Backend** | `clinic-appscript-v3.gs` · 53 KB · Google Apps Script |
| **Manifest** | `appsscript.json` · scope OAuth |
| **Tecnologia** | HTML + CSS + JavaScript vanilla ES5, tutto in una IIFE |
| **Dipendenze** | nessuna, a parte due font da Google Fonts |
| **Build** | nessuna. Si apre il file e funziona |
| **Persistenza** | `localStorage` (chiave `qc.db`) + Google Drive via Apps Script |

Perché un file solo: deve poter essere aperto da chiunque in famiglia, su qualsiasi
dispositivo, anche senza rete, anche fra dieci anni. Nessun deploy, nessun
`npm install`, nessuna scadenza.

---

## 2. I tre oggetti globali

```js
var DB = { … }   // i dati, persistiti su localStorage e cloud
var S  = { … }   // stato dell'interfaccia: tab attivo, filtri, modale aperto
var AS = { … }   // il livello di sincronizzazione cloud
```

`DB` si salva, `S` no, `AS` gestisce la rete.

### Flusso di salvataggio
```
salva()  →  lsSet('qc.db', JSON)        [subito, sincrono]
         →  AS.scheduleSave()            [debounce 3 secondi]
         →  AS.save()  →  Apps Script  →  Google Drive
```
**Il locale si scrive sempre per primo.** È la ragione per cui, se un salvataggio
cloud fallisce, la copia buona è quella sul dispositivo (vedi §7).

---

## 3. Il modello dati

```js
DB = {
  v: 17,                     // versione schema, usata dalle migrazioni
  profilo:     {…},          // anagrafica, medico curante, contatti d'emergenza
  aree:        [],           // i 14 distretti/aree
  analiti:     [],           // ★ i parametri misurabili (168 nel DB reale)
  pannelli:    [],           // modelli d'esame (gruppi di parametri)
  misure:      [],           // ★ i valori misurati (93 nel DB reale)
  eventi:      [],           // ★ referti, visite, imaging, terapie, note
  scadenze:    [],           // ★ impegni futuri: l'agenda
  farmaci:     [],           // ★ le medicine, con le loro fasi di dose
  problemi:    [],           // condizioni e diagnosi
  presidi:     [],           // apparecchi e ausili
  medici:      [],           // anagrafica dei professionisti
  monitoraggi: [],           // regole di allerta su soglia
  log:         {},           // registro delle dosi assunte
  alias:       {},           // sinonimi di parametri imparati dall'uso
  discipline:  {}            // discipline aggiunte a mano, per area
}
```

### 3.1 `analiti` — i parametri
```js
{ n:"Colesterolo LDL",        // ★ CHIAVE PRIMARIA: è il NOME, non un id
  comune:"Colesterolo cattivo",
  spiega:"…",                 // spiegazione in italiano corrente
  area:"cardio", disciplina:"Cardiologia",
  tipo:"numero",              // numero | punteggio | categoria | testo
  um:"mg/dL",
  min:null, max:100,          // intervallo; uno dei due può mancare
  cut:null,                   // soglia, solo per tipo "punteggio"
  dir:"basso",                // dentro | alto | basso  ("cosa è meglio")
  scala:[], maxScala:null, norma:0 }   // solo per tipo "categoria"
```

> ⚠️ **Un parametro è identificato dal nome.** Misure, pannelli e monitoraggi lo
> referenziano per stringa. Rinominare significa propagare ovunque; due omonimi
> rendono ambiguo tutto. Il salvataggio ora blocca i nomi duplicati.

**I quattro tipi**, cioè come viene giudicato un valore:
- `numero` → contro **min e max**. Se `min` è vuoto significa «fino a max».
- `punteggio` → contro **una sola soglia** `cut`, nella direzione data da `dir`.
- `categoria` → scala di parole ordinate per gravità; normale fino all'indice `norma`.
- `testo` → **mai giudicato**, si archivia e basta.

### 3.2 `misure` — i valori
```js
{ id, eventoId, data, analita:"Colesterolo LDL", spec:"",
  valore:112,        // numerico; null se l'esito è qualitativo
  testo:"",          // usato quando valore è null: "Negativo", "<0.1"
  um, min, max, lab }
```

### 3.3 `eventi` — referti e visite
```js
{ id, data, ora, tipo:"visita",   // visita|esame|imaging|terapia|nota
  tit, dove, chi, medicoId,        // medicoId = aggancio all'anagrafica medici
  testo, aree:[], disciplina, categoria, tipoPrestazione,
  allegati:[{id,label,nomeFile,driveUrl,validoFino}],
  file, driveUrl,                  // retaggio: primo allegato
  origineId,                       // ← l'evento che ha causato questo
  linkIds:[] }                     // collegamenti simmetrici a mano
```

### 3.4 `scadenze` — l'agenda
```js
{ id, tit, tipo, aree:[], disciplina,
  data:"",        // ★ appuntamento GIÀ PRESO. vuoto = non fissato
  entro:"",       // ★ finestra indicativa: "da fare verso…"
  ora, dove, chi, medicoId, note, porta, domande,
  allegati:[{…,validoFino}],
  fatto:false,
  eventoId:"",    // l'evento che l'ha soddisfatta
  origineId:"",   // la visita che l'ha prescritta
  perId:"" }      // ★ questo impegno PREPARA un altro impegno
```

> `data` e `entro` sono **mutuamente esclusivi**. Erano un campo solo, ed era
> l'errore di modello più grosso del progetto: vedi `03-DECISIONI-E-PERCHE.md` §2.

### 3.5 `farmaci` — le medicine
```js
{ id, n, pa, perche, dose, freq, orari:[], sett, nota,
  dal, fine, trattamento,          // trattamento = gruppo di cura
  aree:[], fontId,                 // fontId = la visita che l'ha prescritta
  conteggio:{q,data}, unita,
  sospeso:{data,motivo},           // chiusura DEFINITIVA della terapia
  fasi:[ { id, dal, dose, freq, fontId, nota,
           sospesa:false,          // pausa TEMPORANEA, non chiusura
           causa } ] }
```
`fasi` sono **scalini di dose**: ognuno vale **dalla sua data** fino al successivo.
Due scalini con la stessa data si sovrascrivono: il salvataggio ora lo impedisce.

### 3.6 `aree` — i distretti
```js
{ id:"cardio", n:"Cuore e Circolazione", colore:"#ef4444",
  gruppo:"corpo" }     // corpo | trasversale
```
14 aree: 12 distretti anatomici + 2 **trasversali**, che non sono parti del corpo ma
scopi — `certif` (Idoneità e Certificazioni) e `generale` (Salute Generale e
Prevenzione). Il campo `gruppo` serve **solo** a separarle negli elenchi: non è un
livello di gerarchia in più.

### 3.7 Il grafo causale
Il vero valore della dashboard. Collega gli eventi nel tempo:

```
evento.origineId    → l'evento che lo ha causato      (visita → esame prescritto)
scadenza.origineId  → la visita che lo ha prescritto
scadenza.eventoId   → l'evento che lo ha soddisfatto  (impegno → referto)
scadenza.perId      → l'impegno che questo prepara    (esami → visita)
farmaco.fontId      → la visita che lo ha prescritto
fase.fontId         → la visita che ha cambiato la dose
problema.fontId     → il referto dove è emerso
```
Da questi archi nascono la vista **Percorsi** e il blocco «catena» (`_catenaEvento`)
in fondo a ogni referto.

---

## 4. Funzioni che contano

### Dati e valutazione
| Funzione | Cosa fa |
|---|---|
| `migra(db)` | Normalizza il DB a ogni caricamento. **Le migrazioni una-tantum sono gated su `_vIn`**, altrimenti si riapplicano a ogni avvio e annullano le scelte dell'utente. |
| `seme()` / `_semedemo()` | DB vuoto / DB dimostrativo |
| `def(nome)` | Il parametro per nome, con fallback sicuro |
| `serie()` | Raggruppa le misure per parametro |
| `statoMisura(m)` | `'ok'` / `'out'` / `null`. Il cuore della valutazione |
| `mostra(m)` | Come si scrive un valore (gestisce gli esiti qualitativi) |
| `rangeTesto(min,max,um)` | «3–7» · «fino a 4» · «da 13 in su» |
| `_umNorm`, `_UM_CONV`, `_convDerivata`, `_unificaUM` | Unità: normalizzazione e conversione |
| `_mergeAnalita`, `_mergeAnalitaSilent`, `_apriFusioneAnaliti`, `_eseguiFusioneAnaliti` | Fusione di N parametri in uno |
| `_fondiEventi(masterId, srcIds)` | Fusione di N eventi, migra tutti i riferimenti |

### Interfaccia
| Funzione | Cosa fa |
|---|---|
| `render()` | Ridisegna tutto. **Conserva fuoco e cursore** (`_fuocoCorrente`/`_ripristinaFuoco`) |
| `vistaOggi` · `vistaStoria` · `vistaEsami` · `vistaValori` · `vistaCure` · `vistaImpegni` · `vistaDocumenti` · `vistaDati` | Le 7 schede + Impostazioni |
| `apri(kind,id,prefill)` | Apre un modale. `prefill` = oggetto finto, non ancora scritto |
| `disegnaModale()` | Costruisce il modale per `S.modale.kind` |
| `salvaModale(ancora)` | Lo salva. **Qui stanno quasi tutte le validazioni** |
| `_sez(tit,sub)` / `_sezFine()` | Sezioni a riquadro nei form |
| `alfa`, `alfaAn`, `alfaPan`, `areeOrd()` | Ordinamento alfabetico italiano |
| `quandoSc(s)` | `data || entro`: il «quando» effettivo di un impegno |
| `_statoValidita(fino)` / `_chipValidita(a)` | Scadenza dei documenti |

### Convenzioni di nomenclatura
- Prefisso `_` = funzione interna
- `vista*` = una scheda intera
- `opzioni*` = genera `<option>` per un menu
- `_sez*` = pezzi di form
- Variabili locali dentro gli handler spesso con `_` per non collidere

---

## 5. Il backend Apps Script

`clinic-appscript-v3.gs` espone un solo `doPost`, autenticato con `token`.

**Azioni:** `set`, `get`, `getAll`, `list`, `delete`, `uploadFile`,
`avviaLavoro`, `statoLavoro`, `extract`, `analyze`, `summarize`,
`analizzaParametri`, `analizzaPercorsi`.

### Storage
Non usa più le celle di Google Sheets (limite 50.000 caratteri per cella, che aveva
bloccato tutto). Usa **file JSON su Drive**, con:
- cache dell'ID file nelle Script Properties
- `CacheService` davanti a Drive
- `LockService` sulle scritture concorrenti

### Il pattern dei lavori lunghi
**Problema scoperto misurando:** il browser non riceve risposte da Apps Script che
arrivano dopo ~18 secondi — il redirect verso `script.googleusercontent.com`
risponde 404. Verificato con XHR e con fetch; `curl` invece funziona.

**Soluzione:** `avviaLavoro` mette il lavoro in coda e crea un trigger temporale;
il client interroga `statoLavoro` con backoff da 2 a 8 secondi, fino a 300.
La coda è una Script Property protetta da `LockService`: `e.triggerUid` si era
rivelato inaffidabile e i lavori restavano `in_corso` per sempre.

### Funzioni di test dentro lo .gs
`autorizza()`, `testKv()`, `testDrive()`, `testTrigger()`, `testLavoro()`,
`testLavoroEsito()`, `eseguiCodaAdesso()`, `rimuoviTriggerLavoro()`,
`svuotaCache()`, `testVelocita()`, `testParametri()`.

### Gemini
```js
const GEMINI_MODEL = 'gemini-3.6-flash';
```
> ⚠️ **Non abbassare il modello.** Un tentativo di passare a `gemini-2.5-flash` ha
> rotto tutto: quel modello è stato deprecato da Google. Il nome è centralizzato in
> questa costante apposta.

`_geminiChiama` ha retry su 429/503 e rispetta il «retry in N seconds» del server.

---

## 6. Valori di configurazione

| Dove | Cosa |
|---|---|
| `quadro-clinico-v11.html` riga 502 | `SCRIPT_URL` — URL del deployment |
| riga 503 | `SCRIPT_TOKEN` (nel file HTML) |
| riga 504 | `CLINIC_TOOL` = `clinic` |
| Apps Script → Script Properties | `GEMINI_KEY` ← **solo qui, mai altrove** |
| `appsscript.json` | scope: drive, spreadsheets.currentonly, script.external_request, script.scriptapp |

---

## 7. Protezioni contro la perdita di dati

Sono state aggiunte tutte dopo incidenti veri. Non rimuoverle.

1. **Il locale si scrive prima del cloud.** Sempre.
2. **Cloud vuoto** → chiede conferma prima di sostituire un archivio locale pieno.
3. **Cloud più povero del locale** → chiede conferma, con il dettaglio di quanti
   referti/valori/impegni mancano, e l'impostazione predefinita è *tenere il
   locale*. Serve quando un salvataggio fallisce a metà e la copia remota resta
   indietro di qualche voce.
4. **Modifiche locali non sincronizzate** → chiede cosa tenere.
5. **Errore di rete ≠ «non trovato»**: solo `not found` innesca il push dei dati
   locali. Qualunque altro errore non deve sovrascrivere niente.
6. **I `catch` non azzerano il DB.** C'era `catch(e){DB=seme()}`: un errore banale
   aveva cancellato 93 misure.
7. **Validazione prima della scrittura** in `salvaModale`: date mancanti o in
   collisione bloccano il salvataggio *prima* che qualcosa venga toccato.
