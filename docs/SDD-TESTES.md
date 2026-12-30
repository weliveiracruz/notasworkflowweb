# SDD de testes do Notas Workflow Web

Todas as suítes rodam em toda alteração (`npm test`, ganchos de commit e push, integração contínua) e a versão só é aceita com **zero falhas**. O histórico fica em `reports/execucoes.json` e o resumo em `reports/ULTIMA-EXECUCAO.md`.

As regras para toda alteração estão em [`CLAUDE.md`](../CLAUDE.md). O último passo da bateria, a **Conferência da regressão** (`tests/regressao.mjs`), compara a branch com a `main` e reprova se um teste sumiu ou foi desligado sem motivo escrito, se o código mudou sem teste novo ou se falta o relatório. O relatório de cada alteração fica em `reports/alteracoes/` (`tests/relatorio.mjs`). Para o GitHub bloquear o merge, siga [`PROTECAO-DA-MAIN.md`](PROTECAO-DA-MAIN.md).

## 1. Suítes

| Suíte | Arquivos | Ferramenta | Critério |
| --- | --- | --- | --- |
| Unidade (UNI) | `tests/unit/*.test.mjs` | `node:test` | Zero falhas e cobertura de linhas do núcleo ≥ 90% |
| Funcional (FUN) | `tests/e2e/funcional.spec.mjs` | Playwright (Chromium; Safari e Firefox fora por enquanto, voltam com `NWW_TODOS_NAVEGADORES=1` mais `NWW_SAFARI=1` / `NWW_FIREFOX=1`) | Zero falhas |
| Acessibilidade (ACE) | `tests/a11y/acessibilidade.spec.mjs` | `@axe-core/playwright` (wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa) + verificações próprias | Zero violações |
| Segurança (SEG) | `tests/security/seguranca.spec.mjs` | Playwright, Node, `npm audit` | Zero falhas, nenhum alerta alto |
| Desempenho (PERF) | `tests/perf/desempenho.spec.mjs` | Playwright, Long Tasks API, `gerar-massa.mjs` | Mediana de 3 execuções dentro de todos os limites |

## 2. Casos

### Unidade (UNI)

| ID | Caso |
| --- | --- |
| UNI-01 a 05 | Status, criação de nota, validação de dados, filtros, concluídas em 15 dias |
| UNI-06 a 10 | Marcação ↔ HTML sem perda, HTML hostil, HTML do web, formatação, analisador |
| UNI-11 a 14, 44, 45 | Busca: normalização, frases, relevância, prefixo, trecho, índice incremental, filtros, compactação, outros alfabetos |
| UNI-15 a 21, 40 a 42 | Store: criar, editar, status, ordem, pastas e cadernos, exclusão em cascata, Lixeira, desfazer |
| UNI-22 a 26, 28, 47 | Mesclagem completa e parcial: versão mais recente, exclusões, conflito vira cópia, ordem, importação |
| UNI-27 | Datas no formato brasileiro |
| UNI-30 a 35, 46 | Exportação Markdown, HTML e Word, zip, nomes de arquivo, zip comprimido |
| UNI-43, 48 | Modelo (tags, marcas, Lixeira, ids) e HTML de páginas comuns |
| UNI-50, 51, 52 | Planilha: modelo legível; linhas do Excel (textos compartilhados, texto rico, quebras de linha, zip comprimido) viram notas sem perder texto; pastas e cadernos existentes usados e os que faltam criados; título longo, status desconhecido, colunas extras e .json em lista |
| PES-01 a 08 | Pessoas: cadastro só com o nome, nome repetido, ordem alfabética, alterar mantém vínculos e anotações, arquivar/reativar/desfazer, cadernos em várias pessoas, caderno excluído e restaurado, ordem das anotações (critério 11), mesclagem, arquivos em `pessoas/` (criada só no primeiro cadastro, nada em `notas/`), mudanças feitas por fora e validação de caminhos do servidor |
| CAC-01 a 05 | Abrir rápido: diferenças entre o cache e a pasta (a pasta vale, menos o que mudou aqui desde a abertura; conflito vira cópia; excluída aqui não volta), pastas, cadernos, pessoas e ordem pela conferência, cache de outra pasta ignorado, segunda abertura sem ler arquivo nenhum, conferência lendo só os arquivos mudados, gravar logo ao abrir espera a conferência |
| SQ-09 | Renomear squad ou cargo muda nas pessoas (sem diferenciar maiúsculas), com data nova; salvar sem mudar o nome não mexe em ninguém |
| SQ-08 | Empresas: criar sem duplicar, renomear leva as pessoas, nome de outra empresa recusado, squads da empresa, excluir sem mexer nas pessoas e Desfazer |
| SQ-07 | Empresa: lista sem duplicar, contagem por empresa (Sem empresa por último), `_pessoa.md` de antes do campo não conta como mudado |
| SQ-01 a 05 | Squads e cargos: papéis novos e reaproveitados (mesmo nome sem duplicar), níveis em ordem, alterar, excluir e Desfazer, sugestões da pessoa filtradas pelo squad e pelo cargo, mesclagem entre computadores, dados inválidos descartados, um `.md` por lista (`_squads.md`, `_papeis.md`, `_cargos.md`, `_niveis.md`), legível, e nada em `notas/`; edição por fora (linha nova, squad renomeado, nível apagado, papel citado e ausente da lista) |
| UNI-49 | Atalhos padrão Ctrl+Shift+F e Ctrl+Shift+B, migração dos antigos e combinações do navegador recusadas |

