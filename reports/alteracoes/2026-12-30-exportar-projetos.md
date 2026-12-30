# Relatório de testes: Exportar projetos para o Excel (Configurações)

## Resultado final

- **Passou:** 568 testes, nenhuma falha.
- Rodada 4, em 29/12/2026, 21:36, 11 minutos, GitHub.
- Versão do código: 3af2a11.

## Testes novos (6)

- ACE-PEX exportar projetos: axe em Configurações com o resumo, resumo anunciado sem mover o foco
- FUN-PJ-09 Configurações: exportar projetos (Excel) com arquivados e anotações; sem projetos, avisa
- PEX-01 exportar: todos os projetos nas colunas do modelo e Arquivado, com a aba Anotações
- PEX-02 ida e volta: a planilha exportada volta pela importação com os mesmos campos
- PEX-03 texto maior que uma célula do Excel é cortado na planilha, com aviso
- PEX-04 importação entende a coluna Arquivado (Sim, Não e outro texto)

## Rodadas

1. 29/12/2026, 21:01: 568 passaram, 1 falhou (computador de desenvolvimento).
2. 29/12/2026, 21:13: 567 passaram, 1 falhou (computador de desenvolvimento).
3. 29/12/2026, 21:25: 568 passaram (computador de desenvolvimento).
4. 29/12/2026, 21:36: 568 passaram (GitHub).

## Falhas e correções (2)

- **Conferência da regressão**
  - Falhou na rodada 1.
  - Causa: ainda não escrita.
  - Correção: ainda não escrita.
  - Passou na rodada 2.
- **FUN-DES-07 a pasta muda com a ferramenta aberta: o campo novo é percebido e mantido**
  - Falhou na rodada 2.
  - Causa: ainda não escrita.
  - Correção: ainda não escrita.
  - Passou na rodada 3.

## Testes alterados ou retirados

- Renomeado: PERF-PIM importar ${ROWS} projetos de uma planilha e gerar o modelo. Motivo: Não foi retirado: ganhou a medida de exportar os 2.000 projetos e o nome passou a ser “PERF-PIM importar ${ROWS} projetos de uma planilha, gerar o modelo e exportar”. As medidas de importar e do modelo continuam iguais.

## O que não foi testado

- Abrir a planilha exportada no Excel de verdade (Mac e Windows) e ouvir com o leitor de tela: os testes leem o arquivo pelo próprio leitor de .xlsx da ferramenta; é o teste do Wellington.
