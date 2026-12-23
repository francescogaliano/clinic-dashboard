#!/usr/bin/env bash
# Stampa in PDF informativa e termini dalle pagine del sito, cosi' il PDF non puo' divergere dalla pagina.
# Lo usa .github/workflows/sito.yml prima di pubblicare; in locale: scripts/sito-pdf.sh
# I PDF finiscono in sito/ ma non si versionano (.gitignore): si rigenerano a ogni pubblicazione.
set -euo pipefail
cd "$(dirname "$0")/.."

chrome="${CHROME:-$(command -v google-chrome || command -v chromium || command -v chromium-browser)}"
porta=8799
python3 -m http.server "$porta" --bind 127.0.0.1 -d sito >/dev/null 2>&1 &
server=$!
trap 'kill $server' EXIT
for _ in $(seq 1 20); do curl -fsS "http://127.0.0.1:$porta/privacy.html" >/dev/null 2>&1 && break; sleep 0.3; done

stampa() {  # pagina, file
  "$chrome" --headless=new --no-sandbox --disable-gpu --no-pdf-header-footer \
    --run-all-compositor-stages-before-draw --virtual-time-budget=5000 \
    --print-to-pdf="sito/$2" "http://127.0.0.1:$porta/$1" >/dev/null 2>&1
  test -s "sito/$2" || { echo "::error::PDF non creato: $2"; exit 1; }
  echo "creato sito/$2 ($(wc -c <"sito/$2") byte)"
}
stampa privacy.html quadro-clinico-informativa-privacy.pdf
stampa termini.html quadro-clinico-termini-d-uso.pdf
# le versioni di prima, come sono state accettate: una pagina provvisoria, che non si pubblica
for v in informativa-beta-2026-12b informativa-beta-2027-01c termini-beta-2026-12; do
  cp "documentazione/01-legale/versioni/$v.html" sito/_versione.html
  stampa _versione.html "quadro-clinico-$v.pdf"
  rm -f sito/_versione.html
done