### Funcional (FUN)

| ID | Caso |
| --- | --- |
| FUN-PES-01 | Pessoas no menu de todas as telas, entre Notas e Lixeira (sem Organizar); Alt+Shift+P; salvar sem nome mostra o erro e mantém os outros campos; cadastro só com o nome; ordem alfabética; colunas; nome repetido salva e avisa; Esc cancela (critérios 1 a 4) |
| FUN-PES-02 | F2 abre Alterar preenchido; alterar mantém cadernos e anotações; Arquivar sem pergunta, foco na próxima, Desfazer; Arquivadas com tudo completo e “Pessoa arquivada”; Reativar; filtro Squad e Sem squad (critérios 5 e 6) |
| FUN-PES-03 | Vincular três cadernos de uma vez (agrupados por pasta); notas no mesmo lugar; caderno em duas pessoas e desvincular de uma; Notas mostra Pessoas vinculadas do caderno escolhido na árvore; renomear, mover, excluir e restaurar o caderno; nome do caderno abre Notas filtrada (critérios 7 a 9) |
| FUN-PES-04 | Nova anotação com foco no Texto e data de hoje; só naquela pessoa; 10/12, 01/12 e 15/12 mostradas em ordem; Mais recentes primeiro; trocar a data reposiciona sem tirar o foco; Delete com confirmação, Lixeira e restaurar (critérios 10 a 12) |
| FUN-PES-05 | Reabrir mostra tudo; arquivos em `pessoas/`; nada em `notas/`, na Home, em Notas nem na busca (critérios 13 e 14) |
| PES-TP, FUN-PES-TP | Tipo de pessoa (Time, Pares e parceiros, Mentor, Mentorado): criar, alterar, filtrar com anúncio; no `.md` só quando não é Time; arquivos antigos iguais |
| ACE-20 a 22 | Pessoas: axe WCAG 2.2 A/AA na lista, na pessoa, nas janelas e em Notas com pastas e cadernos; alvos de 24 px; refluxo em 320 px; títulos sem pular nível; fluxo completo só com o teclado, com ordem de Tab e foco conferidos (critério 15) |
| FUN-CACHE-01 | Abrir de novo pelo cache (IndexedDB de verdade); nota editada, apagada e criada por fora com a ferramenta fechada aparecem depois da conferência, com aviso; a apagada não volta para a pasta |
| FUN-CACHE-02 | Editar e gravar logo ao abrir pelo cache: a gravação espera a conferência; a mudança feita no outro computador e a edição daqui ficam nos arquivos |
| FUN-SQ-01 | Novo squad ao lado de Nova pessoa; erro sem nome; papéis novos com Enter (sem fechar a janela) e Remover; outro squad marca papel existente e reaproveita pelo nome; tela Squads; F2 altera; Excluir e Desfazer; gravado na pasta |
| FUN-SQ-02 | Novo cargo com níveis (o digitado sem Enter também entra); outro cargo reaproveita níveis; tela Cargos com os níveis em ordem; na pessoa, Nível sugere os níveis do cargo e Papel os do squad, com texto livre |
| FUN-SQ-03 | Empresa em Nova pessoa e Alterar; empresa nova entra na lista e é sugerida; escrita diferente não duplica; escolher o squad mostra e anuncia o total de pessoas e as empresas; coluna Empresas na tela Squads; gravado no `_pessoa.md` e em `_empresas.md` |
| FUN-SQ-04 | Nova empresa ao lado de Novo cargo; erro sem nome; mesmo nome não duplica; sugerida na pessoa; tela Empresas (Pessoas, Squads); renomear leva as pessoas e recusa nome existente; Excluir e Desfazer; gravado |
| FUN-AC-01 a 03 | Acordeão da coluna Pessoas em Squads, Cargos e Empresas: fechado mostra “N pessoas” e o lugar para o leitor de tela; Enter abre, Espaço fecha; lista em ordem com papel, nível ou squad; link abre o cadastro; sem pessoas só “0”; incluir pela tela Pessoas cria o acordeão; com ele aberto, incluir, mudar e arquivar atualizam número e lista, continua aberto e o foco fica. ACE-AC: axe fechado e aberto, alvos de 24 px, foco visível e 320 px nas três telas |
| FUN-AC-04 e 05 | Só um acordeão aberto nas três telas: abrir outro (teclado e clique) fecha o anterior, foco e linha visível no que abriu; fechar e abrir de novo o mesmo; com um aberto, incluir e arquivar mantém só ele; com uma lista grande em cima, a linha de baixo continua visível. ACE-AC2: expandido/recolhido na árvore de acessibilidade, axe e 320 px |
| FUN-PJ-01 a 07 | Projetos: cadastrar com todos os campos (vários squads, Nova sprint na janela) e só com o título; título obrigatório; F2, Cancelar e Desfazer; gravado em projetos/. Filtros sozinhos e combinados, legenda, cartões, busca sem acento, Limpar filtros e filtros lembrados. Status pelo menu e pela página, Concluído sai dos ativos com o foco na linha seguinte, arquivar com Delete e reativar. Releases e Sprints: criar, repetido, renomear (leva ao projeto), excluir com pergunta e Desfazer, acordeão. Página: squads com pessoas, cadernos e notas por status, vincular e desvincular, anotações. Alt+Shift+J, menu e Criar… em várias telas. Editado por fora no .md. PRJ-01 a 07 no núcleo e no servidor; ACE-PJ (axe, alvos, erro ligado ao campo, 320 px); LAY com as telas novas; PERF-PJ com 2.000 projetos e 100 mil notas |
| FUN-PJ-08, PIM-01 a 05, ACE-PIM, PERF-PIM | Importar projetos de uma planilha (Configurações): modelo com a aba Projetos como tabela do Excel, listas de opções em Status, Prioridade, Esforço e Impacto, Instruções e Listas; planilha gravada por outro programa (openpyxl) com a aba Projetos fora da primeira posição; regras de cada coluna (ponto e vírgula, Pasta / Caderno, squad não cadastrado fica em branco com o nome na descrição, título repetido entra como outro projeto, valores desconhecidos guardados, colunas a mais, fora de ordem e sem acento, título longo, limite de 20.000 linhas, sem coluna Título); resumo; gravação em projetos/; tela Projetos; Desfazer; arquivo errado; axe e 320 px com o resumo; 2.000 linhas em até 3 s |
| FUN-PJ-09, PEX-01 a 04, ACE-PEX, PERF-PIM | Exportar projetos (Configurações): todos os projetos nas colunas do modelo e Arquivado, ativos em ordem alfabética e arquivados no fim, squads e cadernos com ponto e vírgula e Pasta / Caderno, aba Anotações com a data; ida e volta pela importação com os mesmos campos; texto maior que uma célula do Excel cortado com aviso; importação entende a coluna Arquivado; sem projetos, aviso; nome do arquivo com a data; resumo anunciado com o foco no botão; axe; 2.000 projetos em até 1,5 s |
| LAY-11 a LAY-16 | Ajuste fino de layout (LAYOUT-ITAU.md, seção 15): nenhuma tela escreve null/undefined (1280 e 375 px); coluna Ações alinhada (texto na mesma borda do título, “…” no mesmo eixo, nada passa da tabela); botão de texto alinhado ao conteúdo com 44 px; cartões até 120 px, mesma altura e 5/3/2 colunas; no celular título com 12 rem e filtros na largura toda; barra de formatação numa linha; linha de situação alinhada; cartão de filtros com espaço igual; parágrafos e dicas até 80 caracteres por linha |
| FUN-AR-01 a 04 | Nova anotação de qualquer tela: atalho em 7 telas e com uma nota aberta, foco em Pessoa, cada anotação só na pessoa escolhida e gravada na pasta dela; Criar… > Anotação para uma pessoa…, sem texto não cria nada; na tela da pessoa ela vem escolhida, foco no Texto, lista dela atualiza; atalho na lista e em Configurações, combinação reservada recusada; combobox vivo (nova aparece, arquivada some, escolha fica); sem pessoa avisa sem perder texto; trocar pessoa move. UNI-AR e PES-AR no núcleo; ACE-AR no axe (vazia, com erro, preenchida, 320 px) |
| ACE-23 | Squads e cargos: axe WCAG 2.2 A/AA na tela Pessoas, nas janelas (também com erro) e nas telas Squads e Cargos; alvos de 24 px; refluxo em 320 px |
| ACE-19 | Campo Buscar notas: nome “Buscar notas” sem descrição (conferido na árvore de acessibilidade do Chrome); região de pesquisa sem nome repetido; resultados continuam anunciados |
| ACE-18 | Campo Conteúdo: nome acessível só “Conteúdo”, sem descrição; dica de marcação visível abaixo do campo |
| FUN-IM-01 | Configurações: baixar o modelo (.xlsx legível), importar planilha e .json com notas nas pastas e cadernos certos e texto igual; arquivo errado dá erro claro sem importar nada |
| FUN-CT-01 | Na Home, “N notas nesta visualização” ao lado de “Salvo em”: sem as concluídas há mais de 15 dias, segue exclusões e o filtro Mostrar, continua com a nota aberta, some nas outras telas |
| FUN-MD-01 | Nota em janela modal com o nome da nota; Tab preso na janela; Esc no Conteúdo grava e fecha; foco volta uma vez só à linha; Fechar e Voltar do navegador também fecham |
| FUN-MD-02 | Com a nota aberta, Ctrl+Shift+B fecha e vai para a busca; endereço da nota abre a janela sobre a Home |
| FUN-CR-01 | Botão Criar… no topo de todas as telas (e na nota) com Nota, Caderno, Pasta e Nota a partir de documento; em Notas, o caderno nasce na pasta escolhida na árvore |
| FUN-ST-01 | Topo com só “Salvo em DD/MM/AAAA às HH:MM”, sem nome do arquivo; nota com “Salva em …” |
| FUN-01 | Primeiro uso cria o arquivo e mostra a Home vazia |
| FUN-SC-04 | Ctrl+Shift+F abre a Nova nota e Ctrl+Shift+B a busca; preferências com os atalhos antigos passam para os novos, sem mexer nos trocados pela pessoa |
| FUN-SC-01 a 03 | Atalho de nova nota em todas as telas, dentro de campos, no meio da digitação (grava antes, Esc volta ao cursor exato) e bloqueado com confirmação aberta |
| FUN-02, 02b | Nova nota com status, pasta e caderno novos sem perder o título; erro de título vazio |
| FUN-AS-01 a 03 | Salvamento a cada 5 s por 30 s de digitação sem mexer no foco, no cursor nem anunciar; fechar a aba logo após digitar; falha de gravação |
| FUN-DT-01 | Data da última atualização na tela da nota; mudar a ordem não muda a data |
| FUN-TAB-01 | Home e Notas: uma tabela por raia, raias uma embaixo da outra, colunas Título, Status, Local e Ações, título como cabeçalho da linha |
| FUN-TAB-02 | Notas: árvore Pastas e cadernos só com pastas e cadernos; Enter mostra as notas do item nas raias; F2 renomeia a nota |
| FUN-HC-01, 02 | Home: Mostrar vários cadernos (marcar todos, deixar um de fora, erro sem nenhum, lembrado ao recarregar e em Notas, um só vira Caderno); caderno excluído sai do filtro. UNI-HC-01 no núcleo |
| FUN-OR-01 | Ordem das raias: Mais novas, Mais antigas, Alteradas recentemente e Manual; foco fica no campo; Ctrl+Shift+Seta avisa numa ordem automática e o menu não tem Subir/Descer; lembrada ao recarregar e igual em Notas. UNI-OR-01 no núcleo |
| FUN-AV-01, 02 | Desfazer e alerta do topo somem sozinhos (tempo encurtado no teste), sem mexer no foco; esperam com o foco no botão; sem o encurtamento, continuam visíveis nos primeiros segundos; faixa vazia some. UNI-AV-01: 20 s por padrão |
| FUN-ST-02 | Menu Ações: Mover para os quatro status, atual desativado com “(status atual)” e sem efeito; Backlog direto para Concluído e Concluído para Bloqueado; anúncio, Desfazer, foco na nota e Ctrl+Z |
| FUN-DT-02 | Coluna Alterada em na Home, em Notas e na Busca; data e `datetime` certos; muda ao mudar a nota. FUN-TAB-01 confere a coluna nova |
| FUN-TF-01 a 04 | Tarefas: incluir várias com Enter, marcar, F2, ordem, Delete e Ctrl+Z, gravação `## Tarefas`, progresso na tabela; Concluído com tarefas abertas pelos quatro caminhos (Cancelar, Esc, Concluir, Ctrl+Z); nota Concluída não desmarca e a tarefa nova entra marcada; tarefa marcada por fora e busca pela tarefa. UNI-TF-01 a 03 no núcleo; ACE-TF no axe |
| FUN-VC-01 a 04 | Vencimento: Vence em… com erro sem data, seção depois das Tarefas, alterar e remover, `vence_em` no .md; textos nas tabelas da Home, Notas e Busca; cartão e lista Atrasadas e próximos 7 dias sem concluídas; sem atrasadas o cartão avisa; data mudada por fora; Ordem Vencimento mais próximo. UNI-VC-01 a 04 no núcleo; ACE-VC no axe e 320 px; LAY-07 com cinco cartões |
| FUN-FX-01 a 05 | Fixadas: fixar pela nota e pelo menu Ações, seção acima dos cartões com o local, `fixada: N` no .md; ordem com Ctrl+Shift+Setas e pelo menu, Subir desativado na primeira, desafixar com foco na próxima e Desfazer; limite de 10 com aviso; item Notas fixadas em Mostrar… e na árvore; fixada e desafixada por fora no .md. UNI-FX-01 e 02 no núcleo; ACE-FX no axe, alvos e 320 px; LAY-08 a 10 com fixadas |
| FUN-NT-01 | Sem Organizar no menu; Alt+Shift+O leva à árvore em Notas; pastas abertas lembradas ao recarregar; Ctrl+Shift+Seta muda a ordem das pastas |
| FUN-SP-01 | Verificação ortográfica em todos os campos e configurável |
| FUN-HM-01 | Concluído só dos últimos 15 dias; resumo e atalho de resumo |
| FUN-07, RF09, 09, 08, 27 | Status, ordem, excluir, trabalhar a pilha, desfazer |
| FUN-05, 11, 10, 14 | Formatação, mover, filtro Mostrar com ordem das pastas, excluir pasta em cascata pela árvore de Notas |
| FUN-15 | Busca enquanto digita, foco no campo, setas, Esc, frase, filtros; resultados numa tabela com Título, Status, Local e Ações |
| FUN-17, 19, 20 | Importar e exportar dados, exportar como documento, ler .docx e .eml |
| FUN-SY-01/02/03 | Dois computadores: mescla, cópia de conflito, exclusão que não volta |
| FUN-CORRUPT | Arquivo danificado guardado e cópia de segurança usada |
| FUN-LISTA, CONFIG | Tela Notas com Mostrar mais; intervalo e atalhos configuráveis |
| FUN-MODO-A, MODO-C | Pasta escolhida pelo navegador; só o navegador |

