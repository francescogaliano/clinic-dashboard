#!/usr/bin/env bash
# Scarica i due modelli quantizzati (copie identiche agli originali Xenova su Hugging Face,
# ripubblicate su npm) e ne verifica l'impronta SHA-256 contro quella ufficiale di Hugging Face.
# Se un'impronta non coincide, si ferma e cancella il file.
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d)
scarica() { curl -sfL -o "$tmp/$1.tgz" "$2"; mkdir -p "$tmp/$1"; tar -xzf "$tmp/$1.tgz" -C "$tmp/$1"; }
verifica() { echo "$2  $1" | sha256sum -c --quiet || { rm -f "$1"; echo "IMPRONTA DIVERSA: $1"; exit 1; }; }

scarica e5 https://registry.npmjs.org/dsh-plugin-discover-model/-/dsh-plugin-discover-model-0.1.0.tgz
scarica minilm https://registry.npmjs.org/@lemoncat7/dsh-partner-attention-model/-/dsh-partner-attention-model-1.0.0.tgz
mkdir -p modelli/e5 modelli/minilm
cp "$tmp"/e5/package/{model_quantized.onnx,tokenizer.json,tokenizer_config.json} modelli/e5/
cp "$tmp"/minilm/package/model.onnx modelli/minilm/model_quantized.onnx
cp "$tmp"/minilm/package/tokenizer.json modelli/minilm/
cp modelli/e5/tokenizer_config.json modelli/minilm/   # stesso tokenizzatore XLM-R, stessi simboli speciali
# impronte lette sulle pagine dei file di Hugging Face (Xenova/multilingual-e5-small e
# Xenova/paraphrase-multilingual-MiniLM-L12-v2, onnx/model_quantized.onnx) il 13/12/2026
verifica modelli/e5/model_quantized.onnx f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193
verifica modelli/minilm/model_quantized.onnx 66fc00f5f29afcaff34092e1bdd20008ca3918265a82fb9695a551e510cc4ebc
rm -rf "$tmp"
echo "modelli pronti e verificati"
