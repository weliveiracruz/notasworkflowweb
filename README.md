# Notas Workflow Web

Notas e tarefas em status (Backlog, Em andamento, Bloqueado, Concluído), cadernos e pastas, num único arquivo `.json` no computador. Com a pasta da ferramenta dentro do OneDrive, as notas ficam iguais em vários computadores. Acessível (WCAG 2.2 A e AA), feito para teclado e leitores de tela, com as funcionalidades do complemento [NotasWorkflowNVDA](https://github.com/weliveiracruz/NotasWorkflowNVDA) 1.13.0.

## Usar

A ferramenta pronta é a pasta `dist/` (gerada por `npm run build`): `index.html`, `servidor.mjs`, `manual.html`, `Abrir Notas.command`, `Abrir Notas.cmd` e `LEIA-ME.txt`.

- **Chrome ou Edge**: abra o `index.html` e escolha a pasta da ferramenta.
- **Safari, Firefox ou qualquer navegador**: `node servidor.mjs` (ou os atalhos Abrir Notas), que abre `http://127.0.0.1:4810/`.

## Desenvolver

```
npm install
npx playwright install chromium        # webkit e firefox para testar Safari e Firefox
npm run build                          # gera dist/index.html (um arquivo só)
npm test                               # TODAS as suítes; grava reports/
npm run ganchos                        # liga os testes antes de commit e push
npm run release                        # roda tudo de novo e só então gera o .zip
```

| Pasta | Conteúdo |
| --- | --- |
| `src/core` | Núcleo sem DOM: modelo, marcação, busca, mesclagem, store, exportação, zip |
| `src/app` | Salvamento automático e sincronização com o arquivo |
| `src/storage` | Gravação do `.json`: pasta do navegador, servidor local ou só o navegador |
| `src/ui` | Interface: telas, árvores, janelas, atalhos, anúncios |
| `src/workers` | Busca e sincronização fora da tela principal |
| `src/css` | Tokens (cores Itaú) e componentes |
| `tests` | Unidade, funcional, acessibilidade, segurança e desempenho |
| `docs` | SDD, plano de testes e roteiro manual |

Documentos: [docs/ESPECIFICACAO.md](docs/ESPECIFICACAO.md) (especificação aprovada), [docs/SDD.md](docs/SDD.md), [docs/SDD-TESTES.md](docs/SDD-TESTES.md), [docs/TESTES-MANUAIS.md](docs/TESTES-MANUAIS.md), [CHANGELOG.md](CHANGELOG.md).

Licença GPL 2, como o NotasWorkflowNVDA. Autor: Wellington Cruz.
