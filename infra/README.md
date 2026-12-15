# Infrastruttura Cloudflare — nome tecnico `quadro`

Account Cloudflare dedicato (separato da Read Geopolitics): `a473bd52a4174266189923a6be22468d`.
Sottodominio Workers: `quadro-hq.workers.dev`.

Tutte le risorse con dati sono in **giurisdizione UE**: il vincolo si imposta solo alla creazione
e non si cambia dopo. Per ricrearle altrove usare `infra/crea-risorse.sh`.

| Risorsa | dev | staging | prod |
|---|---|---|---|
| D1 (database) | `quadro-db-dev` `1b1b10b3-6f35-40aa-adf9-0165ab26c38c` | `quadro-db-staging` `9c087362-9155-4964-bf65-b2d99892bd03` | `quadro-db-prod` `737efa9b-e86b-4eb8-944b-616663f4126e` |
| R2 (file) | `quadro-files-dev` | `quadro-files-staging` | `quadro-files-prod` |
| R2 (copie cifrate, 14/12) | `quadro-backup-dev` | — | `quadro-backup-prod` |

Creati il 9 dicembre 2026. Location R2 assegnata da Cloudflare dentro l'UE: EEUR.

Copie di sicurezza (doc 19, blocco 6, 14/12/2026): bucket in giurisdizione `eu`, regola di ciclo di vita
`via-dopo-30-giorni` (ogni oggetto si cancella dopo 30 giorni). Binding `COPIE` su dev e prod. Il Worker ha solo la
chiave pubblica (secret `BACKUP_CHIAVE_PUBBLICA`): scrive le copie ma non le legge. La chiave privata di prod la tiene
Francesco; quella di dev è una chiave di prova, solo per i dati finti. Ripristino: `docs/RIPRISTINO.md`.
Piano Workers Paid dal 14/12/2026 (5 $/mese). Cron orario `11 * * * *` su dev e prod.

## Regole
- Il codice arriva su Cloudflare **solo dalla pipeline GitHub** (segreti `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`).
- Claude può ispezionare e correggere configurazione e risorse via connettore, ma **non legge mai il contenuto
  delle tabelle né dei file di `prod`** (dati sanitari reali). Sviluppo e prove solo su `dev` e `staging` con dati finti.
- Nei bucket R2 gli oggetti si chiamano per chiave logica (`persone/<id>/allegati/<id>.<ext>`), mai per URL del fornitore.

## Pubblicazione
- Ogni push su `main`: prove, poi **dev**, poi **staging** (stessa versione, dati finti).
- **Produzione solo a mano**: GitHub › Actions › CI › «Run workflow» su `main`, casella «produzione» spuntata.
  La pipeline ripassa da dev e staging e solo se vanno a buon fine pubblica `quadro-prod`.
- `AUTH_SEGRETO` di ogni ambiente nasce nella pipeline al primo deploy (`openssl rand`), non lo vede nessuno
  e poi non si tocca: cambiarlo fa uscire tutti gli utenti.

## Import dalla vecchia app
- In produzione lo fa Francesco dall'app: crea la persona (con la base giuridica), poi «importa il file»
  dalla schermata vuota con l'export «Esporta tutto (JSON)». I dati vanno dal suo browser all'API: Claude non li vede.
- Una transazione sola: se un vincolo non torna non si scrive niente e l'errore dice quale campo.
- Id tutti nuovi; i riferimenti a dati spariti si tolgono e l'esito li elenca.
- I file restano su Google Drive finché non si preme «Recupera i file» (uno per volta, dal link condiviso).

## Dominio (deciso il 10 dicembre 2026)
- `quadroclinico.it` è registrato su **Register.it** e i DNS restano lì: la casella di posta di Register
  funziona solo con i suoi DNS autoritativi, quindi i nameserver **non** si spostano su Cloudflare.
- Senza zona Cloudflare un Worker non può avere un dominio suo. Si usa lo schema già provato su
  Read Geopolitics: un progetto **Pages** che fa da ponte (`apps/ponte`), raggiunto con un CNAME.
- **`app.quadroclinico.it`** → progetto Pages `quadro-ponte-prod` → (collegamento interno) → Worker `quadro-prod`.
  Il ponte passa la richiesta identica: per il browser l'origine è una sola, cookie e anti-CSRF non cambiano.
  Risponde solo su `app.quadroclinico.it` (`HOST_PUBBLICO`): l'indirizzo `*.pages.dev` dà 404.
- `quadro-ponte-dev` serve a provare il meccanismo con dati finti, sul suo indirizzo `*.pages.dev`.
- Il dominio nudo `quadroclinico.it` non ha certificato su Cloudflare: nei link si usa sempre `app.`.
  `www` è riservato alla pagina di presentazione, che rimanderà ad `app.`.
- Il ponte si pubblica nella stessa pipeline, dopo il Worker, e non blocca mai la pubblicazione.
  Al token `quadro-ci` serve il permesso «Cloudflare Pages: Edit».
- A mano, una volta sola: nel pannello Pages di `quadro-ponte-prod` › Custom domains aggiungere
  `app.quadroclinico.it`; su Register.it (gestione DNS avanzata) creare il CNAME `app` indicato dal pannello.
- Mittente delle email su `quadroclinico.it` (quando Resend ha verificato il dominio).
- Dal 14 dicembre 2026 la produzione **non ha l'indirizzo `workers.dev`** (`workers_dev: false` in `env.prod`):
  si entra solo da `app.quadroclinico.it`. Il controllo «salute» della pipeline per prod usa il dominio e verifica
  che risponda la versione appena pubblicata. Dev e staging restano su `workers.dev`.
- Nei log dei Worker la query string è oscurata (`observability.redact_query_string`), in tutti gli ambienti.

## Sito di presentazione (10 dicembre 2026)
- `www.quadroclinico.it` → progetto Pages `quadro-sito` (pagine statiche in `sito/`, workflow `sito.yml`).
- Una volta sola, a mano: Pages › `quadro-sito` › Custom domains › `www.quadroclinico.it`, scegliendo
  «My DNS provider»; su Register.it il CNAME `www` verso `quadro-sito.pages.dev`.
- Il dominio nudo `quadroclinico.it` si reindirizza a `https://www.quadroclinico.it` dal pannello di Register.
- Informativa privacy (in fondo a `/privacy`, ancora `#informativa`) e termini (`/termini`) sono pubblicati dal 15/12/2026:
  le pagine sono indicizzabili, tranne la 404 e gli indirizzi tecnici `*.pages.dev` (`_headers`). I testi vengono
  dalle versioni pubblicabili nei Claude Docs (doc 24 del progetto): chi li cambia li aggiorna qui e nell'app.
  I PDF scaricabili li stampa `scripts/sito-pdf.sh` dalle pagine stesse a ogni pubblicazione (non si versionano).
