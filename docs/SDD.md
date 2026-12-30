# SDD do Notas Workflow Web

Documento de projeto de software da versão 2.0.0. Descreve **o que** a ferramenta faz, **como** é construída, **como** é testada e **como** uma versão é liberada. A especificação aprovada está no doc “Especificação — Notas Workflow Web (local, JSON, WCAG 2.2 AA)”; este documento registra como ela foi implementada e as decisões tomadas na construção.

## 1. Decisões aplicadas

| ID | Decisão | Como ficou |
| --- | --- | --- |
| D-01 | Gravação do `.json` | Três adaptadores com a mesma interface (`src/storage/adapters.js`): pasta escolhida pelo navegador (Chrome e Edge), servidor local `servidor.mjs` (qualquer navegador) e só o navegador (emergência, com aviso) |
| D-02 | Arquivo próprio | `notas-workflow-web.json`, formato `notas-workflow` versão 1; importa e exporta arquivos do NotasWorkflowNVDA |
| D-03 | Nomes dos status | Backlog, Em andamento, Bloqueado, Concluído com os IDs `todo`, `inprogress`, `blocked`, `done` |
| D-04 | Editor | `textarea` com a marcação leve do complemento e visualização formatada segura, numa janela modal (`<dialog>` com `showModal`) por cima da tela de origem; Esc grava e fecha; endereço `#/nota/<id>` continua valendo |
| D-05 | Atalho de nova nota | `Ctrl+Shift+F` (Windows) / `Control+Shift+F` (Mac), configurável; buscar com `Ctrl+Shift+B` / `Control+Shift+B`. Antes, `Alt+Shift+N` e `Alt+Shift+B`: quem ainda está com os antigos passa para os novos ao abrir. `Ctrl+Shift+N` é recusado porque o navegador não o entrega à página |
| D-06 | Fonte | `Itau Text` / `Itau Display` se instaladas; senão a fonte do sistema |
| D-07 | Excluir caderno ou pasta | Exclui o que está dentro, com contagem na pergunta e Lixeira de 30 dias |

## 2. Arquitetura

```
index.html (um arquivo só: HTML + CSS + JS, gerado por build.mjs)
 ├─ src/ui/main.js           escolha do armazenamento, rotas (#/…), atalhos, salvamento, anúncios
 ├─ src/ui/views/*.js        Home, Notas (com pastas e cadernos), nota, busca, Pessoas, Lixeira, Configurações
 ├─ src/ui/tree.js           árvore acessível (padrão Treeview do ARIA APG)
 ├─ src/ui/dialogs.js        janelas <dialog> e menus de ações
 ├─ src/app/persistence.js   relógio de 5 s, diário de mudanças, mesclagem
 ├─ src/storage/adapters.js  pasta do navegador, servidor local, IndexedDB
 ├─ src/core/*.js            modelo, store, marcação, busca, mesclagem, exportação, zip, planilha (modelo .xlsx e importação de notas), planilha-projetos (modelo, importação e exportação de projetos em .xlsx)
 └─ Workers (embutidos como texto e iniciados por Blob)
     ├─ search.worker.js     índice invertido da busca (2 Workers em máquinas com 6+ núcleos)
     └─ sync.worker.js       lê o arquivo mudado por outro computador e devolve só as diferenças
servidor.mjs                 servidor local opcional, sem dependências
```

O `index.html` precisa ser um arquivo só porque o navegador não carrega módulos separados de uma página aberta direto do disco (`file://`). O código-fonte continua em módulos ES; o `esbuild` (só no desenvolvimento) junta tudo.

### 2.1 Salvamento automático sem mexer no foco

1. A tela da nota passa o texto para o store 300 ms depois de parar de digitar, ou antes de cada gravação (`beforeSave`). O store marca `updatedAt` na hora da mudança.
2. Um relógio fixo de 5 s (`Persistence.start`) grava se houver mudança. A gravação nunca toca no DOM do editor: só o texto da situação do salvamento muda.
3. O arquivo é montado em blocos de 1.000 notas (`Serializer.blobAsync`), reaproveitados entre gravações e montados cedendo a vez à tela: nenhuma tarefa longa, mesmo com 100 mil notas.
4. Cada mudança entra num diário (`journal`) com as notas alteradas, gravado no IndexedDB em 400 ms e, ao fechar a aba, na hora (`idbPutNow`). Na abertura seguinte, o diário é mesclado se for mais novo que o arquivo.
5. Falha de gravação: anúncio único de erro, situação “Não salva”, nova tentativa no ciclo seguinte e anúncio de volta ao normal.

