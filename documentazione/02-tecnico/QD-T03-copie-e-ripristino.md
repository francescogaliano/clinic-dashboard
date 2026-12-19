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

## Prove

- `apps/api/test/copie.test.ts`: copia cifrata dei file e del database, illeggibile senza chiave, ripristino completo in
  un database vuoto con gli stessi conteggi e nessun riferimento rotto, persone eliminate escluse.
- Su dev: prova di ripristino reale con la chiave di prova di dev (vedi sotto).

## Registro delle prove di ripristino

Una prova al mese: lo ricorda l'email «promemoria del mese» agli amministratori (dal 19/12/2026).

| Data | Ambiente | Copia | Esito |
|---|---|---|---|
| 14/12/2026 17:15 | dev | `db/2026-12-14.qcb` (931 223 byte, scritta dal lavoro programmato alle 17:11:38 UTC, versione e4b3db6) | **Riuscita.** Scaricata da `quadro-backup-dev`, decifrata con la chiave di prova di dev (RSA-OAEP + AES-GCM, formato QCB1); JSON `quadro-db-1` con **58 tabelle su 58** e 3 599 righe, SHA-256 del contenuto `9c8f084c…2243b`. Confronto con `quadro-db-dev` subito dopo: tutte uguali tranne le 3 cambiate dal lavoro stesso dopo la copia (+1 riga di riepilogo nel registro, 5 sigilli nuovi, 6 sfide passkey scadute tolte). L'importazione in un database vuoto con `scripts/leggi-copia.mjs` è provata su questo stesso formato da `copie.test.ts`. |
