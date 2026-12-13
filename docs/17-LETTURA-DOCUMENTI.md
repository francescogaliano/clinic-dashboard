# Lettura dei documenti: tappa 3 (13 dicembre 2026)

Segue `15-NORMALIZZAZIONE.md` e `16-NORMALIZZAZIONE-TAPPA2.md`. Sperimentale, dietro feature flag: l'app non lo usa.

## Cosa ha chiesto Francesco
Lo strumento deve leggere **documenti diversi** e **formati diversi**. Da ognuno deve recuperare, secondo il tipo di
documento, tutto ciò che va mappato nell'app:
- valori di laboratorio;
- diagnosi;
- descrizioni;
- azioni e controlli;
- date;
- medico;
- struttura;
- il resto che il documento contiene.

Prima si va avanti, poi si valuta se basta.

## Come funziona (tutto nel browser, nessun servizio esterno)
```
file (PDF digitale, PDF scansionato, foto)
  └─ lettura          pdf.js (testo del PDF) · se il PDF non ha testo: pagina disegnata → tesseract.js (OCR, italiano)
      └─ righe        packages/shared/src/lettura/righe.ts   parole con posizione → righe e colonne, provenienza p1r12
          └─ estrai   packages/shared/src/lettura/estrai.ts  tipo, date con ruolo, struttura, disciplina, medico, paziente,
                       sezioni, valori, parametri vitali, diagnosi, terapie, controlli
              └─ bozza   lettura/proposte.ts   forme di creazione dell'API (evento, misure, diagnosi, medicine, impegni, medico)
              └─ doppi   lettura/duplicati.ts  documento identico / stesso contenuto / nuova versione; misure già presenti
```
Ogni proposta porta la riga da cui viene. Niente si salva senza conferma.

### Cosa si recupera, per tipo di documento
| Documento | Cosa diventa nell'app |
|---|---|
| Referto di laboratorio | evento «esame» con data del **prelievo**, struttura e medico che firma. Ogni riga diventa una misura: nome stampato, valore o esito, unità e intervallo stampato, parametro riconosciuto con i 4 stati. |
| Visita, consulenza, pronto soccorso | evento «visita». Diagnosi scritte dal medico, con la certezza come la scrive lui. Terapie (nome, dosaggio, posologia, durata, al bisogno). Controlli consigliati come impegni con finestra «entro». Parametri vitali dell'esame obiettivo (PA, FC, SpO2, peso). |
| Lettera di dimissione | come la visita. La data è quella di dimissione e il ricovero «dal… al…» resta nel testo. |
| Imaging (RX, ecografia, TAC…) | evento «imaging» con le conclusioni del radiologo. Se manca la sezione conclusioni, valgono le frasi positive del referto. |
| Tutti | data con il suo ruolo: prelievo, visita, esame, accesso, dimissione, stampa, **nascita esclusa**. Struttura, disciplina e area. Medico che firma (non il direttore in intestazione), collegato alla rubrica se c'è già. Nome del paziente, **solo per controllare** che il documento sia della persona giusta. Numero di accettazione, segno di rettifica, testo integrale nel referto. |

### Principi (regola 5)
- Si **trascrive** ciò che il medico ha scritto:
  - le frasi negative o normali («Non lesioni focali», «nei limiti», «seni costo-frenici liberi») non diventano diagnosi;
  - «sospetta», «probabile», «da confermare» danno certezza «da confermare».
- I segni di fuori intervallo del laboratorio (*, H, L) si scartano. L'intervallo stampato si trascrive.
- Da una scansione, una riga letta con poca sicurezza, un numero malformato o un'unità riparata vanno **controllati a
  occhio**: per un valore letto dall'OCR non c'è mai conferma automatica.

### Deduplicazione
- **Documento:**
  - stessa impronta del file → identico (reimportare non cambia niente);
  - stesso testo a meno della data di stampa → stesso contenuto;
  - stesso numero di accettazione della stessa struttura, o «referto rettificato» dello stesso giorno → nuova versione.
- **Misure:**
  - si salta solo se vengono dallo stesso documento (o da una sua versione) con lo stesso valore;
  - in una nuova versione, il valore cambiato si propone come **rettifica**, con il vecchio accanto;
  - stesso parametro e stesso giorno da **un altro** documento: non si scarta mai, si chiede all'utente.

