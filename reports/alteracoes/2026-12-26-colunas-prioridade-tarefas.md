# Relatório de testes: Colunas Prioridade e Tarefas nas tabelas de notas

## Resultado final

- **Passou:** 517 testes, nenhuma falha.
- Rodada 3, em 26/12/2026, 02:42, 12 minutos, GitHub.
- Versão do código: d83a597.

## Testes novos (6)

- FUN-COL-01 os sete cabeçalhos, na ordem, em todas as tabelas de notas
- FUN-COL-02 o que cada célula mostra; traço quando não há; nada repetido abaixo do título
- FUN-COL-03 a coluna Tarefas acompanha a nota: marcar, incluir, excluir, desfazer e concluir tudo
- FUN-COL-04 mudança de outro computador nas duas colunas; prioridade não reconhecida vira traço e fica no arquivo
- FUN-COL-05 na lista Atrasadas, prioridade e status pelo teclado deixam o foco na lista; na raia, na raia
- ACE-COL sete colunas: axe nos dois temas; título legível e nada cortado em 1366, 1024, 768 e 320 px

## Rodadas

1. 26/12/2026, 02:07: 517 passaram (computador de desenvolvimento).
2. 26/12/2026, 02:27: 516 passaram, 1 falhou (GitHub).
3. 26/12/2026, 02:42: 517 passaram (GitHub).

## Falhas e correções (1)

- **ACE-COL sete colunas: axe nos dois temas; título legível e nada cortado em 1366, 1024, 768 e 320 px**
  - Falhou na rodada 2.
  - Causa: erro do programa. No celular (320 px), com a fonte mais larga do GitHub, a coluna Local ficava com 88 px, menos do que os 100 do teste.
  - Correção: A coluna Local ganhou uma largura mínima no celular. O teste passou a medir também com a fonte larga, para pegar isso sem depender do GitHub.
  - Passou na rodada 3.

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
