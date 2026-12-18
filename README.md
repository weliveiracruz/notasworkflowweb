# Notas Workflow Web

Notas e tarefas em status (Backlog, Em andamento, Bloqueado, Concluído), cadernos e pastas, com cada nota num arquivo `.md` na pasta `notas` (pastas e cadernos são pastas do computador). As notas podem ser abertas e editadas em qualquer editor de texto, e a ferramenta percebe as mudanças. Com a pasta da ferramenta dentro do OneDrive, as notas ficam iguais em vários computadores. Na primeira abertura, o `notas-workflow-web.json` da versão anterior vira arquivos `.md`. Acessível (WCAG 2.2 A e AA), feito para teclado e leitores de tela, com as funcionalidades do complemento [NotasWorkflowNVDA](https://github.com/weliveiracruz/NotasWorkflowNVDA) 1.13.0.

## Usar

A ferramenta pronta é a pasta `dist/` (gerada por `npm run build`): `index.html`, `servidor.mjs`, `manual.html`, `Abrir Notas.command`, `Abrir Notas.cmd` e `LEIA-ME.txt`.

- **Chrome ou Edge**: abra o `index.html` e escolha a pasta da ferramenta.
- **Safari, Firefox ou qualquer navegador**: `node servidor.mjs` (ou os atalhos Abrir Notas), que abre `http://127.0.0.1:4810/`.

## Padrão visual

Todas as telas, atuais e novas, seguem [`docs/LAYOUT-ITAU.md`](docs/LAYOUT-ITAU.md): tokens em `src/css/tokens.css`, componentes em `src/css/app.css` e ícones em `icon()` (`src/ui/dom.js`). Tela nova entra nos testes LAY e no axe (seção 14 do documento).

## Desenvolver

```
npm install
npx playwright install chromium        # Safari e Firefox fora por enquanto: NWW_SAFARI=1 / NWW_FIREFOX=1
npm run build                          # gera dist/index.html (um arquivo só)
npm test                               # TODAS as suítes; grava reports/
npm run ganchos                        # liga os testes antes de commit e push
npm run release                        # roda tudo de novo e só então gera o .zip
```

| Pasta | Conteúdo |
| --- | --- |
| `src/core` | Núcleo sem DOM: modelo, marcação (com tabelas), busca, mesclagem, store, exportação, zip, notas em .md (`vault.js`) e importação de .md (`mdimport.js`) |
| `src/app` | Salvamento automático e sincronização com o arquivo |
| `src/storage` | Gravação das notas: arquivos `.md` na pasta do navegador ou pelo servidor local (`vault-storage.js`), ou só o navegador |
| `src/ui` | Interface: telas, árvores, janelas, atalhos, anúncios |
| `src/workers` | Busca e sincronização fora da tela principal |
| `src/css` | Tokens (cores Itaú) e componentes |
| `tests` | Unidade, funcional, acessibilidade, segurança e desempenho |
| `docs` | SDD, plano de testes e roteiro manual |

Documentos: [docs/ESPECIFICACAO.md](docs/ESPECIFICACAO.md) (especificação aprovada), [docs/SDD.md](docs/SDD.md), [docs/SDD-TESTES.md](docs/SDD-TESTES.md), [docs/TESTES-MANUAIS.md](docs/TESTES-MANUAIS.md), [CHANGELOG.md](CHANGELOG.md).

Licença GPL 2, como o NotasWorkflowNVDA. Autor: Wellington Cruz.
