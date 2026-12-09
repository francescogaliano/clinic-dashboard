# Infrastruttura Cloudflare — nome tecnico `quadro`

Account Cloudflare dedicato (separato da Read Geopolitics): `a473bd52a4174266189923a6be22468d`.
Sottodominio Workers: `quadro-hq.workers.dev`.

Tutte le risorse con dati sono in **giurisdizione UE**: il vincolo si imposta solo alla creazione
e non si cambia dopo. Per ricrearle altrove usare `infra/crea-risorse.sh`.

| Risorsa | dev | staging | prod |
|---|---|---|---|
| D1 (database) | `quadro-db-dev` `1b1b10b3-6f35-40aa-adf9-0165ab26c38c` | `quadro-db-staging` `9c087362-9155-4964-bf65-b2d99892bd03` | `quadro-db-prod` `737efa9b-e86b-4eb8-944b-616663f4126e` |
| R2 (file) | `quadro-files-dev` | `quadro-files-staging` | `quadro-files-prod` |

Creati il 9 dicembre 2026. Location R2 assegnata da Cloudflare dentro l'UE: EEUR.

## Regole
- Il codice arriva su Cloudflare **solo dalla pipeline GitHub** (segreti `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`).
- Claude può ispezionare e correggere configurazione e risorse via connettore, ma **non legge mai il contenuto
  delle tabelle né dei file di `prod`** (dati sanitari reali). Sviluppo e prove solo su `dev` e `staging` con dati finti.
- Nei bucket R2 gli oggetti si chiamano per chiave logica (`persone/<id>/allegati/<id>.<ext>`), mai per URL del fornitore.