### Modelos de nota (MOD, FUN-MO, ACE-MO)

| ID | Caso |
| --- | --- |
| MOD-01, 02 | Salvar, substituir, renomear, excluir e desfazer; a nota criada é uma cópia; nota vazia e nome repetido recusados |
| MOD-03 | `.md` do modelo: ida e volta, nomes iguais no disco, arquivo novo, copiado e apagado por fora |
| MOD-04, 05 | Mesclagem entre computadores; exportar e importar dados |
| MOD-06, 07 | Pasta `modelos/` pelo servidor local: criada só no primeiro modelo, edição por fora, caminhos recusados |
| FUN-MO-01 a 03 | Salvar e usar só com o teclado; substituir; tela Modelos |
| ACE-MO | axe, alvos de 24 px e 320 px na tela e nas janelas |

### Notas de 24/12/2026 (Pessoas, Projetos, anexos, links e editor)

| ID | Caso |
| --- | --- |
| FUN-NAV-01, 02 | Só neste navegador: todas as listas voltam ao recarregar, e a exportação continua sem elas; links internos na mesma janela, também por file:// |
| TIP-01 a 09, FUN-TIP-01, 02, ACE-TIP | Tipos de anotação: listas separadas, arquivos antigos iguais, criar, renomear, excluir, filtros, contagem, cópia |
| BAN-01, FUN-BAN-01 | Busca nas anotações: acentos, frase, filtros, foco, 5 mil em até 50 ms, busca do topo sem Pessoas |
| AGE-01 a 06, FUN-AGE-01, 02, ACE-AGE | Próxima conversa: arquivos, encerrar, cancelar, adiados, mesclagem, privacidade |
| NIV-01 a 07, FUN-NIV-01, ACE-NIV | Expectativas por cargo e nível, situação, exemplos, mudança de nível, edição por fora |
| PNI-01 a 10, FUN-PNI-01 a 03, ACE-PNI | Próximo nível depois de SR: nomes aceitos, de onde vêm as expectativas, trocar, limpar e desfazer, sair de SR, `.md`, versão anterior, dois computadores, valor não reconhecido, cópia, só leitura, privacidade |
| CAN-01 a 12, FUN-CAN-01 a 03, ACE-CAN | Candidatos: cargo e nível de Pessoas > Cargos, etapas, contratar e desfazer, repetidos, busca, exclusão de vez, privacidade |
| EML-01, 02, FUN-EML-01, 02 | E-mail: HTML com estilo na marca, assunto, nota vazia, cópia negada |
| ANX-01 a 06, FUN-ANX-01, 02, SEG-ANX, ACE-ANX | Anexos: seção no .md, limpeza só com certeza, pasta, servidor e navegador, caminhos e tipos recusados |
| LNK-01 a 04, FUN-LNK-01, 02 | Links: ida e volta, endereços hostis, citada em com 50 mil notas, Lixeira, voltar para a nota anterior |
| EDT-01 a 04, FUN-EDT-01 a 06, ACE-EDT, PERF-EDT | Editor: 4 mil textos sorteados e os documentos do projeto sem nenhuma diferença, digitar, tabelas, colar, alternar, 1 MB |

