# Relatório de testes: Candidatos: histórico com data e etapa, e Enviar e-mail

## Resultado final

- **Passou:** 548 testes, nenhuma falha.
- Rodada 2, em 27/12/2026, 14:59, 13 minutos, GitHub.
- Versão do código: 0722029.

## Testes novos (25)

- FUN-HIS-01 nova anotação: título com data, hora e etapa, foco, aviso e arquivo; a entrevista digitada não se perde
- FUN-HIS-02 alterar, excluir e Ctrl+Z, um passo por vez; o foco nunca se perde
- FUN-HIS-03 data e hora mudadas; depois de agora dá erro no campo; vazia e Esc com texto
- FUN-HIS-04 mudar de etapa registra sozinho; Desfazer tira; ordem lembrada
- FUN-HIS-05 pela lista: Nova anotação no menu, a contagem embaixo do nome e o texto fora da lista
- FUN-HIS-06 anotação vinda de outro computador aparece sem mexer no foco nem no que se digita; fora da busca, da Home e da exportação
- FUN-HIS-07 lista e negrito na anotação; o Tab dá a volta por todos os campos da janela
- FUN-EMC-01 Enviar e-mail na tela e no menu da lista: só o endereço, foco no lugar e nenhum arquivo muda
- FUN-EMC-02 sem e-mail ou incompleto: avisa e leva ao campo E-mail; depois de salvar, envia
- SEC-HIS texto hostil no histórico aparece como texto e nada é executado
- ACE-HIS página, janela, erros e aviso de e-mail: axe nos dois temas, 320 px, alvos e níveis de título
- HIS-01 nova anotação: hora de agora e a etapa do momento, que não muda quando o candidato muda de etapa
- HIS-02 alterar guarda a data e a etapa; excluir volta ao mesmo lugar; desfazer cada um, até não sobrar nada
- HIS-03 data mudada: entra na ordem, com a etapa em que ele estava; depois de agora ou inválida dá erro
- HIS-04 mudança de etapa registrada sozinha; Desfazer tira só ela e guarda o que foi escrito depois
- HIS-05 no .md: seção legível depois da entrevista; ler e gravar não muda nenhum byte
- HIS-06 candidato sem histórico: o arquivo e o formato da pasta continuam iguais
- HIS-07 "Histórico" escrito na entrevista continua texto; escrito à mão com data vira anotação
- HIS-08 dois computadores: ficam as anotações dos dois, sem repetir na cópia da entrevista; na abertura também
- HIS-09 a versão anterior abre, muda e grava: nada se perde, e o histórico volta certo
- HIS-10 dados de uma versão mais nova na anotação, e uma etapa que esta não conhece, ficam guardados
- HIS-11 Lixeira, restaurar, JSON e excluir de vez: o histórico acompanha o candidato
- HIS-12 fora da busca; erros claros; só leitura não muda nada
- HIS-13 dados inválidos vindos de fora: só o que está certo entra
- EMC-01 endereço do e-mail: só o destinatário, codificado; nada vira cópia, assunto ou texto

## Rodadas

1. 27/12/2026, 14:46: 548 passaram (computador de desenvolvimento).
2. 27/12/2026, 14:59: 548 passaram (GitHub).

## Falhas e correções (0)

Nenhuma falha.

## Testes alterados ou retirados

- Alterado: DES-13 só leitura: as ações param e a nota aberta não se perde. Motivo: O teste usava o formato 5 como o de uma versão do futuro, e ele agora existe. Passou a usar o 9.

## O que não foi testado

- Abrir o Outlook de verdade: depende do programa de e-mail padrão de cada computador. É o teste do Wellington.
- Leitor de tela de verdade no Histórico (NVDA no Edge e VoiceOver no Mac): é o teste do Wellington.
