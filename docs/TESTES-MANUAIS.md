# Roteiro de testes manuais

O que os testes automáticos não alcançam: fala real dos leitores de tela, verificação ortográfica do sistema e OneDrive de verdade. Rodar a cada versão e registrar o resultado no relatório da versão.

| ID | Ambiente | Passos | Esperado |
| --- | --- | --- | --- |
| MAN-01 | NVDA + Chrome (Windows) | Abrir, Ctrl+Shift+F, digitar título, Enter, digitar 30 s | “Nova nota, caixa de diálogo”, “Título, editar”; ao criar, só “Conteúdo, edição multilinha” (sem aviso de criação); nenhuma fala do salvamento durante a digitação |
| MAN-06 | NVDA + Chrome | Abrir uma nota, digitar no Conteúdo e apertar Esc uma vez | “<título da nota>, diálogo” ao abrir; um Esc fecha a janela e o foco volta para a nota na tabela, falada uma vez |
| MAN-02 | NVDA + Chrome | Na Home, H pelas raias, T pelas tabelas e Ctrl+Alt+Setas pelas células; Alt+Shift+Seta para a direita no título de uma nota | Raias lidas como título com contagem; tabela anunciada com o nome da raia, linhas e colunas; ao mudar de coluna, o NVDA diz o título da nota e o nome da coluna; “Status atualizado para Em andamento” |
| MAN-03 | NVDA + Chrome | Digitar “ortografai” no Conteúdo com “Erros de ortografia” ligado | Palavra sublinhada; NVDA indica erro de ortografia; menu de contexto sugere a correção |
| MAN-04 | JAWS + Edge (Windows) | Notas, Pastas e cadernos: setas, Enter filtra as raias, F2, Delete; janela Mover para | Árvore lida com nível e posição; perguntas com Não como padrão |
| MAN-05 | VoiceOver + Safari (Mac) via Abrir Notas.command | Control+Shift+F, criar nota, busca com Control+Shift+B | Mesmos anúncios; atalho não conflita com o VoiceOver |
| MAN-06 | VoiceOver + Safari | Configurações > Aparência > Escuro; zoom de 200% | Contraste legível; sem rolagem horizontal |
| MAN-07 | Windows com alto contraste | Navegar por todas as telas | Bordas, foco e status visíveis |
| MAN-08 | Dois computadores, pasta no OneDrive | Editar notas diferentes nos dois; depois a mesma nota | Mudanças dos dois aparecem; conflito vira nota “(versão de …)” |
| MAN-09 | OneDrive | Excluir uma nota no computador A, abrir o B | A nota não volta |
| MAN-10 | Chrome | Fechar e reabrir o navegador | “Continuar com a pasta NotasWorkflowWeb” pede um clique e abre as notas |
| MAN-11 | Word e LibreOffice | Abrir o .docx exportado | Títulos no painel de navegação; listas e negrito corretos |
| MAN-12 | NotasWorkflowNVDA | Exportar dados aqui e importar no complemento, e o contrário | Notas, cadernos e pastas aparecem nos dois |
