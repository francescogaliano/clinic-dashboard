---
title: "Amministrazione del sistema e accesso di emergenza"
subtitle: "Quadro Clinico · QD-O04 · versione 1.0"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-O04 | 1.0 | 2026-12-19 | In vigore |

Questo documento serve a due cose.

1. **Garanzia.** Descrive come si amministra Quadro, chi può fare cosa e che cosa l'amministratore non può vedere. Completa QD-T02 (sicurezza), QD-L08 (accessi ai dati e violazioni) e QD-T03 (copie).
2. **Promemoria per il titolare.** Spiega come si rientra quando si è rimasti chiusi fuori: passkey persa, telefono perso, email non raggiungibile, account dei fornitori bloccati.

**Qui non si scrive mai un segreto**: niente password, codici o chiavi. Si scrive solo *dove* sono custoditi.

---

## 1. Le porte del sistema

Ogni livello ha la sua chiave. Perderne una non apre le altre, e non ne blocca altre oltre a quelle indicate.

| # | Porta | Cosa protegge | Chiave | Se la perdi |
|---|---|---|---|---|
| 1 | Account GitHub (`francescogaliano`) | il codice e la pipeline, l'unica strada per pubblicare | password + 2FA; codici di recupero GitHub | non pubblichi versioni nuove; il servizio resta attivo (§5.6) |
| 2 | Account Cloudflare (`a473bd52…`) | Worker, database, file, copie, segreti | password + 2FA; codici di recupero Cloudflare | non cambi configurazione e segreti; il servizio resta attivo (§5.5) |
| 3 | Register.it | dominio `quadroclinico.it` e caselle email | password del pannello Register.it | a rischio il rinnovo del dominio e le caselle (§5.7) |
| 4 | La tua casella email (quella nel segreto `AMMINISTRATORI`) | l'accesso all'app con il codice via email e gli avvisi | password della casella | entri solo con una passkey già attiva (§5.4) |
| 5 | Resend | l'invio delle email (codici di accesso, avvisi) | account Resend; chiave API nel segreto GitHub `RESEND_API_KEY` | nessuno riceve i codici via email (§5.8) |
| 6 | Accesso all'app (`app.quadroclinico.it`) | il tuo account in Quadro | codice via email, oppure passkey | vedi §5.1-5.4 |
| 7 | Pannello dell'amministratore (`#/pannello`) | utenti, service desk, sistema | passkey → codice di recupero → chiave d'emergenza | §4 |
| 8 | Chiave privata delle copie | leggere le copie cifrate | file `.pem` sul tuo computer, più una seconda copia sigillata (rischio R4) | le copie non si aprono; resta Time Travel di 30 giorni (§5.9) |

### Dove sono custodite (da compilare a mano, sulla copia stampata)

| Chiave | Luogo 1 | Luogo 2 (separato) | Ultima verifica |
|---|---|---|---|
| Codici di recupero GitHub | | | |
| Codici di recupero Cloudflare | | | |
| Password Register.it | | | |
| Password della casella email | | | |
| 10 codici di recupero del pannello | | | |
| Chiave d'emergenza del pannello (solo quando serve: §4.3) | — | — | — |
| Chiave privata delle copie (`.pem`) | | | |

---

## 2. I segreti del Worker

Sono impostati nei segreti di ciascun Worker (`quadro-dev`, `quadro-staging`, `quadro-prod`). Nessuno sta nel repository o nel database, dove ci sono solo impronte (regola 7).

| Segreto | A cosa serve | Chi lo mette | Si può cambiare? |
|---|---|---|---|
| `AUTH_SEGRETO` | chiave delle impronte di codici, sessioni, IP e codici di recupero | la pipeline, al primo rilascio (`openssl rand`); non lo vede nessuno | **no**: cambiarlo chiude tutte le sessioni e invalida i codici di recupero del pannello |
| `RESEND_API_KEY` | invio delle email | la pipeline, dal segreto GitHub omonimo | sì: nuova chiave su Resend → segreto GitHub → rilascio |
| `AMMINISTRATORI` | le email di chi amministra (separate da virgole) | il titolare, a mano | sì (§5.4) |
| `BACKUP_CHIAVE_PUBBLICA` | cifrare le copie; il Worker non può leggerle | il titolare, a mano | solo insieme a una nuova chiave privata |
| `CHIAVE_EMERGENZA_PANNELLO` | ultima porta del pannello | il titolare, a mano, **solo quando serve** | va tolta subito dopo l'uso |
| `BEDROCK_API_KEY` | lettura con l'AI (solo dove si prova) | il titolare | sì |