### O que a versão não conhece (DES)

| ID | Caso |
| --- | --- |
| DES-01 | Pasta comum: nenhum campo novo nos arquivos, nada regravado |
| DES-02, 03 | Pasta de uma versão mais nova inventada: abrir e gravar não muda um byte; mudar um item de cada tipo muda só o arquivo dele e mantém o que era desconhecido |
| DES-04, 05 | Seções do cadastro da pessoa e da pasta; dados e linhas soltas nas listas |
| DES-06, 07 | Controle, Lixeira, exclusões, arquivos com sublinhado; restaurar, desfazer, renomear e mover |
| DES-08, 09 | Valores não reconhecidos; campo escrito e apagado à mão |
| DES-10, 11 | Mesclagem entre dois computadores, importação e JSON (exportação e só navegador) |
| DES-12, 13 | Texto hostil ou quebrado; só leitura |
| DES-14 | Situações, assuntos e anexos com dados a mais; diário e exportação |
| DES-15, 16 | Pasta gravada pela versão oficial de 25/12/2026 (`tests/fixtures/pasta-oficial`): nada regravado; mudar uma nota grava só ela |
| DES-17 a 21 | Dois computadores: cada um muda uma coisa, os dois mudam a mesma nota, a versão nova muda um campo com a antiga aberta, aviso uma vez só, só leitura no meio do uso |
| DES-22 a 25 | 400 cabeçalhos sorteados; variações conhecidas de escrita; BOM, fim de linha do Windows, campo repetido; campo de 450 KB |
| DES-26 a 29 | Excluir e restaurar uma pasta inteira; renomear squad, cargo e tipo; arquivar, vincular e concluir; item novo não herda campos |
| DES-30 a 33 | Exportar e importar em outra pasta; controle danificado; cache da versão anterior; falha ao gravar |
| DES-34 a 37 | Mudar e voltar; editado, criado e apagado por fora; 10 mil notas com campos desconhecidos |
| FUN-DES-01 a 04 | Pela tela: editar, valor ligado ao campo, cache do navegador, aviso de versão, só leitura, axe |
| FUN-DES-05 a 10 | Campo formatado, status, pasta mudando com a ferramenta aberta, Lixeira, arquivos com sublinhado, só navegador |
| SEG-DES, ACE-DES | HTML e script em campos e valores; temas, 320 px, alvo, Tab, voz no só leitura |

