# Decisioni, errori e perché — la memoria del progetto

**Questo è il file più importante dell'archivio.** Il codice si rilegge; il
*ragionamento* che c'è dietro no. Qui ci sono le decisioni prese, le soluzioni
rifiutate e il motivo per cui sono state rifiutate — cioè tutto quello che serve a
non rifare gli stessi errori.

---

## PARTE I — I principi, nati dagli errori

### 1. Non si tronca MAI un dato per farlo stare da qualche parte

Il salvataggio cloud scriveva nelle celle di Google Sheets, che hanno un limite di
**50.000 caratteri**. Con l'archivio cresciuto, il salvataggio ha iniziato a
fallire. La prima proposta è stata troncare il campo `testo` dei referti a 3.000
caratteri.

**Rifiutata senza mezzi termini:**
> «NO! NON DEVI TRONCARE NULLA! SE NO STAI SPOSTANDO IL PROBLEMA IN AVANTI! quindi:
> o trovi una soluzione diversa, oppure dimmi se dobbiamo pensare ad altri strumenti
> di storaging più avanzati»

**Soluzione giusta:** cambiare il contenitore. Lo storage è passato da celle di
Sheets a **file JSON su Google Drive**, senza alcun limite pratico.

**Il principio, generalizzato:** quando un dato non ci sta, il contenitore è
sbagliato. Troncare, abbreviare, "tanto chi se ne accorge" — sono tutti modi di
rimandare il problema a quando farà più male.

---

### 2. Un campo che risponde a due domande diverse è un errore di modello

Si ripresenta continuamente. Tre casi, tutti risolti allo stesso modo: **separando**.

**a) `scadenza.data`** significava sia «appuntamento preso il giorno X» sia «da fare
verso X». Chi scriveva la scadenza indicativa se la ritrovava fra gli appuntamenti
confermati; chi lasciava vuoto perdeva del tutto il *quando*.
→ Separati in **`data`** (preso) ed **`entro`** (finestra), con scelta esplicita nel
form e due pulsanti per passare dall'uno all'altro.

**b) `scadenza.porta`** («cosa portare») veniva riempito dall'estrazione Gemini con
la *motivazione* del controllo: *«da portare: Consigliata tra circa 6-8 mesi al fine
di monitorare…»*. Documenti e motivi nello stesso campo.
→ Separati in **`porta`** (documenti) e **`note`** (motivo), sia nel modello sia
nello schema chiesto a Gemini. Migrazione conservativa sui dati già importati:
6 voci su 7 spostate, lasciando intatto l'unico vero elenco di documenti.

**c) L'«area»** rispondeva sia a *dove* sta il problema (cuore, mente, occhi) sia a
*perché* si fa una prestazione (per ottenere un certificato).
→ Etichetta `gruppo: corpo | trasversale`, **senza aggiungere un livello di
gerarchia**. Separa solo negli elenchi.

**Come riconoscerlo:** se per spiegare un campo devi usare «oppure», il campo sta
facendo due lavori.

---

### 3. Validare *prima* di scrivere, non dopo

Il form delle medicine permetteva di aggiungere più variazioni di dose. Nel form
della visita, tutte le righe prendevano la data della visita, e la chiave di
deduplica `fontId + dal` le faceva sovrascrivere a vicenda: **tre righe inserite,
una sopravvissuta**. Silenziosamente.

**Regola adottata:** il salvataggio controlla *prima di toccare il database*. Se
qualcosa non va, evidenzia in rosso le righe colpevoli, spiega cosa c'è che non va,
e **non scrive niente**. Mai «salva il salvabile».

Vale anche per: nomi di parametro duplicati, variazioni di dose senza data,
variazioni con date in collisione.

---

### 4. Una funzionalità che migliora una cosa può romperne un'altra che funzionava per caso

Il riquadro «Da fare» mostrava gli impegni entro 21 giorni e, **se non ce n'era
nessuno**, ne mostrava comunque tre. Poiché nessun impegno «da programmare» aveva un
*quando*, il filtro non ne prendeva mai nessuno e **scattava sempre il ripiego**.

Aggiungendo la finestra `entro`, un impegno ha iniziato a rientrare nei 21 giorni →
il ripiego non è più scattato → **tutti gli altri sono spariti dal riquadro**.

> «scusa perchè mi sono spariti i "da fare" che avevo?»

**Lezione:** quando aggiungi un dato nuovo a un insieme, controlla ogni filtro che
su quell'insieme lavora. Un ripiego *tutto-o-niente* è fragile: va trasformato in un
*completamento* («se ne hai meno di tre, aggiungi i successivi»).

---