### 2.2 Vários computadores

Antes de gravar, e a cada 15 s com a janela visível ou ao voltar o foco, a data e o tamanho do arquivo são conferidos. Se mudaram, o `sync.worker` lê o arquivo, valida pastas e cadernos e só as notas cuja data difere da página, e devolve essas notas. A página aplica a mudança (`applyPartial`): fica a versão mais recente; se a mesma nota mudou nos dois lados desde a última gravação, a versão que perde vira uma nota “(versão de …)”; marcas de exclusão (`deleted`, 90 dias) impedem que uma nota excluída volte; a ordem vem do lado que a mudou por último (`orderedAt`).

### 2.3 Busca

Índice invertido por palavra (sem acentos e sem maiúsculas), com busca por prefixo de palavra, frase exata entre aspas e listas prontas para prefixos de 1 e 2 letras (montadas em fatias depois do índice). Pontuação igual à do complemento (termos encontrados ÷ termos), desempate pelo título e pela data. Uma nota alterada ganha um documento novo no índice e o antigo é marcado como morto (compactação automática). Enquanto o índice é montado, a busca responde com o que já foi indexado mais uma varredura simples, marcada como parcial (“Preparando a busca…”).

### 2.4 Notas em arquivos .md (em teste)

`src/core/vault.js` (sem DOM) e `src/storage/vault-storage.js` trocam o `.json` único por uma pasta `notas/`: uma nota por `.md` (cabeçalho com id, título, status, datas e `verificacao`, depois o texto na marcação leve do editor), pastas e cadernos como pastas do computador (com `_pasta.md` e `_caderno.md`) e `_controle.json` com a ordem, a Lixeira e as marcas de exclusão. O armazenamento lê a pasta e entrega os dados no mesmo formato do `.json`, então o salvamento automático, a mesclagem e a busca não mudaram; ao gravar, monta todos os arquivos e grava só os que mudaram (hash por arquivo), apaga os de notas excluídas ou movidas e as pastas vazias.

- **Mudanças feitas por fora**: `verificacao` é um hash de título, status, local, tags e texto. Se não bate, o arquivo foi mudado fora da ferramenta e a nota ganha `updatedAt` novo (depois do gravado e da data do arquivo), para a mesclagem ficar com ela. Título vem do nome do arquivo quando ele foi renomeado; local vem da pasta onde o arquivo está. Pasta ou caderno renomeado por fora mantém o id (está no `_pasta.md`/`_caderno.md`), então as notas dentro não mudam.
- **Arquivos novos sem cabeçalho**: id `md-` + hash do caminho (igual nos dois computadores), Backlog, datas do arquivo. Pastas sem `_pasta.md` na raiz: pasta se tiver subpastas, caderno se não tiver.
- **Arquivos apagados por fora** viram marca de exclusão (para não voltarem pelo outro computador), exceto quando mais da metade some de uma vez (pasta ainda sincronizando).
- **Segurança**: o servidor só aceita caminhos relativos dentro de `notas/`, sem `..`, sem arquivos ocultos e só `.md` ou `_controle.json`. Um arquivo de nota só é apagado se a nota foi excluída, está na Lixeira ou mudou de lugar.
- **Num Web Worker** (`src/workers/vault.worker.js` e `src/storage/vault-client.js`): listar a pasta, conferir o que mudou por fora, ler, montar os .md, comparar e gravar rodam fora da tela. A cada gravação a página manda só as notas que mudaram (pela chave data, status, local, título, tamanho do texto e tags; a store troca o objeto da nota quando ela muda) e a ordem dos ids; o Worker guarda as notas e remonta a lista. Se o Worker não começar, o mesmo armazenamento roda na página.
- **Migração**: com a pasta `notas/` vazia, o `notas-workflow-web.json` (ou o `.bak`) é lido uma vez e gravado como `.md`; o `.json` não é alterado.
- **Abrir rápido (cache do navegador)**: `src/storage/file-cache.js` guarda no IndexedDB, em 256 blocos por pasta, o texto de cada `.md` com a data e o tamanho que ele tinha no disco, o resultado de interpretá-lo (cabeçalho, HTML, verificação) e a lista da pasta. A leitura da pasta e cada gravação atualizam só os blocos dos arquivos lidos ou gravados. Ao abrir, `Persistence.open` monta as notas pelo cache (`loadCached`, sem tocar na pasta) e a tela fica pronta; logo depois, `refresh` lista a pasta, lê só os arquivos com data ou tamanho diferentes, e o Worker devolve só as diferenças (`diffLoad`: notas novas ou mudadas, ids que sumiram, ordem e as listas pequenas). `applyRefresh` (em `merge.js`) aplica: a pasta vale, menos o que mudou aqui desde a abertura (o diário); se uma nota mudou aqui e na pasta, fica a mais recente e a outra vira cópia. Enquanto a conferência não termina, nada é gravado nem mesclado. O cache só é usado se for da mesma pasta: `isSameEntry` na pasta escolhida no navegador; no servidor local, `/api/vault/pasta` (hash do caminho da pasta de dados, com a mesma chave de acesso das outras rotas). Sem IndexedDB, abre como antes. Medido (Chromium): 10 mil notas 2,8 s → 0,5 s; 50 mil 12,3 s → 1,9 s; a conferência leva 0,6 s / 2,6 s, em segundo plano.
- **Desempenho medido** (Chromium, 10 mil / 50 mil notas, com o Worker): abrir 2,5 s / 12 s; gravar 0,46 s / 2,3 s; maior travada digitando 0 / 90 ms (antes do Worker: 211 ms / 1,06 s); tela bloqueada na gravação 0 / 0 (antes: 64 / 335 ms). A busca não muda.

