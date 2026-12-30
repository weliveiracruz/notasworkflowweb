# Relatório de testes: Exportar projetos para o Excel (Configurações)

## Resultado final

- **Não passou:** 1 teste falhou, 568 passaram.
- Rodada 1, em 29/12/2026, 21:01, 12 minutos, computador de desenvolvimento.
- Versão do código: 6917b95.

## Testes novos (6)

- ACE-PEX exportar projetos: axe em Configurações com o resumo, resumo anunciado sem mover o foco
- FUN-PJ-09 Configurações: exportar projetos (Excel) com arquivados e anotações; sem projetos, avisa
- PEX-01 exportar: todos os projetos nas colunas do modelo e Arquivado, com a aba Anotações
- PEX-02 ida e volta: a planilha exportada volta pela importação com os mesmos campos
- PEX-03 texto maior que uma célula do Excel é cortado na planilha, com aviso
- PEX-04 importação entende a coluna Arquivado (Sim, Não e outro texto)

## Rodadas

1. 29/12/2026, 21:01: 568 passaram, 1 falhou (computador de desenvolvimento).

## Falhas e correções (1)

- **Conferência da regressão**
  - Falhou na rodada 1.
  - Causa: ainda não escrita.
  - Correção: ainda não escrita.
  - Ainda não passou.

## Testes alterados ou retirados

- Renomeado: PERF-PIM importar ${ROWS} projetos de uma planilha e gerar o modelo. Motivo: Não foi retirado: ganhou a medida de exportar os 2.000 projetos e o nome passou a ser “PERF-PIM importar ${ROWS} projetos de uma planilha, gerar o modelo e exportar”. As medidas de importar e do modelo continuam iguais.
- Alterado: PIM-05 projetos importados entram na ferramenta, aparecem nas listas e são gravados em projetos/. Motivo: motivo ainda não escrito.

## O que não foi testado

- Abrir a planilha exportada no Excel de verdade (Mac e Windows) e ouvir com o leitor de tela: os testes leem o arquivo pelo próprio leitor de .xlsx da ferramenta; é o teste do Wellington.
