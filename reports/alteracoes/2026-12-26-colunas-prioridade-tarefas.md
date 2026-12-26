# Relatório de testes: Colunas Prioridade e Tarefas nas tabelas de notas

## Resultado final

- **Passou:** 517 testes, nenhuma falha.
- Rodada 1, em 26/12/2026, 02:07, 15 minutos, computador de desenvolvimento.
- Versão do código: 13c8aa0.

## Testes novos (6)

- FUN-COL-01 os sete cabeçalhos, na ordem, em todas as tabelas de notas
- FUN-COL-02 o que cada célula mostra; traço quando não há; nada repetido abaixo do título
- FUN-COL-03 a coluna Tarefas acompanha a nota: marcar, incluir, excluir, desfazer e concluir tudo
- FUN-COL-04 mudança de outro computador nas duas colunas; prioridade não reconhecida vira traço e fica no arquivo
- FUN-COL-05 na lista Atrasadas, prioridade e status pelo teclado deixam o foco na lista; na raia, na raia
- ACE-COL sete colunas: axe nos dois temas; título legível e nada cortado em 1366, 1024, 768 e 320 px

## Rodadas

1. 26/12/2026, 02:07: 517 passaram (computador de desenvolvimento).

## Falhas e correções (0)

Nenhuma falha.

## Testes alterados ou retirados

- Alterado: FUN-15 busca enquanto digita, sem tirar o foco do campo, com seta para baixo e Esc. Motivo: Prioridade e Tarefas viraram colunas, a pedido; o teste procura nelas, e não mais abaixo do título.
- Alterado: FUN-TAB-01 Home e Notas mostram cada raia numa tabela, uma linha por nota, com Título, Status, Local, Alterada em e Ações. Motivo: Prioridade e Tarefas viraram colunas, a pedido; o teste procura nelas, e não mais abaixo do título.
- Alterado: FUN-TF-01 tarefas na nota: Nova tarefa pelo botão, várias seguidas, marcar, F2, Delete com Desfazer e ordem. Motivo: Prioridade e Tarefas viraram colunas, a pedido; o teste procura nelas, e não mais abaixo do título.
- Alterado: FUN-TF-02 mover para Concluído com tarefas abertas pergunta, pelos quatro caminhos; Cancelar não muda nada; Ctrl+Z volta tudo. Motivo: Prioridade e Tarefas viraram colunas, a pedido; o teste procura nelas, e não mais abaixo do título.
- Alterado: FUN-TF-04 tarefa marcada por fora no .md aparece na ferramenta; a busca acha a nota pela tarefa. Motivo: Prioridade e Tarefas viraram colunas, a pedido; o teste procura nelas, e não mais abaixo do título.
- Alterado: FUN-PRI-01 pelo campo da nota: escrita no arquivo e na lista; Sem prioridade tira. Motivo: Prioridade e Tarefas viraram colunas, a pedido; o teste procura nelas, e não mais abaixo do título.
- Alterado: FUN-PRI-02 Alt+Shift+1 a 5 no cartão, sem abrir a nota: anúncio, foco no lugar e Desfazer; em campo de texto não age. Motivo: Prioridade e Tarefas viraram colunas, a pedido; o teste procura nelas, e não mais abaixo do título.
- Alterado: FUN-PRI-04 aparece na busca; valor não reconhecido é mostrado na nota; atalho pode ser trocado. Motivo: Prioridade e Tarefas viraram colunas, a pedido; o teste procura nelas, e não mais abaixo do título.

## O que não foi testado

- Leitor de tela de verdade descendo pelas colunas (NVDA no Edge e VoiceOver no Mac): é o teste do Wellington.