Todo campo novo entra com um caso aqui: a pasta usada pela versão nova é aberta e mudada pela anterior, e nada se perde.

### Histórico do candidato e Enviar e-mail (HIS, EMC)

| ID | Caso |
| --- | --- |
| HIS-01 a 04 | Etapa do momento, alterar, excluir, desfazer, data mudada, mudança de etapa registrada sozinha |
| HIS-05 a 07 | Seção no `.md`, ida e volta sem mudar byte, candidato sem histórico igual, `## Histórico` do texto e escrito à mão |
| HIS-08 | Mesclagem entre computadores e na abertura pelo cache; cópia da entrevista sem repetir o histórico |
| HIS-09 a 11 | Versão anterior, versão mais nova, Lixeira, JSON, excluir de vez |
| HIS-12, 13 | Fora da busca, erros, só leitura, dados inválidos |
| FUN-HIS-01 a 07, SEC-HIS, ACE-HIS | Pela tela, só com o teclado: foco, avisos, erros, ordem, lista, outro computador, privacidade; texto hostil; axe nos dois temas e 320 px |
| EMC-01, FUN-EMC-01, 02 | Endereço codificado, sem cópia escondida; página e menu; sem e-mail e incompleto; nenhum arquivo muda |

### Vencimento com cores (VEN)

