# Come lavorare su questo progetto

Il metodo operativo, con gli script pronti all'uso.

---

## 1. Il ciclo di lavoro

```
leggere il punto esatto  →  modificare  →  controllo sintassi  →  prova nel browser  →  copia di sicurezza
```

Nessuno di questi passi è facoltativo. Il file è un unico HTML da 572 KB: un
apostrofo fuori posto lo uccide tutto, e il browser mostra pagina bianca senza dire
dove.

---

## 2. Controllo sintassi — da fare SEMPRE

Estrae il `<script>` più grande e lo passa a `node --check`, controllando anche i
caratteri di controllo.

```bash
python -c "
import re,io,sys
s=io.open('quadro-clinico-v11.html',encoding='utf-8').read()
m=re.findall(r'<script>(.*?)</script>',s,re.S)
io.open('app.js','w',encoding='utf-8').write(max(m,key=len))
bad=[(i,repr(c)) for i,c in enumerate(s) if ord(c)<9 or (13<ord(c)<32)]
print('caratteri di controllo:',bad[:3])
" && node --check app.js && echo SINTASSI_OK
```

Stessa cosa per Apps Script (va copiato in `.js`, `node --check` non conosce `.gs`):
```bash
cp clinic-appscript-v3.gs /tmp/gs.js && node --check /tmp/gs.js && echo GS_OK
```

**L'errore più frequente in assoluto:** un apostrofo italiano non scappato dentro
una stringa JavaScript delimitata da apostrofi.
```js
_sez('Centro', 'l'ospedale dove riceve')      // ← rompe tutto
_sez('Centro', 'l\'ospedale dove riceve')     // ← giusto
_sez('Centro', 'ospedale dove riceve')        // ← meglio: evita il problema
```

---

## 3. Modificare il file con Python — la regola che salva la vita

**MAI così:**
```python
io.open(dst,'w',encoding='utf-8').write(s)    # se fallisce, il file è già a zero
```

**Sempre così:**
```python
io.open(tmp,'w',encoding='utf-8').write(s)                      # prima il temporaneo
io.open(dst,'w',encoding='utf-8').write(
    io.open(tmp,encoding='utf-8').read())                       # poi il vero
```

E ogni sostituzione va asserita:
```python
def rep(a,b,n=1):
    global s
    assert s.count(a)==n, (a[:80], s.count(a))   # se il testo non c'è, fermati
    s=s.replace(a,b)
```

Attenzione anche a:
- **`\uXXXX` nelle stringhe Python** diventa il carattere vero, non la sequenza di
  escape JavaScript. Se vuoi scrivere `\uD83E` nel file, servono stringhe raw.
- **`\\n`** diventa `\n` (due caratteri) — che è quello che serve dentro una stringa
  JavaScript. Ma `\n` diventa un a capo vero, che spezza la stringa.
- Preferisci **evitare apostrofi e simboli esotici** nei testi che scrivi: si
  scrivono con parole diverse.

---

## 4. Prova nel browser

Server locale (è in `launch.json`):
```bash
python -m http.server 8777
```
Poi apri `http://localhost:8777/quadro-clinico-v11.html`.

**Caricare dati di prova** (da console del browser):
```js
fetch('/quadro-clinico-2026-09-10 (1).json').then(r=>r.json()).then(d=>{
  localStorage.setItem('qc.db', JSON.stringify(d));
  location.reload();
});
```

**Forzare una migrazione** (abbassa la versione e ricarica):
```js
const d=JSON.parse(localStorage.getItem('qc.db')); d.v=13;
localStorage.setItem('qc.db',JSON.stringify(d)); location.reload();
```

> ⚠️ Il browser **mette in cache** l'HTML. Dopo una modifica serve un ricaricamento
> forzato: `location.href='/quadro-clinico-v11.html?x='+Date.now()`.
> Ho perso tempo più volte credendo che una modifica non funzionasse.

**Regressione minima dopo ogni modifica** — tutte e 7 le schede più Impostazioni:
```js
(()=>{const out={};['oggi','storia','esami','valori','cure','agenda','referti']
  .forEach(t=>{document.querySelector(`[data-tab="${t}"]`).click();
               out[t]=document.body.innerText.length;});
  document.getElementById('imp').click(); out.impostazioni=document.body.innerText.length;
  return out;})()
```
Se una scheda torna una lunghezza molto più bassa delle altre o zero, è in errore.
Poi guarda la console: deve essere pulita.