Segreti di GitHub (Settings › Secrets › Actions): `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `RESEND_API_KEY`.

Per mettere o togliere un segreto si usa la dashboard di Cloudflare (Workers e Pages › `quadro-prod` › Impostazioni › Variabili e segreti), oppure dal terminale, nella cartella `apps/api`:

```
npx wrangler secret put  NOME --env prod
npx wrangler secret delete NOME --env prod
```

Cambiare un segreto è configurazione, non codice: non serve la pipeline. Va però annotato (§6).

---

## 3. Il pannello dell'amministratore

Il pannello sta dentro l'app all'indirizzo `app.quadroclinico.it/?pannello#/pannello`. Ci arrivi anche da «Il tuo account» › Amministrazione › «Pannello di Quadro». Lo vede solo chi è nel segreto `AMMINISTRATORI`: per tutti gli altri ogni rotta `/api/pannello/*` risponde 404, come se il pannello non esistesse.

| Vista | Cosa fai | Cosa **non** vedi mai |
|---|---|---|
| Panoramica | uso degli ultimi 7 giorni, funzioni usate, errori, stato delle copie | nessun contenuto delle schede |
| Utenti | cercare un account (le email sono mascherate finché non lo apri); mandargli le istruzioni per entrare; chiudere le sue sessioni; sospenderlo e riattivarlo | le schede, i nomi delle persone seguite, i documenti, i valori |
| Service desk | leggere le segnalazioni, rispondere per email, chiuderle; annotare a mano un'email arrivata a supporto@ | — (le richieste sui dati sono in cima, con la scadenza dei 30 giorni) |
| Sistema | generare i codici di recupero; annotare la prova di ripristino; vedere se la chiave d'emergenza è impostata | — |

Restano all'utente, con la sua conferma: esportare i dati, cancellare l'account, aprire una scheda a qualcun altro. Dal pannello non si fanno.

Ogni azione nel pannello va nel registro degli accessi, con chi, quando e su quale account, mai con contenuti clinici (regola 8). Aprire il dettaglio di un account è registrato come lettura.

### Garanzie tecniche

