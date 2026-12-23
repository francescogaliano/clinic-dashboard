---
title: "Matrice: ogni promessa dei testi, il codice che la mantiene, la prova"
subtitle: "Quadro Clinico · QD-T05 · versione 1.0"
date: "2026-12-19"
author: "Francesco Galiano, titolare"
---

| Codice | Versione | Data | Stato |
|---|---|---|---|
| QD-T05 | 1.0 | 2026-12-19 | In vigore |

<!-- copia: tutto quello che segue si rigenera da `docs/PROMESSE.md` -->

Verifica del 14/12/2026 sulle tre bozze (informativa per chi usa l'app, informativa e moduli per la persona assistita,
termini d'uso), contro `main` su dev. Per ogni frase che descrive un comportamento: dove è implementata e quale prova la
verifica. Le promesse che il codice non mantiene, o che i testi descrivono in modo diverso, sono nella seconda parte:
vanno corrette nei testi.

Prove: file in `apps/api/test/`, salvo dove indicato.

## 1. Promesse mantenute

| Promessa (testo) | Dove | Prova |
|---|---|---|
| Codice via email valido 10 minuti e usabile una volta (Inf. «Come proteggiamo») | `accesso.ts` `CODICE_MINUTI` | `accesso.test.ts` |
| Face ID, impronta o passkey; nessuna password (Inf., Termini §3). Con una passkey il solo codice non basta (testo dell'app) | `passkey.ts`, `ingressi.ts` | `passkey.test.ts`, `ingressi.test.ts` |
| Sessioni: scadono dopo 7 giorni senza uso, comunque dopo 30 (Inf. «Quanto conserviamo») | `accesso.ts` `SESSIONE_GIORNI`, `INATTIVITA_GIORNI` | `accesso.test.ts` |
| Un solo cookie `__Host-quadro`, HttpOnly, SameSite=Strict (Inf. «Cookie») | `accesso.ts` | `accesso.test.ts` |
| Nel database solo impronte di codici, token e IP (Inf.) | `accesso.ts`, `cripto.ts` | `accesso.test.ts`; esportazione toglie le colonne `*_hash` (`esporta.test.ts`) |
| Se sospetti un accesso non autorizzato chiudiamo le sessioni (Termini §3) | sessioni revocabili; procedura in `docs/ACCESSI-AMMINISTRATIVI.md` §4 | procedura scritta (manuale) |
| Vede una scheda solo chi è nella sua lista, con Delegato / Aiuta / Guarda / Solo le emergenze; essere in famiglia non basta (Inf. «Chi vede», Termini §4) | `accessi.ts`, `permessi.ts` | `rotte.test.ts`, `accessi.test.ts`, `famiglie.test.ts` |
| Chi non è nella lista non sa nemmeno che la scheda esiste; stesso codice fiscale altrove: avviso ai delegati di quella scheda, risposta identica (Inf.) | `spazi.ts` (`chiediAiResponsabili`), `accessi.ts` | `accessi.test.ts`, `famiglie.test.ts`, `persone.test.ts` |
| Un delegato toglie un accesso quando vuole; la persona assistita, se ha un account, toglie chiunque; se no può chiederlo senza passare dai delegati (Termini §4.4, Mod. C) | `accessi.ts`, `Permesso.tsx`; pagina pubblica `/cancella-i-miei-dati` | `decisioni.test.ts` |
| Consenso esplicito della persona o del rappresentante prima dei dati sanitari; scheda in bozza finché manca (Inf., Inf. assistito) | blocco 1, `consenso.ts` | `consenso.test.ts` |
| Consenso con data, versione del testo, chi l'ha raccolto (Mod. A, Inf. «Consensi e deleghe») | `consenso.ts`, tabella `consensi` | `consenso.test.ts` |
| Revoca = cancellazione della scheda, con conferma (Inf. assistito, Mod. C) | `decisioni.ts`, `cancellazioni.ts` | `decisioni.test.ts`, `cancellazioni.test.ts` (non resta niente in nessuna tabella né in R2) |
| Mai il nome della persona assistita né dati sanitari nelle email (Inf. «Dove sono», Inf. assistito) | `email.ts`, `spazi.ts` | `decisioni.test.ts`, `conservazione.test.ts` controllano oggetto e testo |
| Ogni lettura e modifica resta nel registro; mai contenuti clinici (Inf. «Come proteggiamo») | `registro.ts` | `accesso.test.ts`, `eventi.test.ts`, `schede.test.ts` e le altre prove di rotta che leggono `registro_accessi` |
| «Chi ha visto cosa»: la persona può chiederlo; resta scritto chi ha aperto la scheda (Inf. diritti, Inf. assistito) | `chivisto.ts`, pagina «Chi ha visto cosa»; incluso nell'esportazione | `chivisto.test.ts`, `esporta.test.ts` |
| Copia completa in formato leggibile (JSON + documenti originali) (Inf. portabilità, Termini §7) | `esporta.ts`, `Scarica.tsx` (ZIP nel browser) | `esporta.test.ts` |
| Chiudendo l'account si cancellano i tuoi dati e le schede di cui sei l'unico delegato; con altri delegati resta a loro (Termini §7) | `cancellazioni.ts` `eseguiCancellaAccount` | `cancellazioni.test.ts`, `decisioni.test.ts` |
| Eliminata una scheda, si cancella subito (Inf. «Quanto conserviamo») | `cancellazioni.ts`, R2 sotto `persone/<id>/` | `cancellazioni.test.ts` |
| Account inattivo: avviso dopo 24 mesi, cancellazione 60 giorni dopo (Inf.) | `conservazione.ts` `inattivi` | `conservazione.test.ts` |
| Codici cancellati entro 30 giorni (Inf.) | `conservazione.ts` `pulizia` | `conservazione.test.ts` |
| Registro 24 mesi, poi cancellato (Inf.) | `conservazione.ts` | `conservazione.test.ts` |
| Consensi 10 anni dopo la revoca, poi cancellati (Inf.) | `conservazione.ts` | `conservazione.test.ts` |
| Facciamo copie di sicurezza (Termini §6) | `copie.ts`: database ogni giorno e ogni allegato al caricamento, cifrati, bucket UE, 30 giorni | `copie.test.ts` (ripristino completo); prova reale su dev in `docs/RIPRISTINO.md` |
| Database e documenti nell'UE, con un vincolo non removibile (Inf. «Dove sono») | D1 e R2 in giurisdizione `eu` | `infra/README.md`; verificabile dal connettore Cloudflare |
| Il titolare accede ai dati solo per problemi segnalati, ripristini o violazioni; ogni accesso annotato in un registro che si può chiedere (Inf.) | `docs/ACCESSI-AMMINISTRATIVI.md`, regola 9 di CLAUDE.md | procedura (manuale) |
| Violazione: Garante entro 72 ore, avviso diretto se il rischio è alto (Inf.) | `docs/ACCESSI-AMMINISTRATIVI.md` §4 | procedura (manuale) |
| I documenti non si aprono mai come pagine eseguibili (Inf.) | `eventi.ts`: `nosniff`, `Content-Disposition`, sandbox | `eventi.test.ts`, `salute.test.ts` |
| La demo senza account si cancella dopo 24 ore, uscendo o entrando; non chiede nome né email (Inf.) | `demo.ts`, `decisioni.ts` (ogni ora), 0064 | `demo.test.ts` |
| Ambiente di prova solo con dati inventati (Inf.) | regola 1 di CLAUDE.md, `scripts/fixture-dimostrativa*.json` | regola di lavoro |
| Non interpreta i dati, non segnala soglie (Inf., Termini §2) | regola 5; catalogo senza intervalli | `catalogo.test.ts`, `dimostrativa-regola5.test.ts` |
| Nessuna AI sui dati (Inf. «Cosa non facciamo») | nessuna chiamata a un modello nel codice | verificato con ricerca nel codice il 14/12 |
| Nessun cookie di terzi, nessun tracciamento; il sito non usa cookie (Inf.) | `sito/` senza servizi di terzi (CLAUDE.md) | regola di lavoro |

| Testi accettati nell'app = testi pubblicati (termini `beta-2027-01c`, informativa `beta-2027-01d`, dal 23/12/2026; assistito `assistito-beta-2027-01b`) (doc 25) | `VERSIONI_DOCUMENTI`, `informativa.ts`, `documenti.ts` con i link al sito | `testi.test.ts` |
| Chi aveva accettato una versione precedente riaccetta, e l'app lo dice (doc 25) | `motivoAccountNonValido` in `spazi.ts`; schermata «Prima di continuare» | `testi.test.ts` |
| Avviso nell'app almeno 15 giorni prima che una modifica dei termini valga (Termini §8) | `PROSSIME_VERSIONI` e `versioneInVigore` (shared), `AvvisoTesti.tsx` | `testi.test.ts` (15 giorni e passaggio automatico) |
| Le prove del consenso (modulo, firma, foto) si cancellano con la scheda (doc 24 §1.3) | `consenso.ts` le salva sotto `persone/<id>/`; `eliminaPersona` cancella il prefisso | `cancellazioni.test.ts` |
| La persona assistita cancella da sola solo se ha dato il permesso con il codice alla sua email (doc 24 §1.3) | `decisioni.ts` (`prova = 'otp_email'`) | `decisioni.test.ts` |
| Resend riceve anche l'email della persona assistita (codice e ricevuta) (doc 24 §1.3) | `consenso.ts` | `consenso.test.ts` |
| Scheda sospesa: nessuno la apre, modifica o scarica; richieste e cestino fermi; la persona può chiedere la cancellazione (doc 24 §1.3) | `sospensioni.ts`, `comuni.ts`, `cancellazioni.ts` | `sospensioni.test.ts` |
| Un controllo settimanale segnala se qualcuno altera il registro (informativa) | `controlliPeriodici` in `conservazione.ts` | `conservazione.test.ts` |
| Eliminare una scheda o togliere un delegato lo conferma un altro delegato, se c'è (informativa) | `decisioni.ts` | `decisioni.test.ts` |
| Una scheda si apre all'assistenza solo se il permesso della persona ne parla (informativa, base giuridica dell'assistenza) | `VERSIONI_CON_ASSISTENZA`, `assistenza.ts` | `assistenza.test.ts` |
| Il titolare conta quanto è usato il servizio solo con numeri totali (informativa) | `panoramica` in `pannello.ts` | `pannello.test.ts` |
| Chi segnala un contenuto riceve conferma e decisione motivata (Termini §5, Reg. UE 2022/2065 artt. 16-17) | procedura in `docs/ACCESSI-AMMINISTRATIVI.md` §4 ter | procedura (manuale) |
| L'elenco dei fornitori su richiesta (informativa) | procedura in `docs/ACCESSI-AMMINISTRATIVI.md` §4 bis | procedura (manuale) |

## 2. Promesse non mantenute o da correggere nei testi

| # | Testo | Cosa dice | Com'è davvero | Proposta |
|---|---|---|---|---|
| 1 | Inf., «Quanto conserviamo» → Copie di sicurezza | Database ripristinabile da Cloudflare per 7 giorni (30 a pagamento); copia cifrata per [N] giorni | Dal 14/12 c'è il piano a pagamento: Time Travel 30 giorni. Copie cifrate del database e dei file: 30 giorni | «fino a 30 giorni» per entrambe le voci |
| 2 | Inf., nota di lavoro e «I tuoi diritti» | Scaricare i dati e cancellare l'account «arriveranno presto»; nel frattempo su richiesta | Si fanno dall'app (dopo il via in produzione) | Togliere la frase e la nota di lavoro |
| 3 | Inf., «Cookie e memoria del browser» | In localStorage solo preferenze di visualizzazione | Ci sono anche: l'email inserita all'accesso (per qualche minuto, per non riscriverla), l'ultima persona aperta (solo il suo identificativo), un segno che il dispositivo ha una passkey | **Deciso 14/12: si menzionano nel testo** |
| 4 | Inf., tabella fornitori → Resend | Per le richieste di accesso, il nome della persona seguita [da togliere] | Già tolto (blocco 1) | Togliere la nota |
| 5 | Inf., «Come proteggiamo» | Account di amministrazione con autenticazione a due fattori | Non verificabile dal codice: riguarda Cloudflare, GitHub, Resend, Register.it | **Cloudflare verificato il 14/12 (attivo)**; per ora la frase si limita a Cloudflare |
| 6 | Inf., «Quanto conserviamo» → Messaggi al supporto | 24 mesi dalla chiusura | La casella è su Register.it: nessuna cancellazione automatica | **Fatto il 14/12**: promemoria mensile via email agli amministratori (`conservazione.ts`) |
| 7 | Termini §4.5, Inf. «La persona che assisti» | Possiamo sospendere una scheda in caso di dubbio sul consenso | Non c'è un modo di sospendere una scheda | **Fatto il 14/12** (`sospensioni.ts`, prova `sospensioni.test.ts`) |
| 8 | Termini §4.6 | Se la persona muore, dati al delegato per 12 mesi, poi cancellati | Non implementato: non si registra il decesso | **Deciso 14/12: al legale** |
| 9 | Termini §3, Inf. «Minori» | Almeno 18 anni per creare un account | Non si chiede né si dichiara | **Fatto il 14/12**: dichiarazione obbligatoria, senza documenti (prova `maggiorenni.test.ts`) |
| 10 | Termini §1 | Si accede solo su invito | Dal 14/12 la registrazione è aperta, per tua scelta | **Deciso 14/12: si toglie dal testo** |
| 11 | Termini §7, Inf. diritti | Copia dei dati entro 30 giorni / un mese | Dall'app è immediata; su richiesta via email resta manuale | Va bene così; si può dire «subito dall'app, oppure entro un mese su richiesta» |
| 12 | Termini §8, §7 | Preavviso di 15 giorni sulle modifiche e di 30 sulla chiusura | Nessun avviso nell'app: si riaccetta solo al cambio di versione (blocco 8) | Un avviso in app con data di entrata in vigore, insieme al blocco 8 |
| 13 | Inf. assistito, nota di lavoro | «Da implementare: oggi la scheda è subito attiva» | Implementato (bozza finché manca il consenso) | Togliere la nota |
| 14 | Mod. C | Chi ha visto la scheda negli ultimi ____ mesi | Il registro tiene 24 mesi | Mettere «al massimo 24» accanto allo spazio |
| 15 | Inf. «Dove sono» | Registri tecnici di Cloudflare per 7 giorni | Corretto per Workers Logs; in più il registro delle attività dell'app (24 mesi) è già nella tabella | Nessuna correzione |
| 16 | Nessun testo | — | Il registro è sigillato ogni giorno (impronte a catena): un'alterazione si vede | Si può aggiungere in «Come proteggiamo», se vuoi |
| 17 | Termini §7 | «Quando chiudi l'account… per 7 giorni chi è coinvolto può ancora scaricare le schede» | Durante i 7 giorni scarica le schede solo chi chiude l'account (è il delegato); gli altri membri della famiglia (Aiuta, Guarda) non possono scaricare | Scrivere «puoi ancora scaricare le schede», oppure decidere se far scaricare anche gli altri membri (è un allargamento: oggi scarica solo un delegato) |
