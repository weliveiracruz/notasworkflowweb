@echo off
rem Abre o Notas Workflow Web pelo servidor local.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo O Node.js nao esta instalado. Instale em https://nodejs.org e abra este atalho de novo.
  echo Sem o Node.js, abra o arquivo index.html no Chrome ou no Edge.
  pause
  exit /b 1
)
node servidor.mjs