| ID | Caso |
| --- | --- |
| UNI-VEN | Limites da regra, virada de mês e de ano, 29 de fevereiro, concluída e sem data |
| FUN-VEN-01, 02 | Texto, cor, ícone e data de cada situação; definir, mudar, remover, desfazer, concluir |
| FUN-VEN-03, 04 | Virada do dia com a ferramenta aberta, com o foco no lugar; mudança de outro computador; Notas e Busca |
| ACE-VEN, ACE-04 | axe nos dois temas, contraste das três cores, alto contraste, 320 px |

### Colunas das tabelas de notas (COL)

| ID | Caso |
| --- | --- |
| FUN-COL-01, 02 | Os cabeçalhos em todas as tabelas; o que cada célula mostra; traço; nada repetido |
| FUN-COL-03, 04 | Tarefas acompanham a nota e o Desfazer; mudança de outro computador; valor não reconhecido |
| FUN-COL-05, ACE-COL | Foco na lista Atrasadas; axe e larguras em 1366, 1024, 768 e 320 px |

### Prioridade (PRI)

| ID | Caso |
| --- | --- |
| PRI-01 a 04 | Valores aceitos, ordem, filtro com o lugar, definir e desfazer |
| PRI-05 a 07 | `prioridade: Alta` no `.md`, versão anterior, projetos continuam como eram |
| PRI-08 a 10 | Escrita por fora, valor não reconhecido, versão ainda mais nova, Lixeira e mesclagem |
| FUN-PRI-01 a 04, ACE-PRI | Campo, atalhos, ordem, filtro, busca; axe e 320 px |

