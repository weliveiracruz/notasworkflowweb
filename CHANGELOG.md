# Histórico de versões

## Próxima versão (em preparação)

- **Testes só no Chromium por enquanto**: o GitHub Actions deixou de testar no Safari (WebKit) e no Firefox. Eles voltam com `NWW_SAFARI=1` e `NWW_FIREFOX=1`. A ferramenta continua abrindo nos dois pelo servidor local; só os testes automáticos saíram.
- **Pessoas** (nova tela, entre Organizar e Lixeira, `Alt+Shift+P`): cadastro do time (Nome, Cargo, Nível, Papel e Squad, com sugestões dos valores já usados), tabela em ordem alfabética com filtros Mostrar (Ativas, Arquivadas, Todas) e Squad, Alterar (`F2`), Arquivar com Desfazer e Reativar. Cada pessoa tem **cadernos vinculados** (vários de uma vez, agrupados por pasta, com Novo caderno na própria janela; o vínculo é só uma referência e sobrevive a renomear, mover, excluir e restaurar o caderno) e um **histórico de anotações com data** (data de hoje por padrão e trocável, ordem cronológica, Mais recentes primeiro, mesmo editor das notas com tabelas e colar do Word e do Excel, `Esc` salva e fecha, `Delete` exclui para a Lixeira). Em Organizar, o caderno escolhido mostra as **Pessoas vinculadas**. Os arquivos ficam em `pessoas/`, ao lado de `notas/` (uma pasta por pessoa com `_pessoa.md` e um `.md` por anotação), com a mesma gravação em segundo plano e a mesma mesclagem entre computadores. As anotações não aparecem na Home, em Notas, na busca nem na exportação de notas, e `pessoas/` está no `.gitignore`. Especificação em `docs/PESSOAS.md`.
- **Gravação em segundo plano**: listar a pasta, conferir o que mudou por fora, montar e gravar os arquivos .md agora rodam num Web Worker. A página manda só as notas que mudaram. Com 50 mil notas, a maior travada enquanto se digita caiu de 1,06 s para 90 ms, e a tela não fica mais bloqueada durante a gravação (antes, 335 ms). Sem Worker, a gravação continua na página.
- **Metas de desempenho para as notas em .md**: volume de referência de 50 mil notas (uso esperado: dezenas de milhares). O teste grava as notas como .md e o "outro computador" edita 50 arquivos .md. Metas (10 mil / 50 mil): abrir ≤ 5 s / 25 s; maior travada digitando ≤ 50 / 200 ms; tela bloqueada na gravação ≤ 50 ms; gravar ≤ 2 / 5 s; mesclar ≤ 2,5 / 13 s; memória da página ≤ 150 / 400 MB. Busca, status e abrir nota mantêm as metas originais.

- **Tabelas**: a marcação ganhou tabelas no formato do Markdown (`| a | b |` e `| --- | --- |`). Na Visualização e ao exportar (Word, Markdown e HTML) viram tabelas de verdade, com cabeçalho marcado. Nos arquivos .md são as tabelas que outros editores entendem.
- **Colar com formatação**: tabelas, listas, títulos, negrito e itálico colados do Word, do Excel, das Planilhas Google, de páginas e de e-mails viram a marcação do editor (com aviso falado: "Tabela colada: 4 linhas e 3 colunas"). Ctrl+Shift+V cola só o texto; Ctrl+Z desfaz.

- **Notas em arquivos .md (em teste)**: cada nota é um arquivo `.md` na pasta `notas`, dentro da pasta da ferramenta; pastas e cadernos são pastas do computador (com `_pasta.md` e `_caderno.md`), e a ordem, a Lixeira e as exclusões ficam em `notas/_controle.json`. Só os arquivos que mudaram são gravados. As notas podem ser abertas e editadas em qualquer editor: texto, status, nome do arquivo (título) e pasta (local) mudados por fora aparecem na ferramenta em até 15 segundos, arquivos novos viram notas e arquivos apagados excluem a nota. Na primeira abertura, o `notas-workflow-web.json` vira arquivos `.md` (o .json fica como está). A busca continua igual (índice na memória).
- Configurações > **Importar arquivos .md**: escolha arquivos `.md` ou `.zip`, ou uma pasta inteira. Aceita notas da pasta `notas` (de outro computador ou de uma cópia antiga: voltam com o mesmo id, e fica a versão alterada por último), arquivos de Exportar como documento em Markdown (uma nota por arquivo, um caderno ou uma pasta num arquivo só, ou o .zip com um arquivo por nota: status e local voltam) e `.md` de qualquer programa (título do `# Título` da primeira linha ou do nome do arquivo). Subpastas viram pastas e cadernos; os que já existem com o mesmo nome são reaproveitados; notas repetidas não são duplicadas. Sem limite de tamanho total: a importação vai em lotes de 5 mil arquivos e anuncia o andamento (100 mil notas em cerca de 40 segundos); só arquivos de mais de 16 MB são ignorados.

