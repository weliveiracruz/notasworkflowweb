# Regras para mudar este projeto

Leia antes de alterar qualquer código. Vale para pessoas e para assistentes.

## Testes em toda alteração
1. Antes de programar, escreva os casos de teste na nota do pedido.
2. Toda alteração de código traz pelo menos um teste novo. Correção de erro traz um teste que falha sem a correção.
3. Os testes anteriores continuam. Só mude ou retire um teste se o comportamento mudou a pedido, e escreva o motivo no relatório.
4. Rode a bateria completa em toda alteração, mesmo pequena: `node tests/run-all.mjs`.
5. Se algo falhar, corrija e rode a bateria inteira de novo, até tudo passar.
6. A PR nasce como rascunho. Só sai do rascunho com tudo passando no GitHub.
7. A `main` só muda depois do teste e do ok do Wellington.

## Relatório
- A bateria anota cada rodada em `reports/alteracoes/<data>-<branch>.json` e refaz o `.md` ao lado.
- Escreva no `.json`, à mão: `titulo`, `causas` (causa, de quem foi o erro e correção de cada falha), `retirados`, `alterados` e `naoTestado`. Depois: `node tests/relatorio.mjs`.
- As rodadas com falha ficam. O resumo vai para a nota do pedido.
- `node tests/regressao.mjs` confere se algum teste sumiu, se há teste novo e se o relatório está em ordem.

## Dados
- Abrir a ferramenta não pode mudar nenhum arquivo.
- Campo novo segue `docs/SDD.md`, seção 2.4.1, com teste de ida e volta pela versão anterior.

## Tela
- Layout: `docs/LAYOUT-ITAU.md`. Acessibilidade: WCAG 2.2 AA, tudo pelo teclado, com leitor de tela.
- Atualize `static/manual.html`, `CHANGELOG.md`, `docs/SDD.md` e `docs/SDD-TESTES.md`.