## Banco di prova
`bench-lettura/`, fuori dai workspace.
- **Corpus sintetico:** 9 documenti inventati, generati da `genera_documenti.py`, ognuno come PDF digitale e come
  scansione simulata (150 dpi, rumore, rotazione lieve, PDF senza testo):
  - sviluppo: 2 referti di laboratorio, tra cui una rettifica, visita cardiologica, ecografia, dimissione;
  - validazione: un altro laboratorio con prefissi S-/B-/U-, virgole decimali e colonne in altro ordine, consulenza
    neurologica, RX, pronto soccorso.

### Risultati
| | Campi del documento* | Righe di valori trovate | Valori esatti | Parametro sbagliato in automatico | Errori non segnalati | Diagnosi | Terapie | Controlli |
|---|---|---|---|---|---|---|---|---|
| Sviluppo · PDF | 40/40 | 41/41 | 41/41 | 0 | 0 | 5/5 | 4/4 | 5/5 |
| Sviluppo · scansione | 40/40 | 41/41 | 40/41 | 0 | 0 | 5/5 | 4/4 | 5/5 |
| **Validazione · PDF** | **32/32** | **20/20** | **20/20** | **0** | **0** | **3/3** | **2/2** | **3/3** |
| **Validazione · scansione** | **32/32** | 19/20 | **16/20** | **0** | **0** | 3/3 | 2/2 | 3/3 |

\* tipo di documento e di evento, data, disciplina, struttura, medico, paziente, rettifica.

Sulle scansioni di validazione l'OCR ha letto male 4 valori (dei 20 della tabella), tutti segnalati da controllare:
- «96» → «9%»;
- «54» → «s4L»;
- intervallo «2 - 7,5» → «2-75»;
- «HbA1c» → «HbAlc».
Nessun numero sbagliato passa in silenzio, ma con le scansioni tocca rileggere molte righe: 14 su 20 sono segnalate.

### Nel browser (Chrome, file dalla stessa origine)
| | CPU normale | CPU 4× | CPU 6× |
|---|---|---|---|
| PDF digitale (laboratorio, 20 valori) | 0,16 s | 0,24 s | 0,28 s |
| Scansione di 1 pagina (laboratorio) | 2,2 s | 2,7 s | 3,0 s |
- **Rete:** nessuna richiesta fuori dall'origine.
- **Da scaricare una volta:** circa 7 MB (motore OCR 3,7 MB, italiano 1,6 MB, pdf.js 1,2 MB, codice 0,5 MB).
- **RAM in più con l'OCR:** 190–280 MB.
- **Attenzione:** il rallentamento simulato di Chrome non frena il worker dell'OCR. Su un telefono vero una pagina
  scansionata richiederà più tempo, probabilmente alcuni secondi per pagina (stima, non misurato).

## Basta? Valutazione onesta
**Cosa funziona già:** l'impianto completo, dal file alla bozza nelle forme dell'API, per i quattro tipi di documento più
frequenti. Si estraggono tutte le informazioni chieste (date, struttura, medico, valori, diagnosi, terapie, controlli),
con la provenienza e senza mai mettere un dato nel posto sbagliato in automatico.

**Cosa NON dimostra:**
- **Il corpus l'ho scritto io**, con poche impaginazioni pulite: la «validazione» è meno cieca di quanto dica la tabella.
  Referti veri hanno tabelle su più pagine, due colonne, referti cumulativi con più date in colonna, note a piè di
  pagina, foto storte o in ombra.
- **Le foto del telefono** non sono provate: servirebbero raddrizzamento e contrasto prima dell'OCR. Il formato HEIC
  dell'iPhone va convertito.

**Cosa manca nell'estrazione:**
- ricette e impegnative (NRE, priorità, prestazione);
- certificati, piani terapeutici, esenzioni, fatture;
- microbiologia (antibiogramma), istologia, esame urine con sedimento, referti di ECG e spirometria con numeri;
- la posologia resta testo: non diventa ancora orari e «come si prende».

**Cosa manca nell'app:**
- il tipo «ricovero» (è nella lista da fare, doc 13);
- i collegamenti automatici dopo la conferma: evento d'origine per impegni e terapie, referto della diagnosi;
- la schermata di revisione (tappa 4, prima il mockup).

**Decisione di Francesco (13 dicembre): solo elaborazione locale.** Il motivo è la sicurezza dei dati e le regole sui
dati sanitari: il contenuto dei referti non deve uscire dal dispositivo verso nessun fornitore di AI, nemmeno europeo.
L'aiuto di un'AI esterna per le lettere libere è escluso. Si migliora ciò che gira nel dispositivo: regole,
dizionario, OCR, sinonimi confermati dall'utente. Un modello locale si valuta solo se sta nei limiti di peso e
memoria di un telefono (vedi tappa 2).