### Conferência da regressão e relatório (REG)

| ID | Caso |
| --- | --- |
| REG-01 a 04 | Teste retirado, desligado, retirado com motivo, só renomeado |
| REG-05 a 07 | Código sem teste novo, código com teste novo, só documentação |
| REG-08 a 15 | Rodadas, falhas repetidas, instável, interrompida, causa em falta, extração dos testes, formato |

### Comentários (COM)

| Casos | O que conferem |
|---|---|
| COM-01 a 03 | Seção no `.md`, ida e volta sem mudar byte, pasta sem comentários igual |
| COM-04 a 08 | `## Comentários` do texto, escrito à mão, texto depois da seção, comentário que imita outras seções |
| COM-09, 10 | Comentar, alterar, excluir, desfazer; erros; só leitura |
| COM-11 a 13 | Mesclagem nos três caminhos, o mesmo comentário alterado nos dois, exclusão |
| COM-14 a 17 | Versão anterior, versão ainda mais nova, Lixeira e JSON, dados inválidos |
| COM-18 a 21 | Busca, exportação, e-mail e modelo, mil comentários, limite de caracteres |
| FUN-COM-01 a 12, SEC-COM, ACE-COM | Pela tela, só com o teclado, nos dois jeitos do campo; texto hostil; axe nos dois temas e 320 px |

### Aniversários (ANI)

| ID | Caso |
| --- | --- |
| ANI-01, 02 | Formatos aceitos e recusados; o ano nunca fica |
| ANI-03 a 06 | Véspera, virada de mês e de ano, fim de semana, 29/02, descartar e voltar no ano seguinte |
| ANI-07, 08 | Só ativos, todos os tipos, ordem do dia; cadastrar, alterar, tirar |
| ANI-09 a 12 | `_pessoa.md`: ida e volta, versão anterior, versão ainda mais nova, escrito por fora |
| ANI-13, 14 | JSON e exportação; mil pessoas |
| FUN-ANI-01 a 08 | Pela tela: teclado, tabela, aviso com título próprio depois do título Home, foco, Desfazer, virada do dia, seção recolhida, arquivo mudado por fora |
| ACE-ANI | axe nos dois temas e em 320 px, alvos |