- A tela inicial passa a se chamar **Home** (antes, Pendências).
- Botão **Criar…** no topo de todas as telas, com Nota, Caderno, Pasta e Nota a partir de documento (no lugar do botão Nova nota). No Organizar, cria no item escolhido na árvore.
- Ao criar uma nota, nada é anunciado: a nota abre com o foco no Conteúdo.
- O topo mostra só “Salvo em DD/MM/AAAA às HH:MM”, sem o nome do arquivo; a data começa com a da última gravação do arquivo. Quando as notas ficam só no navegador, um aviso permanente no topo diz isso.
- Configurações > **Importar notas de uma planilha**: **Baixar modelo para importação** (Excel .xlsx com a aba Notas como tabela, instruções e as pastas e cadernos que já existem) e **Importar notas (Excel ou .json)**. Cada linha vira uma nota na pasta e no caderno indicados (criados se não existirem), com todo o texto da linha guardado sem virar formatação; colunas extras, títulos longos e status desconhecidos ficam no conteúdo. Sem novas dependências.
- Na Home, ao lado de “Salvo em …”, a quantidade de notas mostradas (“· 23 notas nesta visualização”), de acordo com o filtro Mostrar.
- A nota abre numa **janela modal** por cima da tela de onde veio. **Esc** salva e fecha a janela de qualquer campo, inclusive do Conteúdo; o botão Fechar (antes Voltar) e o Voltar do navegador fazem o mesmo. O foco volta uma vez só para a nota na lista.
- Campo Buscar notas: ao receber o foco, o leitor de tela fala só “Buscar notas”. As instruções (Seta para baixo, Esc) saíram do campo e ficam no manual; a região de pesquisa não repete o nome. O anúncio da quantidade de resultados continua igual.
- Campo Conteúdo da nota: ao receber o foco, o leitor de tela fala só “Conteúdo”. A dica de marcação deixou de ser lida junto e fica visível logo abaixo do campo.
- Novos atalhos: **Nova nota com Ctrl+Shift+F** e **Buscar com Ctrl+Shift+B** (Control+Shift no Mac), no lugar de Alt+Shift+N e Alt+Shift+B. Quem estava com os atalhos antigos passa para os novos; atalhos trocados pela pessoa continuam. As Configurações recusam Ctrl+Shift+N, T, W e P, que são do navegador.
- Notas em tabelas, uma linha por nota, com as colunas Título, Status, Local e Ações: nas raias da Home (agora uma embaixo da outra), na tela Notas, nos resultados da busca e no Organizar.
- Organizar: a árvore mostra só pastas e cadernos; as notas do item escolhido ficam numa tabela logo abaixo dela, com F2 para renomear e Delete para excluir.
- A data da última atualização fica só na tela da nota; nas tabelas não aparecem mais data, trecho e relevância.

## 1.0.0 — 05/12/2026

Primeira versão, com as funcionalidades do NotasWorkflowNVDA 1.13.0 e:

- Tela Home com Backlog, Em andamento, Bloqueado e o que foi concluído nos últimos 15 dias.
- Arquivo `notas-workflow-web.json` na pasta da ferramenta, gravado a cada 5 segundos sem mexer no foco; três formas de gravar (pasta escolhida no Chrome e no Edge, servidor local para qualquer navegador, só o navegador como emergência).
- Uso em vários computadores pelo OneDrive, com mesclagem por nota, marcas de exclusão e cópia “(versão de …)” quando a mesma nota muda nos dois.
- Data da última atualização em cada nota, verificação ortográfica, nova nota de qualquer lugar (Alt+Shift+N / Option+Shift+N), atalhos configuráveis, Lixeira de 30 dias e desfazer.
- Busca por prefixo, sem acentos, com frase entre aspas, num Worker com índice invertido.
- Cores e tokens da marca Itaú, temas claro, escuro e alto contraste.
