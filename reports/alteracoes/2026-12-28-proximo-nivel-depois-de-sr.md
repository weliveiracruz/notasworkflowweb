# Relatório de testes: Próximo nível escolhido depois de SR

## Resultado final

- **Passou:** 562 testes, nenhuma falha.
- Rodada 3, em 27/12/2026, 21:37, 14 minutos, GitHub.
- Versão do código: 0722367.

## Testes novos (14)

- ACE-PNI próximo nível depois de SR: axe nos dois temas, alvos de 24 px, títulos e 320 px
- FUN-PNI-01 escolher, trocar, limpar e desfazer só com o teclado; foco, aviso, arquivo e recarregar
- FUN-PNI-02 nível sem cadastro, valor não reconhecido, mudança de nível e só leitura
- FUN-PNI-03 copiar para a conversa, com e sem escolha; nada fora da página da pessoa
- PNI-01 em SR nada vem escolhido, com ou sem Spec no cargo; os outros níveis seguem a ordem do cargo
- PNI-02 nomes aceitos para SR e para a escolha
- PNI-03 de onde vêm as expectativas: o próprio cargo, depois o de gestão; sem cadastro, a escolha fica
- PNI-04 trocar guarda o que foi marcado em Outros níveis; limpar e desfazer, um passo por vez
- PNI-05 sair de SR guarda a escolha, sem efeito; ao voltar, ela reaparece; o cadastro não muda
- PNI-06 no _pessoa.md: ida e volta; sem escolha, nenhum byte muda; o formato só sobe com a escolha
- PNI-07 a versão anterior confere a linha sem conhecê-la, e o que ela regravar volta certo
- PNI-08 valor não reconhecido fica no arquivo até haver uma escolha, e o Desfazer o traz de volta
- PNI-09 dois computadores: vale a alteração mais recente; junto de campos mais novos, nada se perde
- PNI-10 só neste navegador guarda a escolha, inclusive a que a versão anterior guardou; só leitura não muda nada

## Rodadas

1. 27/12/2026, 21:14: 562 passaram (computador de desenvolvimento).
2. 27/12/2026, 21:26: 562 passaram (computador de desenvolvimento).
3. 27/12/2026, 21:37: 562 passaram (GitHub).

## Falhas e correções (0)

Nenhuma falha.

## Testes alterados ou retirados

- Alterado: FUN-NIV-01 escrever por cargo, marcar a situação, ligar anotação, mudar de nível, copiar e desfazer. Motivo: Em Sênior, a pedido, o próximo nível é escolhido, e a frase do último nível não aparece mais. O teste procura o campo; a frase é conferida em FUN-PNI-01, com alguém em Spec.
- Alterado: NIV-02 o mesmo nível em dois cargos; nível atual e próximo pela ordem do cargo; último nível. Motivo: Pelo mesmo motivo, Sênior deixou de contar como último nível. O último nível é conferido em PNI-01, com Spec.

## O que não foi testado

- Leitor de tela de verdade no campo Próximo nível (NVDA no Edge e VoiceOver no Mac): é o teste do Wellington.
