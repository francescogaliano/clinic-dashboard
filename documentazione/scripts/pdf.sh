#!/bin/sh
# Crea un PDF per ogni documento in documentazione/pdf/. Uso, dalla cartella documentazione: sh scripts/pdf.sh <versione>
set -eu
VER="${1:-locale}"
mkdir -p pdf
for f in README.md 0*/*.md; do
  nome=$(basename "$f" .md); [ "$nome" = README ] && nome=00-indice
  pandoc "$f" -o "pdf/$nome.pdf" --pdf-engine=xelatex \
    -V mainfont="DejaVu Serif" -V monofont="DejaVu Sans Mono" -V geometry:margin=2.2cm -V fontsize=11pt \
    -V lang=it -V colorlinks=true -V pagestyle=plain -M subtitle-version="$VER"
done