### 2.4.1 O que a versão não conhece

`src/core/unknown.js`. Ao ler, o que não é entendido fica como texto em `item.extras` (cabeçalho, valores, corpo dos cadastros, comentário das linhas) ou em `data.unknown[pasta]` (chaves do controle, marcas e linhas soltas das listas), e volta ao gravar. Regras para as próximas versões:

1. **A fórmula de `verificacao` está congelada.** Campo novo não entra nela: entra em `verificacao_extras` (`extrasHash`, sobre o texto das linhas). Assim a versão anterior confere o arquivo sem conhecer o campo e não o toma por editado fora da ferramenta. Um valor novo num campo que já existe conta na `verificacao` como o valor padrão que a versão anterior usaria, e o texto dele entra em `verificacao_extras`.
2. **Campo novo sobe o formato** (`FORMAT_VERSION` e `DATA_VERSION`, o `versao` do `_controle.json`): a versão anterior avisa que há dados mais novos. Uma versão nunca diminui o número que achou.
3. **Mudar o sentido de um campo que já existe** exige `versao_minima` no `_controle.json`: as versões abaixo dela abrem só para leitura.
4. Um campo novo sai da lista de desconhecidos ao entrar na lista de campos do tipo (`NOTE_KEYS`, `PERSON_KEYS`…) e em `ITEM_KEYS`; `extras.json` devolve o que uma versão anterior guardou em JSON.
5. Todo campo novo vem com um teste de ida e volta pela versão anterior (casos DES).

O primeiro campo por estas regras é `aniversario` (25/12/2026): está em `ADDED`, e a pasta `pessoas` só passa ao formato 2 quando alguém tem a data (`versionOf`).

Os comentários (`src/core/comments.js`, formato 3) não são campo de cabeçalho: são uma seção do corpo, `## Comentários`, entre o conteúdo e `## Anexos`, com `### AAAA-MM-DD HH:MM — Computador <!-- id: …; alterado: … -->` por comentário. Entram na `verificacao` junto do corpo, e uma versão anterior os vê como texto e os regrava iguais. `splitComments` só reconhece a seção se logo depois do título vier um subtítulo com data e hora, fora de bloco de código; títulos dentro de um comentário ficam do nível 4 para baixo. `mergeComments` junta por id: vale a última alteração, e, se os dois lados alteraram o mesmo, a outra versão fica como mais um. Não há marca de exclusão por comentário: excluído num lado, com a mesma nota mudada no outro, ele pode voltar, como as tarefas e os anexos.

