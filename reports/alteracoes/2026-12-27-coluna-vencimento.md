# Relatório de testes: Coluna Vencimento com verde, amarelo e vermelho

## Resultado final

- **Passou:** 523 testes, nenhuma falha.
- Rodada 2, em 27/12/2026, 13:11, 9 minutos, GitHub.
- Versão do código: ddd8af3.

## Testes novos (6)

- FUN-VEN-01 cada situação com o texto, a cor e a data; concluída só a data; sem data, traço
- FUN-VEN-02 definir, mudar, remover, desfazer e concluir: texto e cor acompanham, na tabela e na nota
- FUN-VEN-03 virada do dia com a ferramenta aberta: Home, foco no lugar, e a nota aberta
- FUN-VEN-04 data mudada em outro computador; Notas, Busca e projeto mostram a mesma etiqueta
- ACE-VEN etiquetas: axe nos dois temas, alto contraste com borda, 320 px
- UNI-VEN cor e texto do vencimento: limites da regra, virada de mês, de ano e 29 de fevereiro

## Rodadas

1. 27/12/2026, 12:50: 522 passaram, 1 falhou (computador de desenvolvimento).
2. 27/12/2026, 13:11: 523 passaram (GitHub).

## Falhas e correções (1)

- **PERF 10000 notas: abrir, busca, índice, digitação durante o salvamento, status, abrir nota, gravar, mesclar, memória (mediana de 3 execuções)**
  - Falhou na rodada 1.
  - Causa: máquina lenta, sem erro. Abrir uma nota levou 50,4 ms e o limite é 50. Medida à parte, 80 aberturas por vez e três vezes em cada versão, a oficial deu de 29 a 30 ms no pior caso e a nova, de 29 a 32.
  - Correção: Nenhuma no código. No GitHub, os 6 testes de desempenho passaram.
  - Passou na rodada 2.

## Testes alterados ou retirados

- Renomeado: FUN-COL-01 os sete cabeçalhos, na ordem, em todas as tabelas de notas. Motivo: São oito colunas agora, a pedido. O teste continua, com o nome novo.
- Renomeado: ACE-COL sete colunas: axe nos dois temas; título legível e nada cortado em 1366, 1024, 768 e 320 px. Motivo: São oito colunas agora, a pedido. O teste continua, com o nome novo.
- Alterado: ACE-04 contraste de todos os pares de tokens (claro e escuro), 1.4.3 e 1.4.11. Motivo: Confere também o contraste das três cores novas.
- Alterado: FUN-COL-02 o que cada célula mostra; traço quando não há; nada repetido abaixo do título. Motivo: O vencimento virou coluna, com etiqueta e data, a pedido; o teste procura nela, e não mais abaixo do título.
- Alterado: FUN-15 busca enquanto digita, sem tirar o foco do campo, com seta para baixo e Esc. Motivo: O vencimento virou coluna, com etiqueta e data, a pedido; o teste procura nela, e não mais abaixo do título.
- Alterado: FUN-TAB-01 Home e Notas mostram cada raia numa tabela, uma linha por nota, com Título, Status, Local, Alterada em e Ações. Motivo: O vencimento virou coluna, com etiqueta e data, a pedido; o teste procura nela, e não mais abaixo do título.
- Alterado: FUN-VC-01 Mais ações > Vence em… define a data; seção Vencimento depois das Tarefas; alterar e remover. Motivo: O vencimento virou coluna, com etiqueta e data, a pedido; o teste procura nela, e não mais abaixo do título.
- Alterado: FUN-VC-02 vencimento escrito nas tabelas da Home, de Notas e da Busca. Motivo: O vencimento virou coluna, com etiqueta e data, a pedido; o teste procura nela, e não mais abaixo do título.

## O que não foi testado

- Leitor de tela de verdade na coluna Vencimento (NVDA no Edge e VoiceOver no Mac): é o teste do Wellington.
- As cores no monitor dele, por alguém que enxergue a tela.