### 5. Il modello mentale dell'utente batte l'eleganza del codice

Esempi concreti di cose rifiutate perché tecnicamente sensate ma mentalmente sbagliate:

- **«Separa per unità»** per i parametri con unità miste → rifiutato:
  «fa in modo che ci siano 2 misure per lo stesso parametro e questo non li rende
  confrontabili e non va bene». Sostituito con `_unificaUM`, che **converte** invece
  di sdoppiare.
- **Il certificato sportivo come impegno in agenda** → rifiutato:
  «non mi piace come mi hai consigliato di gestire il certificato». Aveva ragione:
  un certificato **esiste già**, non è una cosa da fare. Diventato `validoFino` sugli
  allegati + sezione «Documenti con scadenza».
- **Un bordino colorato di 3px** per le aree → rifiutato:
  «che merda la parte dei colori che hai messo, non è mica fatta bene come le aree».
  Rifatto con la **fascia piena a tutta altezza** (`.evbox` + `.evbox-band`), identica
  a quella delle aree in Impostazioni.

**Regola:** quando l'utente dice che una cosa «non si capisce», il problema non è
che non ha capito. È che il modello esposto non corrisponde a come pensa il dominio.

---

## PARTE II — Scoperte tecniche costate fatica

### 6. Apps Script: il soffitto dei 18 secondi

**Misurato, non supposto.** Il browser non riceve le risposte di Apps Script che
arrivano dopo circa 18 secondi: il redirect verso `script.googleusercontent.com`
restituisce 404. Verificato sia con XHR sia con `fetch`. Con `curl` funziona.

→ Da qui tutto il **pattern dei lavori asincroni**: `avviaLavoro` accoda e crea un
trigger temporale, il client interroga `statoLavoro` con backoff.

Corollari appresi:
- `e.triggerUid` **non è affidabile**: i lavori restavano `in_corso` per sempre.
  Sostituito con una coda in Script Properties protetta da `LockService`.
- `deleteTrigger` va chiamato sul trigger **ritrovato in `getProjectTriggers()`**,
  non sull'oggetto restituito da `create()`: altrimenti «Unexpected error».
- `avviaLavoro` andava in timeout perché *prima di rispondere* faceva pulizia su
  Drive. Spostato su `CacheService`: **zero chiamate a Drive nel percorso della
  richiesta**.
- Le chiamate a Gemini che sembravano fallite **avevano comunque consumato quota**
  lato server.

### 7. Latenza Drive, misurata

`getAll` a freddo: **28,6 s**. Dopo la cache dell'ID file: **1,2 s**. La differenza
è quasi tutta nel *ritrovare* il file, non nel leggerlo. Da qui la cache dell'ID
nelle Script Properties.

### 8. Il modello Gemini è centralizzato apposta

`const GEMINI_MODEL = 'gemini-3.6-flash';`
Un tentativo di «prudenza» abbassandolo a `gemini-2.5-flash` ha rotto tutto: Google
lo aveva deprecato. Non toccare senza verificare la disponibilità.

---

## PARTE III — Gli incidenti, e cosa hanno insegnato

### 9. Il file azzerato (il più grave)

Uno script Python modificava l'HTML così:
```python
io.open(path, 'w', encoding='utf-8').write(contenuto)   # ← NO
```
`open(...,'w')` **tronca il file a zero byte prima di scrivere**. Il contenuto
conteneva surrogati Unicode non codificabili, la scrittura è fallita — e il file era
già vuoto. **572 KB persi.**

**Recupero:** la pagina era ancora aperta nel browser. `document.documentElement.outerHTML`
conteneva tutto; scaricato via Blob, ripulito del contenuto renderizzato dentro
`#app`, e riapplicate a mano le ultime due modifiche.

**Regola definitiva:** scrivi su un file temporaneo, verifica che la codifica sia
riuscita, **poi** copia sul file vero.
```python
io.open(tmp,'w',encoding='utf-8').write(s)
io.open(dst,'w',encoding='utf-8').write(io.open(tmp,encoding='utf-8').read())
```

### 10. Il byte NUL

Una stringa scritta come `'\u0000null'` è diventata un **NUL reale** nel file, e
Apps Script rispondeva «Unexpected end of input line: 100» — un errore che non
indica niente di utile. Sostituito con un sentinella leggibile: `_KV_ASSENTE = '@@assente@@'`.
Da allora la verifica include la **scansione dei caratteri di controllo**.

### 11. Il `catch` che cancellava tutto