- Il pannello si apre a ogni ingresso e si richiude da solo dopo **30 minuti** senza attività. «Chiudi ed esci» lo chiude subito.
- Non ci sono password.
- **5 tentativi sbagliati in un'ora** bloccano il pannello per un'ora.
- Ogni apertura **senza passkey** (con un codice di recupero o con la chiave d'emergenza) manda un'email a tutti gli amministratori: se non sei stato tu, te ne accorgi.
- Le prove automatiche (`apps/api/test/pannello.test.ts`, `test/rotte.test.ts`) verificano che chi non amministra riceva 404, che senza accesso ogni rotta risponda 401, che le email siano mascherate e che il pannello senza apertura non risponda.

---

## 4. Come si entra nel pannello: tre porte, in ordine

### 4.1 Passkey (la via normale)

1. Entra nell'app.
2. Vai su Pannello › «Usa la passkey» e sblocca con Face ID, impronta o PIN del dispositivo.

**Una passkey nuova apre il pannello solo se la aggiungi mentre il pannello è aperto** (dal 22/12/2026; quelle di prima valgono già). Quindi: prima apri il pannello, poi attiva il secondo dispositivo.

**Salva il codice di riserva** («Il tuo account» › Come entri): con quello, perso il telefono, rientri subito nell'app. Per il pannello conviene comunque avere due passkey su due dispositivi diversi, per esempio il telefono e il computer. Si aggiungono da «Il tuo account» › Face ID, Touch ID e impronte › «＋ Attiva … su questo dispositivo». Se sono sincronizzate con il portachiavi di Apple o di Google, cambiare telefono non le fa perdere.

### 4.2 Codice di recupero (se hai perso la passkey)

1. Entra nell'app con il codice via email.
2. Vai su Pannello › «Ho perso la passkey: codice di recupero».
3. Scrivi uno dei 10 codici, nel formato `XXXX-XXXX-XXXX`.

Ogni codice vale una volta sola. Dopo:
- attiva una passkey nuova (§4.1);
- vai su Sistema › «Genera codici nuovi»: i vecchi smettono di valere;
- stampa i nuovi e mettili nei due luoghi della tabella in §1.

I codici si vedono una volta sola, quando li generi. Nel database ci sono solo le loro impronte: nessuno, neanche Claude, li può ritrovare.

### 4.3 Chiave d'emergenza (se hai perso passkey e codici)

È l'ultima porta e normalmente **non esiste**: la crei solo quando serve.

1. Entra nella dashboard di Cloudflare (porta 2).
2. Genera una chiave lunga, almeno 24 caratteri. Per esempio: `openssl rand -base64 32`, oppure un generatore di password.
3. Mettila nel segreto `CHIAVE_EMERGENZA_PANNELLO` del Worker `quadro-prod` (§2).
4. Entra nell'app con il codice via email e vai su Pannello › «Ho perso anche i codici: chiave d'emergenza». Incolla la chiave. La voce compare solo quando il segreto è impostato.
5. Appena dentro:
   - attiva una passkey nuova;
   - genera codici nuovi;
   - **togli il segreto** `CHIAVE_EMERGENZA_PANNELLO`.

   Il pannello ricorda di farlo con un avviso arancione, e la vista Sistema mostra «impostata» finché il segreto c'è.

Chi ha accesso al tuo account Cloudflare può creare questa chiave. Per questo l'account Cloudflare deve avere la 2FA attiva, e ogni uso arriva per email.

---

## 5. Sono rimasto chiuso fuori: cosa fare

### 5.1 Ho perso il telefono
1. Entra dal computer con la passkey del computer. **Con il solo codice via email non si entra più subito** (0062): se il telefono perso era l'unico con una passkey, tocca «Non ho più quel telefono» e scrivi il codice di riserva (0063); senza neanche quello, aspetta 3 giorni. Vale anche per §4.2 e §4.3.
2. Da «Il tuo account» › Face ID, Touch ID e impronte, togli la passkey del telefono perso. Per una passkey di più di 7 giorni serve la conferma con un'altra passkey: quella del computer, oppure una nuova aggiunta dopo aver aperto il pannello (§4.2).
3. Se nel pannello dovevi entrare con un codice di recupero, segui §4.2.

### 5.2 Ho perso la passkey ma ho i codici
Segui §4.2.

### 5.3 Ho perso passkey e codici
Segui §4.3.

### 5.4 Non riesco più a entrare nella mia casella email
- Con una passkey attiva entri lo stesso nell'app e nel pannello.
- Se non hai neanche una passkey, recupera la casella dal suo fornitore (Register.it per gli indirizzi `@quadroclinico.it`).
- In alternativa, cambia la tua email di amministratore: segreto `AMMINISTRATORI` su Cloudflare (§2), con un indirizzo che controlli. Entri con quell'indirizzo come utente nuovo, poi fai §4.3.

### 5.5 Non riesco a entrare in Cloudflare
- Il servizio continua: app, copie, pulizie e avvisi girano da soli.
- Usa i codici di recupero Cloudflare. Senza quelli, segui la procedura di recupero dell'account di Cloudflare (supporto, con prova d'identità).
- Nel frattempo i rilasci dalla pipeline continuano solo se il token `CLOUDFLARE_API_TOKEN` è ancora valido.

### 5.6 Non riesco a entrare in GitHub
- Il servizio continua, ma non puoi pubblicare versioni nuove.
- Usa i codici di recupero GitHub. Senza quelli, segui la procedura di recupero di GitHub.
- Il codice esiste anche nel clone sul tuo computer: se serve si ricrea il repository.

### 5.7 Problemi con il dominio
- Il rinnovo di `quadroclinico.it` è su Register.it: tieni attivo il rinnovo automatico.
- Se il dominio scade, l'app non è raggiungibile (per prod l'indirizzo tecnico `workers.dev` è spento apposta) e le email non partono: si rinnova il dominio e si ripristina il DNS (vedi `infra/README.md`).