**Proposta per decidere se basta:** una prova su 20–30 documenti veri di papà, **in produzione e solo nel suo
browser**, senza che nessun dato esca, misurando quante correzioni servono per documento. È l'unico numero che dice se
lo strumento fa risparmiare lavoro davvero.

## Come si rifà
```
cd bench-lettura && npm install
python3 genera_documenti.py   # corpus (serve reportlab, pdftoppm, ImageMagick)
npx tsx leggi.ts              # lettura PDF e OCR, salva il modello intermedio accanto ai file
npx tsx valuta.ts [sviluppo|validazione] [dettagli]
node browser.mjs              # misure in Chrome
```

## La pagina «Prova lettura» (13 dicembre, sera)
Approvato il mockup (canvas «Quadro: prova lettura referti»). Costruita sul ramo `normalizzazione-tappa1`; su `main` e in
produzione solo col via di Francesco.
- **Dove:** `app.quadroclinico.it/#/prova-lettura`, dopo l'accesso, per la persona aperta. Non compare nei menu.
- **Sola lettura:** nessuna scrittura verso l'API, nessun file inviato. Nella prova automatica: zero richieste fuori
  dall'origine, zero POST/PUT/PATCH/DELETE.
- **Cosa fa:**
  - legge un PDF, una scansione o una foto (JPEG, PNG, WebP; HEIC non ancora);
  - controlla nome e data di nascita del paziente;
  - mostra documento, valori con il loro stato, diagnosi, medicine e prossimi passi;
  - per ogni riga dubbia mostra il pezzo di foglio ritagliato accanto a ciò che ha letto;
  - riconosce nella sessione un referto già visto o rettificato;
  - fa contare le correzioni e copia un bilancio di **soli conteggi**.
- **Peso:** il codice della pagina (64 KB) e pdf.js (450 KB) si caricano solo aprendola. L'OCR si scarica alla prima
  scansione: un motore da circa 4 MB e la lingua italiana da 1,6 MB. L'app normale cresce di meno di 1 KB.
- **Cosa tocca fuori dal ramo:**
  - `apps/web/src/App.tsx`: l'indirizzo nascosto, caricato a parte;
  - `apps/web/package.json`: pdfjs-dist, tesseract.js, tesseract.js-core e la lingua italiana, più `copia-lettura.mjs` nel build;
  - `package-lock.json`.
- **Prova in locale:** `bench-lettura/prova-pagina.mjs`, con il profilo inventato e la build servita in locale.
  Scansione letta in circa 2,5 s, PDF in 0,2 s.
- **Da sapere:** nel browser l'OCR della scansione di prova segnala 18 righe su 20 da guardare, e legge «12,7» come
  «127». Lo segnala, ma servirà pazienza con le scansioni: è proprio ciò che la prova sui documenti veri deve misurare.

## Ricette e impegnative (13 dicembre)

Il promemoria della ricetta elettronica SSN si riconosce dalle sue diciture (ricetta elettronica, promemoria
per l'assistito, NRE). Da lì si leggono, con etichette di modulo (valore accanto o nella riga sotto, nella
stessa colonna): assistito, NRE (15 caratteri), priorità U/B/D/P, esenzione, quesito diagnostico, medico
prescrittore, data, prestazioni con codice e quantità. Ogni prestazione diventa un impegno da prenotare:
tipo (visita, esame, immagini), priorità e NRE come stampati, canale pubblico, «entro» = data + giorni della
priorità (`giorniPriorita`), quesito ed esenzione nelle note. Le ricette dei farmaci non sono ancora lette:
lo strumento lo dice. Un documento senza contenuto riconosciuto non passa in silenzio: c'è un avviso.
Corpus: `ricetta_ecografia` (sviluppo, a riquadri) e `ricetta_visita` (validazione, in linea), PDF e scansione:
tutti i campi giusti su entrambi.

## LLM locale: quando

Non serve per i documenti a formato fisso. Si valuta solo per il testo libero rimasto non riconosciuto, come
proponente: ogni dato proposto deve comparire tale e quale nel testo letto, conferma dell'utente, e prima un
banco di prova (resa, errori, peso) come per gli embedding.
