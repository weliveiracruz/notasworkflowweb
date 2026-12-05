#!/bin/bash
# Abre o Notas Workflow Web pelo servidor local (funciona no Safari, Chrome, Edge e Firefox).
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "O Node.js não está instalado. Instale em https://nodejs.org (versão LTS) e abra este atalho de novo."
  echo "Sem o Node.js, abra o arquivo index.html no Chrome ou no Edge."
  read -r -p "Pressione Enter para fechar."
  exit 1
fi
node servidor.mjs