Os testes de antes do editor rodam com Editar marcação ligado (`playwright.config.mjs`); o padrão novo é testado em `editor.spec.mjs`.

### Acessibilidade (ACE)

| ID | Caso |
| --- | --- |
| ACE-01 a 03 | axe em todas as telas, janelas e menus, tema escuro, alto contraste e 320 px |
| ACE-04 | Contraste de todos os pares de tokens nos dois temas (1.4.3, 1.4.11), com os pares do layout Itaú (LAY-03): etiquetas, desativado, aviso, secundário, ícones e rodapé |
| LAY-01, 02 | Texto da faixa laranja e dos botões principais com pelo menos 20 px em negrito (branco sobre `#FF6200` tem 3:1) |
| LAY-04 | Nenhuma cor antiga (`#EC7000`, `#1C2B6B`, `#A84A00`, `#FDEBDC`) em `src/` ou `static/` |
| LAY-05, 06 | Ordem de tabulação e nomes do cabeçalho iguais aos da 2.0.0 |
| LAY-07 | Cartões de resumo da Home: "Backlog, 2 notas" e foco no título da raia |
| LAY-08 | Sem rolagem horizontal em 320 px e 640 px (zoom de 400% e 200%) em todas as telas |
| LAY-09 | Foco visível no cabeçalho, nos cartões, na tabela e no rodapé, nos temas claro e escuro |
| LAY-10 | Alto contraste: cartões, etiquetas e botões com borda |
| LAY-11 | Pilha de fontes cai na fonte do sistema sem as fontes Itaú; nenhuma fonte carregada de fora |
| ACE-05 | Alvos de pelo menos 24 × 24 px (2.5.8) |
| ACE-06, 07 | Refluxo em 320 px, zoom de 200% e espaçamento de texto (1.4.10, 1.4.4, 1.4.12) |
| ACE-08 | Idioma, título da página, marcos, um h1, link Pular para o conteúdo |
| ACE-09 | Regiões de anúncio sem mover o foco (4.1.3) |
| ACE-10, 11 | Ordem de tabulação e foco visível; foco não encoberto (2.4.11) |
| ACE-12, 13 | Nenhum atalho de uma tecla (2.1.4); foco preso nas janelas e devolvido |
| ACE-14 | Árvores no padrão Treeview |
| ACE-15 | Status nunca só por cor (1.4.1) e ajuda consistente (3.2.6) |
| ACE-16, 17 | Manual acessível; erros identificados e descritos |

### Segurança (SEG)

| ID | Caso |
| --- | --- |
| SEG-01 | Nenhuma requisição para fora num uso completo |
| SEG-02 | CSP sem `unsafe-inline` nem `unsafe-eval`; script injetado é recusado |
| SEG-03 | HTML hostil no arquivo nunca executado |
| SEG-04 | Servidor local: token, Host, Origin, rotas fixas, só JSON válido |
| SEG-05 | Arquivo acima de 200 MB guardado com outro nome, nada sobrescrito |
| SEG-06 | Conteúdo das notas nunca no console |
| SEG-07 | Importação hostil: IDs, tipos e tamanhos inválidos descartados |
| SEG-08 | Código sem `eval`, `Function`, `innerHTML`, `document.write` nem endereços de fora |
| SEG-09 | Excluir sempre pergunta com Não como padrão |

### Desempenho (PERF)

Com 10 mil e 50 mil notas (80 cadernos, 12 pastas; outras massas com NWW_MASSAS), gravadas como arquivos .md na pasta notas antes de abrir: abrir até a Home, montagem do índice, 50 buscas variadas (p95 e pior caso), busca digitando letra a letra (da tecla à tela), tarefas longas durante 11 s de digitação com salvamentos, maior tarefa durante uma gravação, tempo total de gravação, mudar status, abrir nota, mesclar 50 notas mudadas fora da ferramenta, com o texto de 50 arquivos .md trocado (tempo total e maior tarefa), **abrir de novo pelo cache do navegador** (até a Home utilizável) e **conferir a pasta** depois disso (com as 50 notas mudadas por fora aplicadas), e memória. Limites na seção 13 da especificação (metas revistas para os arquivos .md em dez/2026).