A prioridade das notas (`note.prio`, `prioridade: Alta` no `.md`, formato 4) é campo de cabeçalho, em `NOTE_ADDED`. O campo de mesmo nome dos projetos é anterior à regra e continua na `verificacao`; por isso a lista de campos novos é uma para notas e outra para o resto.

Nos candidatos, o cargo fica no campo que já existia (`profile`, `perfil:` no `.md`): só o nome na tela mudou, e nenhum arquivo muda. `_perfis.md` continua guardado, sem uso.

O histórico dos candidatos (`candidate.history`, formato 5) é a mesma seção com data dos comentários, com o parâmetro `HISTORY` de `src/core/candidates.js`: `## Histórico`, depois das anotações da entrevista, com `### AAAA-MM-DD HH:MM — Computador <!-- id: …; etapa: …; alterado: … -->`. Uma etapa não reconhecida fica em `meta` e volta ao arquivo. `stageAtTime` dá a etapa da anotação: a atual ou, com uma data anterior a ela, a do último registro antes dessa data (nenhuma, se não há registro). `mergeHistory` junta por id, também em `applyRefresh`. Na tela, `datedSection` (`src/ui/comments.js`) serve aos dois.

O próximo nível de quem está em SR (`person.nextLevel`, `proximo_nivel: Coordenador` ou `Spec`, formato 6) é campo de cabeçalho do `_pessoa.md`, em `ADDED`. `growthOf` usa a escolha no lugar da ordem do cargo quando `isSeniorLevel(nivel)` (SR, Sr., Sênior, Senior); `nextLevelTarget` acha as expectativas: o próprio cargo, depois o cargo Gestor e, sem ele, o primeiro que tem Coordenador. Fora de SR a escolha fica guardada, sem efeito. Pessoa mudada nos dois computadores: vale a escolha da alteração mais recente.

Abrir não regrava: `VaultStorage.untouched` compara o que seria escrito com o que a leitura daria. Se o item não mudou, o arquivo fica como está. A exceção é o arquivo editado fora da ferramenta, que ganha data e verificação novas, como antes.

### 2.5 Pessoas

Especificação: [`PESSOAS.md`](PESSOAS.md).

- **Dados** (`src/core/people.js`, sem DOM): `people` (id, nome, cargo, nível, papel, squad, `notebookIds`, `archivedAt`, datas) e `annotations` (id, `personId`, `date` só com o dia `AAAA-MM-DD`, texto em HTML seguro, datas). `installPeople` acrescenta à store as operações (cadastrar, alterar, arquivar, reativar, vincular, desvincular, anotar, excluir anotação para a Lixeira) com Desfazer e os eventos `people-changed` e `annotations-changed`. Um caderno excluído some da lista da pessoa porque a lista só mostra cadernos vivos; o id continua guardado, e restaurar o caderno traz o vínculo de volta.
- **Mesclagem** (`merge.js`): pessoas e anotações entram como mais dois tipos, com a mesma regra das notas (fica a mais recente; mudou nos dois lados, a anotação perdedora vira cópia “(versão de …)”; marcas de exclusão impedem a volta).
- **Arquivos** (`src/core/people-vault.js`): `pessoas/<Nome>/_pessoa.md` e `pessoas/<Nome>/<data> <id6>.md`, mais `pessoas/_controle.json` (Lixeira e exclusões). Cabeçalho com `verificacao` (hash), como nas notas: arquivo mudado por fora ganha data nova; pasta renomeada por fora renomeia a pessoa; `.md` novo sem cabeçalho vira anotação com a data do nome do arquivo; arquivo apagado vira exclusão.
- **Armazenamento** (`VaultSet` em `vault-storage.js`): junta a pasta `notas/` e a `pessoas/` num armazenamento só, separa o que vai para cada uma ao gravar e só cria `pessoas/` no primeiro cadastro. O Worker de gravação usa o `VaultSet`.
- **Servidor local**: as rotas de arquivos aceitam `area=notas|pessoas`; em `pessoas/` só `_controle.json` na raiz e `.md` um nível abaixo, com as mesmas validações (sem `..`, sem ocultos).
- **Squads e cargos** (`src/core/catalogs.js`, `src/ui/views/catalogs.js`): quatro listas nos dados, `squads` (com `roleIds`), `roles`, `cargos` (com `levelIds`) e `levels`, com data de alteração e marcas de exclusão (`squad`, `role`, `cargo`, `level`), mescladas como os outros tipos. Papéis e níveis são compartilhados: um nome novo igual a um existente reaproveita o existente. Gravados em quatro `.md` na raiz de `pessoas/` (`src/core/catalog-files.js`): `_squads.md` e `_cargos.md` com `## Nome` e os filhos em `- `, `_papeis.md` e `_niveis.md` com `- Nome`; cada item com um comentário `<!-- id; atualizado; criado; verificacao -->` no fim da linha, para a mesclagem item a item e para perceber a edição por fora. A lista de empresas (`companies`, marca `company`) segue o mesmo formato em `_empresas.md`; a empresa da pessoa fica no campo `empresa` do `_pessoa.md` (fora da verificação quando vazia, para os arquivos antigos). O servidor local aceita na raiz de `pessoas/` só `_controle.json` e esses cinco nomes. `suggestionsFor` alimenta as sugestões dos campos da pessoa. Telas `#/pessoas/squads` e `#/pessoas/cargos`.
- **Telas** (`src/ui/views/people.js`): lista `#/pessoas` (tabela nativa com legenda e nome como cabeçalho da linha) e pessoa `#/pessoas/<id>` (h1 nome, h2 Cadastro, Cadernos vinculados e Anotações, h3 com a data por extenso em cada anotação). A colagem com formatação e Ctrl+B / Ctrl+I saíram do editor de notas para `src/ui/richText.js`, usado pelos dois editores.

