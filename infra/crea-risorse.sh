#!/usr/bin/env bash
# Ricrea le risorse di un ambiente su un account Cloudflare, in giurisdizione UE.
# Uso: CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... ./infra/crea-risorse.sh dev|staging|prod
# Serve solo per una migrazione o un nuovo account: le risorse attuali esistono gia' (vedi README).
set -euo pipefail
ENV="${1:?ambiente: dev|staging|prod}"
npx -y wrangler@4 d1 create "quadro-db-$ENV" --jurisdiction eu
npx -y wrangler@4 r2 bucket create "quadro-files-$ENV" --jurisdiction eu
echo "Aggiornare gli id in infra/README.md e nella configurazione del Worker."