**Controllo di integrità** utile quando tocchi elenchi che spostano elementi:
```js
// il totale dichiarato deve corrispondere alle card disegnate
const d=JSON.parse(localStorage.getItem('qc.db'));
const ap=d.scadenze.filter(s=>!s.fatto);
({inDB:ap.length, aSchermo:document.querySelectorAll('[data-edit^="scadenza|"]').length})
```

**Pulisci sempre i dati di prova** quando hai finito.

---

## 5. Copia di sicurezza

Dopo ogni modifica andata a buon fine:
```bash
cp quadro-clinico-v11.html ../backup-v11-$(date +%Y%m%d-%H%M).html
```
Il file è l'unico artefatto del progetto. Non esiste git su questa cartella.

**Suggerimento forte: metti questa cartella sotto git.** Sarebbe bastato un
`git init` per rendere banale l'incidente del file azzerato.
```bash
git init && git add -A && git commit -m "stato al 9 ottobre 2026"
```

---

## 6. Convenzioni di scrittura del codice

- **Commenti in italiano**, che spiegano **perché**, non cosa. Esempio reale:
  ```js
  /* «–4» si legge «meno 4»: un intervallo aperto da un lato va scritto a parole */
  ```
- **ES5**: `var`, `function`, niente arrow function, niente `let/const` nel file
  dell'app (negli script di test va bene tutto).
- **Niente dipendenze.** Mai.
- **Niente rinomine di massa**, niente riorganizzazioni del file.
- **Prefisso `_`** per le funzioni interne.
- I testi dell'interfaccia sono **in italiano corrente**, rivolti a un familiare,
  non a un medico: «Quanto si sente male», non «Grado di ipoacusia».

---

## 7. Dove mettere le mani, per tipo di modifica

| Vuoi cambiare… | Cerca… |
|---|---|
| una scheda | `function vista<Nome>()` |
| un form | `disegnaModale()`, ramo `m.kind==='<tipo>'` |
| il salvataggio di un form | `salvaModale()`, ramo `k==='<tipo>'` |
| il modello dati | `seme()` **e** `migra()` — sempre entrambi |
| un comportamento al click | gli `addEventListener` in fondo al file, cerca `data-<nome>` |
| la valutazione di un valore | `statoMisura()` |
| il backend | `clinic-appscript-v3.gs`, poi **rifare il deploy** |

**Aggiungere un campo al modello dati, lista di controllo:**
1. aggiungilo in `seme()`
2. aggiungi il default in `migra()` (`if(x.campo===undefined) x.campo='')`
3. se è una migrazione una-tantum, **gatela su `_vIn`** e **alza `db.v`**
4. aggiungilo al form in `disegnaModale()`
5. aggiungilo al salvataggio in `salvaModale()`
6. mostralo dove serve (viste, schede, foglio da portare)
7. **verifica ogni form che legge quel campo**: un default nuovo può cambiare
   silenziosamente ciò che viene salvato (vedi `03-DECISIONI` §15)

---

## 8. Se qualcosa si rompe

1. **Il file è vuoto o la pagina è bianca** → c'è una copia di sicurezza? Usala.
   Se la pagina è ancora aperta in un browser:
   ```js
   const h='<!doctype html>\n'+document.documentElement.outerHTML;
   const a=document.createElement('a');
   a.href=URL.createObjectURL(new Blob([h],{type:'text/plain'}));
   a.download='recupero.html'; document.body.appendChild(a); a.click();
   ```
   Poi **svuota `<div id="app">`**, che contiene l'interfaccia renderizzata.

2. **I dati sono spariti** → prima di tutto guarda `localStorage` (`qc.db`), poi la
   copia su Drive, poi gli export in `dati/`. Il locale è quasi sempre la copia
   buona, perché si scrive per primo.

3. **Apps Script dà errori strani** → `autorizza()`, `testDrive()`, `testKv()`,
   `svuotaCache()` dall'editor. L'errore «autorizzazioni insufficienti» significa
   che serve rieseguire `autorizza()` dopo aver cambiato `appsscript.json`.