## 3. Requisitos

Os requisitos funcionais RF-01 a RF-28, de acessibilidade (WCAG 2.2 A e AA), de segurança RS-01 a RS-13 e de desempenho RNF-01 a RNF-11 são os da especificação. Cada um tem um ou mais casos em [SDD-TESTES.md](SDD-TESTES.md).

Diferenças em relação à especificação, decididas na construção:

| Item | Especificação | Implementado | Motivo |
| --- | --- | --- | --- |
| Home | Quatro colunas lado a lado com cartões | Raias uma embaixo da outra, cada uma numa tabela (uma linha por nota: Título, Status, Local, Ações), 50 linhas por vez, linhas reaproveitadas entre desenhos | Pedido do usuário: tabelas são mais rápidas de percorrer com leitor de tela (Ctrl+Alt+Setas); mudar status continua rápido com 100 mil notas |
| Lista Notas | Árvore por status | Seções com botão de abrir e fechar (`aria-expanded`) e uma tabela por status | Mais simples para leitores de tela na web; mesma função |
| Busca | Lista com trecho, relevância e data | Tabela com Título, Status, Local e Ações, na ordem de relevância | Pedido do usuário: mesmas colunas em todas as tabelas |
| Organizar | Notas dentro da árvore | Árvore só com pastas e cadernos; as notas do item escolhido numa tabela abaixo | Pedido do usuário |
| Organizar e Notas | Duas telas com árvore de filtro e raias parecidas | Organizar entra na tela Notas: árvore Pastas e cadernos acima das raias, Enter filtra as raias; sai do menu; `#/organizar` e Alt+Shift+O levam à árvore (2.1.0) | Pedido do usuário |
| Data da última atualização | Em todo cartão, item e resultado | Só na tela da nota | Pedido do usuário: tabelas com Título, Status, Local e Ações |
| Exportar um arquivo por nota | Pasta nova | Um `.zip` baixado com a pasta dentro | O navegador não cria pastas fora da escolhida |
| Desempenho | p95 de 20 execuções | Mediana de 3 execuções completas (cada uma com p95 de 50 buscas) | 20 execuções levariam cerca de 15 minutos por rodada |

## 4. Processo de versão (obrigatório)

1. Atualizar `version` em `package.json`, `APP_VERSION` em `src/core/model.js`, `CHANGELOG.md` e o capítulo “Novidades da versão” do `static/manual.html`.
2. Escrever ou atualizar os testes das funções novas ou alteradas e os casos em `SDD-TESTES.md`.
3. `npm test` (todas as suítes). Falhas vão para `reports/PROBLEMAS-<versão>.md` (ID, gravidade, causa, correção) e são corrigidas até zero.
4. `npm run release` roda tudo de novo, recusa gerar o pacote se algo falhar e grava `reports/RELATORIO-TESTES-<versão>.md`.
5. Roteiro manual de [TESTES-MANUAIS.md](TESTES-MANUAIS.md).