```js
try { DB = migra(parsed) } catch(e) { DB = seme() }   // ← distruttivo
```
`migra()` girava *prima* che una costante fosse assegnata (TDZ). Il `TypeError`
veniva inghiottito dal `catch` e **93 misure sparivano**. Tutti e tre i `catch` di
questo tipo sono stati resi non distruttivi.

**Regola:** un `catch` che azzera lo stato è una bomba a orologeria. Il fallback di
un errore di lettura non può mai essere «ricomincia da zero».

### 12. Sostituzioni di massa

Un `data-edit` sostituito in blocco ha rerouted tre pulsanti «modifica» legittimi.
Un `\n` scritto male da Python ha rotto tre stringhe. Una funzione globale chiamata
`aree()` ha ombreggiato due variabili locali omonime → `aree.filter is not a function`
e un tab intero in errore (rinominata `areeOrd()`).

**Regola:** niente sostituzioni cieche. Ogni occorrenza va guardata nel suo contesto.
E prima di introdurre un nome globale, controlla che non sia già usato come locale.

### 13. Gli annidamenti che facevano sparire le cose

L'agenda annida i figli («gli esami servono per la visita») sotto il padre,
togliendoli dall'elenco principale. Ma disegnava **un solo livello**: in una catena
A → B → C, B veniva tolto per finire sotto C, e A — figlio di B — non lo disegnava
più nessuno. **«7 in programma», 6 card a schermo.** Due impegni che si puntavano a
vicenda sparivano entrambi.

**Soluzione:** l'annidamento è di un livello solo e **chi ha un padre non può farne
da padre**. Regge catene, cicli reciproci e autoriferimenti.

**Regola:** ogni volta che un elenco «sposta» elementi altrove, verifica che il
totale dichiarato corrisponda al totale disegnato. Se l'intestazione dice 7 e le
card sono 6, c'è un bug.

### 14. Il fuoco perso a ogni lettera

Le barre di ricerca chiamavano `render()` a ogni tasto, e `app.innerHTML = …`
distrugge il campo che ha il fuoco.
→ `render()` ora annota chi ha il fuoco e dov'è il cursore, e lo rimette.
Risolto una volta per tutte, non campo per campo.

### 15. Default innocui che corrompono i dati

Aggiungendo `aree: []` come default, il menu Area nel form impegno si è ritrovato
**senza opzione selezionata** → il browser sceglieva la prima della lista (Cuore) →
e il salvataggio **la scriveva davvero**. Bastava aprire un impegno e premere Salva
per classificarlo a caso.

**Regola:** un valore predefinito nuovo va verificato in ogni form che lo legge.
`x.aree ? x.aree[0] : 'default'` è sbagliato se `aree` può essere `[]`:
va scritto `(x.aree && x.aree[0]) || 'default'`.

---

## PARTE IV — Scelte di interfaccia che hanno retto

- **Fascia colorata piena a sinistra** (`.evbox` + `.evbox-band`, 6px, tutta altezza)
  + icona dell'area. Usata ovunque: Esami, Referti, Agenda, Cure, Panoramica.
  Quando l'area manca, ripiega sul colore del *tipo*.
- **Sola lettura di default.** Cliccare una cosa mostra il contenuto organizzato;
  solo «✏ modifica» apre l'editor. Era una richiesta esplicita.
- **Form a sezioni riquadrate** (`_sez`/`_sezFine`). I titoletti in maiuscoletto non
  bastavano: i campi restavano una lista piatta.
- **Dire sempre quanti su quanti.** «3 di 7» nel riquadro Da fare. Un elenco parziale
  che non dichiara di esserlo è una bugia.
- **Spiegare nel punto in cui serve**, non in una guida separata: la differenza fra i
  quattro tipi di parametro è scritta sotto il menu che li sceglie.
- **Ordinamento alfabetico italiano** ovunque (`alfa`), con `sensitivity:'base'` e
  `numeric:true`. Non ordinati: i menu di eventi (per data), le scale dei parametri
  (per gravità), gli enum fissi.

---

## PARTE V — Il tono

Francesco è diretto e, quando una cosa è sbagliata, lo dice senza giri di parole —
a volte a lettere maiuscole. **Non è aggressività: è precisione.** Le sue
contestazioni si sono rivelate corrette praticamente sempre, e due volte hanno fatto
emergere bug reali che non erano quelli che credeva.

Cosa funziona con lui:
- rispondere alla sostanza, non al tono
- dire cosa è stato **verificato** e come; se non è stato provato, dirlo
- ammettere un errore in una frase e passare oltre — senza scuse lunghe, senza
  autoflagellazione
- quando ha un sospetto tecnico sbagliato («sarà Drive?»), **controllarlo davvero**
  prima di escluderlo, e poi dire cosa si è trovato
