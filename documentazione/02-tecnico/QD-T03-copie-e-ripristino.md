---
title: "Copie di sicurezza e ripristino (RPO, RTO, prove)"
subtitle: "Quadro Clinico · QD-T03 · versione 1.0"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-T03 | 1.0 | 2026-12-19 | In vigore |

<!-- copia: tutto quello che segue si rigenera da `docs/RIPRISTINO.md` -->

Doc 19, blocco 6 (14/12/2026). Le copie sono cifrate: senza la chiave privata non si leggono. La chiave privata di
produzione la tiene Francesco, fuori da Cloudflare e da GitHub. **Ogni ripristino si annota** in
`docs/ACCESSI-AMMINISTRATIVI.md` (chi, quando, perché, cosa).

## Cosa c'è

| Cosa | Dove (bucket `quadro-backup-prod`, giurisdizione UE) | Quando | Per quanto |
|---|---|---|---|
| Ogni file caricato | `file/persone/<id>/…/<nome>.qcb` | al caricamento | 30 giorni; tolto subito se la persona viene eliminata |
| Tutto il database | `db/<AAAA-MM-GG>.qcb` (JSON, una chiave per tabella) | ogni giorno, al primo giro del lavoro orario | 30 giorni |
| Database, a qualsiasi minuto | Time Travel di D1 (senza copia a parte) | sempre | 30 giorni (piano Paid) |

Quanti dati si possono perdere (RPO): con Time Travel pochi minuti; dalle copie al massimo un giorno.
In quanto tempo si riparte (RTO): entro un giorno lavorativo.

Prima scelta per un errore recente nel database: **Time Travel** (`wrangler d1 time-travel restore`), che non
richiede chiavi. Le copie servono se Time Travel non basta (file persi, danno scoperto tardi, database perso).

## Come si legge una copia (sul computer di Francesco)

1. Scaricare il file: `npx wrangler r2 object get quadro-backup-prod/db/2026-12-20.qcb --jurisdiction eu --file copia.qcb`
2. Decifrare: `node scripts/leggi-copia.mjs chiave-privata.pem copia.qcb database.json`
   (per un documento: lo stesso comando sul suo `.qcb`; si ottiene il file originale).
   In alternativa, la pagina «Quadro · chiavi delle copie di sicurezza» decifra un file nel browser.
   Dal 22/12/2026 la copia del database è compressa (gzip) prima di essere cifrata: `leggi-copia.mjs` la apre da solo, sia dal `.qcb`
   sia dal file decifrato nel browser; le copie di prima si leggono come sempre. I documenti non sono compressi.
3. La chiave privata non si copia mai nel repository, in una chat o in un servizio online.

## Rimettere il database

1. **Chi è stato eliminato dopo la copia non deve tornare.** Francesco cerca nel registro le eliminazioni successive
   alla data della copia (`azione = 'eliminazione'`, `risorsa` che comincia con `persone/`) e ne prende gli id.
   Claude non legge righe di prod (regola 2): questa query la fa Francesco.
2. Preparare le istruzioni: `node scripts/leggi-copia.mjs --sql database.json ripristino.sql --senza <id>,<id>`
3. Creare un database **nuovo**, mai sopra quello in uso: `npx wrangler d1 create quadro-db-ripristino --jurisdiction eu`,
   applicare le migrazioni (`npx wrangler d1 migrations apply quadro-db-ripristino --remote`), poi
   `npx wrangler d1 execute quadro-db-ripristino --remote --file ripristino.sql`.
4. Controllare i conteggi per tabella; poi spostare il binding `DB` di prod sul nuovo database con un commit, dalla
   pipeline, col via di Francesco.
5. Annotare il ripristino e, se ci sono state perdite di dati, valutare se è una violazione da notificare entro 72 ore.

## Una sola scheda, su richiesta (0057, 20/12/2026)

Quando un utente ha perso o rovinato qualcosa in **una** scheda, non si tocca il database: si riporta solo quella scheda.

1. L'utente lo chiede dal cestino della scheda («Riporta la scheda com'era un giorno degli ultimi 30»), con una riga di motivo.
2. Nel pannello › Service desk › Ripristini c'è la richiesta (email mascherata, giorno, motivo) con il comando da lanciare
   sul tuo computer: `node scripts/ripristina-scheda.mjs --chiave chiave-privata.pem --richiesta rp_… --persona p_… --giorno AAAA-MM-GG`.
   Lo script scarica la copia di quel giorno, la decifra in memoria, tiene solo le righe di quella scheda e scrive
   `ripristino-<richiesta>.json` senza stampare niente del contenuto.
3. Carichi il file dal pannello («Carica il file preparato»). Il server controlla che sia la richiesta, la scheda e il giorno
   giusti, e che non contenga righe di altre schede; tu vedi solo quante cose tornano, spariscono o cambiano. Poi cancelli il file.
4. L'utente riceve un'email, vede nella scheda l'elenco (titoli e date) e conferma. In un'unica transazione: ciò che è
   stato aggiunto o cambiato dopo va nel cestino (30 giorni) e si toglie; ciò che c'era torna com'era. Le altre schede non
   si toccano. Se qualcosa a cui la scheda era legata non c'è più (per esempio un medico tolto), non cambia niente e la
   richiesta risulta «non riuscita».
5. Annota il ripristino in `docs/ACCESSI-AMMINISTRATIVI.md` (motivo: richiesta dell'utente).

Si riportano le cose del cestino (passi, documenti, medicine, cose da fare, valori, diagnosi) con tutto ciò che ne dipende.
I file dei documenti tornano se sono ancora nel bucket (ci restano finché il documento non esce dal cestino).

## Prove

- `apps/api/test/ripristini.test.ts`: una scheda cambiata dopo la copia torna identica, le altre restano come sono, il file di un'altra scheda è rifiutato.
- `apps/api/test/copie.test.ts`: copia cifrata dei file e del database, illeggibile senza chiave, ripristino completo in
  un database vuoto con gli stessi conteggi e nessun riferimento rotto, persone eliminate escluse.
- Su dev: prova di ripristino reale con la chiave di prova di dev (vedi sotto).

## Registro delle prove di ripristino

Una prova al mese: lo ricorda l'email «promemoria del mese» agli amministratori (dal 19/12/2026).

| Data | Ambiente | Copia | Esito |
|---|---|---|---|
| 14/12/2026 17:15 | dev | `db/2026-12-14.qcb` (931 223 byte, scritta dal lavoro programmato alle 17:11:38 UTC, versione e4b3db6) | **Riuscita.** Scaricata da `quadro-backup-dev`, decifrata con la chiave di prova di dev (RSA-OAEP + AES-GCM, formato QCB1); JSON `quadro-db-1` con **58 tabelle su 58** e 3 599 righe, SHA-256 del contenuto `9c8f084c…2243b`. Confronto con `quadro-db-dev` subito dopo: tutte uguali tranne le 3 cambiate dal lavoro stesso dopo la copia (+1 riga di riepilogo nel registro, 5 sigilli nuovi, 6 sfide passkey scadute tolte). L'importazione in un database vuoto con `scripts/leggi-copia.mjs` è provata su questo stesso formato da `copie.test.ts`. |