### 5.8 Le email non partono
1. Controlla Resend: account, dominio verificato, quota.
2. Se la chiave è cambiata, aggiorna il segreto GitHub `RESEND_API_KEY` e fai un rilascio.
3. Nel frattempo chi ha una passkey entra lo stesso. Gli altri aspettano.

### 5.9 Ho perso la chiave privata delle copie
- Le copie cifrate degli ultimi 30 giorni non si aprono più.
- Resta Time Travel di D1: ripristino a qualsiasi minuto degli ultimi 30 giorni, senza chiavi (QD-T03).
- Crea subito una coppia di chiavi nuova. Metti la pubblica in `BACKUP_CHIAVE_PUBBLICA`; tieni la privata in due luoghi. Annotalo.

### 5.10 Qualcuno è entrato al posto mio
Te ne accorgi da un'email «pannello aperto senza passkey», da una passkey che non hai attivato o da un accesso strano.

1. Chiudi le sessioni del tuo account (pannello › Utenti › il tuo account › «Chiudi tutte le sessioni»).
2. Togli le passkey che non riconosci.
3. Genera codici nuovi e togli il segreto `CHIAVE_EMERGENZA_PANNELLO`, se c'è.
4. Cambia la password della casella email e quella di Cloudflare.
5. Segui QD-L08: valuta se è una violazione, e in quel caso notificala **entro 72 ore**.

---

## 6. Cosa si annota

In `docs/ACCESSI-AMMINISTRATIVI.md` (QD-L08) si annotano, con data e motivo:
- ogni uso della chiave d'emergenza;
- ogni cambio di segreto (`AMMINISTRATORI`, `BACKUP_CHIAVE_PUBBLICA`, `RESEND_API_KEY`);
- ogni ripristino;
- ogni accesso ai dati fatto per un motivo amministrativo.

Le azioni fatte dal pannello sono già nel registro degli accessi.

## 7. Controlli periodici

| Quando | Cosa |
|---|---|
| ogni mese (arriva un promemoria) | prova di ripristino su dev, poi Sistema › «Ho fatto la prova di ripristino» |
| ogni 3 mesi | entrare nel pannello con la passkey dal secondo dispositivo; controllare che i codici di recupero stampati siano dove dice §1; Sistema: chiave d'emergenza **non** impostata |
| ogni anno | 2FA e codici di recupero di GitHub e Cloudflare; rinnovo del dominio; seconda copia della chiave delle copie |

## 8. Limiti noti

- C'è un solo amministratore. Se il titolare non è disponibile vale QD-O02 (continuità e persona chiave).
- Il ripristino di una sola scheda segue `docs/RIPRISTINO.md` («Una sola scheda»): pannello › Service desk › Ripristini.

## 9. Assistenza su richiesta

Chi segue una scheda, con diritto di scrittura, può aprire all'assistenza un elemento, un percorso o tutta la scheda, per 24 ore o 7 giorni, solo per vedere o anche per correggere. In pannello › Service desk, sotto «Assistenza aperta», vedi l'email mascherata, cosa è stato aperto e il motivo scritto dall'utente; il nome della persona lo vedi solo entrando.

1. Leggi il motivo, poi tocca «Entra in assistenza»: l'ingresso va nel registro della scheda come lettura.
2. Vedi solo quello che l'utente ha aperto. Se l'ha permesso, con «correggi» cambi titolo, data o «nasce da» di un elemento. Ogni correzione va nel registro e l'utente la può annullare.
3. Quando hai finito, scrivi una riga su cosa hai fatto e tocca «Chiudi il ticket e l'accesso»: l'utente la riceve per email.

L'utente può chiudere l'accesso in qualunque momento. Alla scadenza si chiude da solo. Senza un'assistenza aperta, dal pannello non vedi la scheda e non sai che esiste.

## Riferimenti
- Codice: `apps/api/src/pannello.ts`, `apps/api/src/segnalazioni.ts`, `apps/web/src/pannello/Pannello.tsx`.
- Migrazioni: `0053_pannello.sql`, `0054_segnalazioni.sql`.
- Decisioni: `docs/DECISIONI.md`, 19/12/2026.
- Collegati: QD-T02, QD-T03, QD-L08, QD-O02.
