# Especificação — Notas Workflow Web (local, JSON, WCAG 2.2 AA)

Dec 5, 2026 · @wellington cruz · Versão da especificação 0.1 (para aprovação)

## 1. Visão geral

O **Notas Workflow Web** é uma aplicação de anotações e tarefas em HTML, CSS e JavaScript puro, que roda inteira no computador (sem servidor na internet, sem conta, sem login) e guarda tudo num único arquivo `.json` na pasta raiz da própria ferramenta. Com essa pasta dentro do OneDrive, o mesmo arquivo fica atualizado em vários computadores.

**Referência de funcionalidades:** complemento **NotasWorkflowNVDA versão 1.13.0** (última versão em `weliveiracruz/NotasWorkflowNVDA`, commit `5a04ed8`), incluindo SDD, SDD de testes e manual. Os requisitos RF-01 a RF-37 do complemento foram traduzidos para a web na seção 6; os IDs originais aparecem entre parênteses para rastreabilidade.

### Objetivos

1. Mesmo fluxo de trabalho do NotasWorkflowNVDA: notas em status, cadernos e pastas, conteúdo formatado, busca, importar e exportar.
2. Home com um **board consolidado** do que está pendente: Backlog, Em andamento, Bloqueado e Concluído nos últimos 15 dias.
3. **Salvamento automático a cada 5 segundos** no `.json`, sem mexer no foco, e data de última atualização visível em cada nota.
4. **Verificação ortográfica** sublinhada nos campos de texto, como no Teams e no Word.
5. **Atalho global** que abre a criação de nova nota em qualquer tela.
6. Conformidade com a **WCAG 2.2 níveis A e AA**, testada a cada alteração.
7. Visual com as **cores e tokens do Itaú**.
8. Rápido com dezenas de milhares de notas, inclusive na busca.

### Vocabulário

| Termo na web | Termo no NotasWorkflowNVDA | Significado |
| --- | --- | --- |
| Nota | Folha | Anotação ou tarefa: título, conteúdo, status, local, datas |
| Status | Raia | Backlog (`todo`), Em andamento (`inprogress`), Bloqueado (`blocked`), Concluído (`done`) |
| Caderno | Caderno | Agrupa notas; fica em no máximo uma pasta |
| Pasta | Pasta | Agrupa cadernos e também notas soltas nela |
| Nota solta | Folha solta | Nota sem caderno e sem pasta |
| Arquivo de dados | `NotasWorkflowNVDA-data.json` | O `.json` na raiz da ferramenta |

## 2. Decisões para aprovação

Sete pontos mudam o que será construído; cada um tem uma recomendação, que vale se não houver outra escolha.

| ID | Decisão | Opções | Recomendação |
| --- | --- | --- | --- |
| D-01 | Como a página grava o `.json` | (A) Gravação direta pelo navegador com a File System Access API: só Chrome e Edge; (B) Servidor local mínimo `servidor.mjs` em Node, sem dependências, ouvindo só em `127.0.0.1`: qualquer navegador, inclusive Safari; (C) Só baixar e importar arquivos manualmente | **A e B juntos**, com a mesma camada de armazenamento. Safari e Firefox não gravam arquivos do usuário pela página aberta com `file://`; sem B, quem usa Safari com VoiceOver no Mac fica só com leitura. C vira modo de emergência |
| D-02 | Arquivo compartilhado com o complemento NVDA | (A) Arquivo próprio `notas-workflow-web.json`, mesmo formato `notas-workflow`, troca por importar e exportar; (B) Usar o mesmo `NotasWorkflowNVDA-data.json` | **A.** O complemento descarta campos que não conhece ao regravar (`sanitizeNote`), o que apagaria `completedAt` e as marcas de exclusão usadas na sincronização. B fica como opção nas Configurações, com aviso do que se perde |
| D-03 | Nome dos status | Backlog, Em andamento, Bloqueado, Concluído (pedido) ou os nomes do complemento | **Os do pedido**, com os mesmos IDs internos (`todo`, `inprogress`, `blocked`, `done`) para manter o formato |
| D-04 | Editor do conteúdo | (A) Campo de texto com marcação leve, igual ao complemento, mais visualização formatada; (B) Editor rico `contenteditable` | **A.** Funciona melhor com NVDA, JAWS e VoiceOver, tem verificação ortográfica nativa e converte sem perda para o HTML do formato. B fica para uma versão futura |
| D-05 | Atalho de nova nota | `Alt+Shift+N` (Windows) e `Option+Shift+N` (Mac), configurável | **Esse.** `Ctrl+N` e `Cmd+N` são do navegador e não podem ser capturados; `Ctrl+Option` é a tecla do VoiceOver |
| D-06 | Fonte | Itaú Text e Itaú Display (fontes proprietárias) ou fonte do sistema | **Itaú Text se estiver instalada no computador** (`local()`), senão a fonte do sistema. As fontes não vão dentro do pacote |
| D-07 | Excluir caderno ou pasta | Exclui o que está dentro (como a 1.12.0) ou solta as notas | **Excluir o que está dentro**, com confirmação que diz quantos cadernos e notas, e uma **Lixeira de 30 dias** para desfazer |

Nenhuma linha de código será escrita antes de essas decisões estarem confirmadas.

## 3. Arquitetura e armazenamento local

A ferramenta é uma pasta autocontida: abrir o `index.html` (ou o endereço do servidor local) carrega o `.json` da mesma pasta, e toda mudança volta para ele. Nada sai do computador.

### 3.1 Pasta da ferramenta (raiz)

```
NotasWorkflowWeb/                 ← raiz; pode ficar dentro do OneDrive
  index.html                      ← aplicação (HTML, CSS e JS, sem CDN)
  servidor.mjs                    ← servidor local opcional (D-01 B), sem dependências
  notas-workflow-web.json         ← os dados (criado no primeiro uso)
  notas-workflow-web.json.bak     ← cópia de segurança da versão anterior
  notas-workflow-web.corrupt-<data>.json   ← só se um arquivo danificado for encontrado
  app/  css/  js/  manual/        ← código e manual
```

“Raiz” é a raiz da ferramenta, não a raiz do disco: o navegador não tem acesso a `C:\` nem a `/`, e gravar ali exigiria permissão de administrador.

### 3.2 Camadas do código

| Camada | Módulos | Regra |
| --- | --- | --- |
| Núcleo (sem DOM) | `model.js`, `store.js`, `markup.js`, `search.js`, `merge.js`, `exporter.js`, `importer.js` | Funções puras, testadas em Node; nenhum acesso a `document` ou `window` |
| Armazenamento | `storage/fsAccess.js` (D-01 A), `storage/localServer.js` (D-01 B), `storage/idbCache.js`, `storage/download.js` (D-01 C) | Uma interface única: `load()`, `save(dados, versaoLida)`, `stat()`, `watch()` |
| Busca | `search.worker.js` | Índice e consultas num Web Worker, para a digitação nunca travar |
| Interface | `ui/home.js`, `ui/lista.js`, `ui/nota.js`, `ui/busca.js`, `ui/organizar.js`, `ui/config.js`, `ui/dialogo.js`, `ui/anunciar.js`, `ui/atalhos.js` | Módulos ES nativos, sem framework; componentes com a semântica do HTML |
| Estilo | `css/tokens.css`, `css/base.css`, `css/componentes.css` | Todos os valores vêm dos tokens (seção 11) |

### 3.3 Como a página grava o arquivo

| Modo | Navegadores | Primeiro uso | Usos seguintes |
| --- | --- | --- | --- |
| A — direto | Chrome, Edge (Windows e Mac) | Botão **Escolher a pasta da ferramenta**; o navegador pede permissão de leitura e gravação; a pasta fica lembrada no IndexedDB | Se o navegador pedir de novo, um aviso no topo com o botão **Continuar com a pasta NotasWorkflowWeb** (um clique, exigência do navegador) |
| B — servidor local | Todos, inclusive Safari e Firefox | `node servidor.mjs` (ou o atalho `Abrir Notas.command` no Mac e `Abrir Notas.cmd` no Windows), que abre `http://127.0.0.1:<porta>` | Nenhum pedido de permissão |
| C — emergência | Qualquer um, sem A nem B | Dados no IndexedDB do navegador; aviso permanente de que o arquivo não está sendo gravado | **Exportar dados** baixa o `.json`; **Importar** o traz de volta |

Regras do servidor local: só aceita conexões de `127.0.0.1`; confere o cabeçalho `Origin`; exige um token aleatório gerado a cada início e entregue só à página; só lê e grava os três arquivos de dados da pasta, sem caminho vindo da requisição.

### 3.4 Gravação segura

1. Toda alteração marca os dados como pendentes e grava uma cópia no IndexedDB na hora (proteção contra queda do navegador).
2. Um ciclo de **5 segundos** grava o `.json` se houver pendência (seção 7.2). Fechar a aba ou trocar de aba grava o que estiver pendente (`visibilitychange` e `pagehide`).
3. A gravação escreve um arquivo temporário e só então substitui o oficial (no modo A, `createWritable` só troca o arquivo no `close()`; no modo B, `rename`).
4. O `.bak` é renovado na abertura e no máximo a cada 10 minutos, para não multiplicar envios ao OneDrive.
5. Arquivo danificado ou acima de 200 MB: é renomeado para `.corrupt-<data>.json` (nunca apagado), o `.bak` é usado e a pessoa é avisada.
6. Erro de gravação: os dados continuam na memória e no IndexedDB, a situação mostra **Não salvo** e o ciclo seguinte tenta de novo.

### 3.5 Uso em vários computadores (OneDrive)

O OneDrive sincroniza o arquivo; a ferramenta evita que um computador apague o trabalho do outro.

1. Antes de gravar, a ferramenta confere a data e o tamanho do arquivo. Se mudaram desde a última leitura, lê o arquivo, **mescla** e só depois grava.
2. Mesclagem por ID: em cada nota, caderno e pasta fica a versão com `updatedAt` mais recente; exclusões viajam como marcas (`deleted`, guardadas por 90 dias), para uma nota apagada num computador não voltar pelo outro; a ordem das listas segue a do arquivo, com os itens novos no fim.
3. Com a janela visível, o arquivo é conferido a cada 15 segundos e sempre que a janela volta ao foco. Mudanças de fora entram sem mover o foco nem a rolagem, com o anúncio discreto “Notas atualizadas de outro computador”.
4. Se a nota aberta mudou nos dois lugares, o texto que está sendo digitado fica no editor e a outra versão vira uma nota **“\<título> (versão de \<computador>)”** no mesmo local, com aviso. Nada se perde.
5. Cada computador tem um nome (Configurações), gravado em `updatedBy`.
6. O manual recomenda marcar a pasta como **Sempre manter neste dispositivo** no OneDrive.

## 4. Modelo de dados

O arquivo usa o formato `notas-workflow` versão 1 do complemento, com quatro campos a mais que o complemento ignora; assim, importar e exportar entre os dois funciona sem conversão.

```json
{
  "format": "notas-workflow",
  "version": 1,
  "app": { "name": "notas-workflow-web", "version": "1.0.0" },
  "savedAt": "2026-12-05T14:07:00.000Z",
  "folders":   [{ "id": "…", "name": "Projetos", "color": "#FF9500", "createdAt": "…", "updatedAt": "…" }],
  "notebooks": [{ "id": "…", "name": "Trabalho", "color": "#007AFF", "folderId": null, "createdAt": "…", "updatedAt": "…" }],
  "notes": [{
    "id": "uuid-v4", "title": "Título", "content": "<p>HTML</p>", "tags": [],
    "laneId": "todo", "notebookId": null, "folderId": null,
    "createdAt": "…", "updatedAt": "…",
    "completedAt": null, "updatedBy": "MacBook do Wellington"
  }],
  "deleted": [{ "id": "…", "kind": "note", "deletedAt": "…" }],
  "trash":   [{ "item": { }, "children": [ ], "deletedAt": "…" }]
}
```

| Campo | Regra |
| --- | --- |
| `id` | UUID v4; só letras, números, `-` e `_`, até 64 caracteres |
| `title` | Obrigatório, até 200 caracteres, sem quebras de linha |
| `content` | HTML no formato do complemento (TipTap: `p`, `h1`–`h3`, `ul`, `ol`, `li`, `blockquote`, `hr`, `pre`, `code`, `strong`, `em`, `s`); até 1 MB |
| `laneId` | `todo` (Backlog), `inprogress` (Em andamento), `blocked` (Bloqueado), `done` (Concluído) |
| `notebookId` / `folderId` | Uma nota fica num caderno, direto numa pasta ou solta (os dois nulos) |
| `createdAt` / `updatedAt` | ISO 8601 em UTC, como o `toISOString()`; `updatedAt` muda a cada alteração de conteúdo, título, status ou local, nunca só por mudar a ordem |
| `completedAt` | Novo. Preenchido quando a nota entra em Concluído e limpo quando sai; sem ele (nota vinda do complemento), vale o `updatedAt` |
| `updatedBy` | Novo. Nome do computador que fez a última alteração |
| `deleted` | Novo. Marcas de exclusão para a mesclagem entre computadores (seção 3.5), apagadas após 90 dias |
| `trash` | Novo. Lixeira: o item excluído e o que estava dentro, restaurável por 30 dias |
| Ordem | A ordem das listas `folders`, `notebooks` e `notes` é a ordem mostrada em toda a ferramenta (RF-30 e RF-36 do complemento) |
| Nomes | Pastas e cadernos: obrigatórios, até 100 caracteres; cores em rodízio, como no complemento |

Dados lidos ou importados passam pela mesma validação do complemento: tipos, tamanhos, IDs, status conhecidos e referências a cadernos e pastas existentes; o que for inválido é corrigido ou descartado.

## 5. Home: board consolidado

A Home mostra em uma tela o que está pendente: quatro colunas com contagem, as notas de cada uma e o que foi concluído nos últimos 15 dias. É a primeira tela ao abrir a ferramenta.

### 5.1 Conteúdo

| Área | O que mostra |
| --- | --- |
| Resumo | Uma linha de texto com os totais, por exemplo “Backlog 12, Em andamento 4, Bloqueado 2, Concluído nos últimos 15 dias 7”, também lida pelo atalho de resumo (RF-16 do complemento) |
| Filtro Mostrar | Todas as notas, Notas soltas, Recentes, cada pasta com seus cadernos e os cadernos sem pasta (RF-10). O filtro vale para as quatro colunas |
| Backlog | Notas em `todo`, na ordem da lista |
| Em andamento | Notas em `inprogress` |
| Bloqueado | Notas em `blocked` |
| Concluído (15 dias) | Notas em `done` com `completedAt` nos últimos 15 dias, da mais recente para a mais antiga; um link “Ver todas as concluídas (N)” abre a lista completa |
| Cartão da nota | Título (link que abre a nota), local (caderno ou pasta), **“Atualizada em 05/12/2026 às 14:07”** e, no Concluído, “Concluída em …” |
| Botão Nova nota | No topo, sempre visível; abre a criação (o mesmo do atalho global) |

### 5.2 Estrutura acessível

- Cada coluna é uma `section` com título `h2` que inclui a contagem (“Backlog, 12 notas”) e uma lista `ul`; cada cartão é um `li` com `article` e título `h3`. O leitor de tela navega por títulos e listas sem modo especial.
- O status nunca depende só da cor: o nome da coluna está sempre escrito e cada cartão tem também um ícone com texto alternativo.
- Colunas com muitas notas mostram 50 cartões por vez e o botão “Mostrar mais 50 (N restantes)”, que leva o foco ao primeiro cartão novo (RF-06, adaptado).
- Coluna vazia mostra “Nenhuma nota em Bloqueado”.

### 5.3 Ações no board, todas pelo teclado

| Ação | Teclado | Mouse ou toque |
| --- | --- | --- |
| Abrir a nota | `Enter` no título | Clique no título |
| Próximo ou anterior status | `Alt+Shift+Seta para a direita/esquerda` no cartão | Menu **Ações** do cartão > Mover para Em andamento… |
| Subir ou descer na coluna | `Ctrl+Shift+Seta para cima/baixo` | Menu Ações > Subir, Descer |
| Excluir | `Delete`, com confirmação | Menu Ações > Excluir |
| Arrastar entre colunas | — | Opcional; nunca é o único caminho (WCAG 2.5.7) |

Depois de mover ou excluir, o foco fica no cartão movido (na nova coluna) ou no vizinho, e o anúncio “Status atualizado para Em andamento” ou “Posição 2 de 5” sai por uma região `aria-live` (RA-05 e RA-06 do complemento).

### 5.4 Leiaute

- Tela larga: quatro colunas lado a lado. Abaixo de 960 px: duas colunas. Abaixo de 600 px e com zoom de 400%: uma coluna por vez, empilhadas, sem rolagem horizontal (WCAG 1.4.10).
- A Home é refeita só na coluna afetada por uma mudança, para continuar instantânea com dezenas de milhares de notas.

## 6. Requisitos funcionais

Todo requisito funcional do NotasWorkflowNVDA 1.13.0 tem um equivalente na web; os itens marcados **Novo** vêm deste pedido. Entre parênteses, o ID no SDD do complemento.

| ID | Requisito | Como funciona na web |
| --- | --- | --- |
| RF-01 | Criar nota, caderno e pasta (RF-01) | Botão **Criar** (menu Nota, Caderno, Pasta, Nota a partir de documento) e atalho global de nova nota. Nova nota: Título (obrigatório), Local (padrão: o filtro em uso), Status (padrão: Backlog ou a coluna em foco); ao criar, abre o editor com o foco no Conteúdo |
| RF-02 | Criar caderno e pasta sem sair da Nova nota (RF-33, RF-34) | Botões **Novo caderno…** e **Nova pasta…** na Nova nota e **Nova pasta…** no Novo caderno; o lugar criado já vem escolhido, com o foco nele, e o título digitado continua lá |
| RF-03 | Editar título, local, status e conteúdo (RF-02) | Tela da nota (seção 7). Tags existentes são guardadas, mas não mostradas nem buscadas, como no complemento desde a 1.7.0 |
| RF-04 | Salvamento automático (RF-03) | **A cada 5 segundos**, sem mover o foco (seção 7.2); `Ctrl+S` / `Cmd+S` salva na hora; sair da nota e fechar a aba gravam o pendente |
| RF-05 | Formatação (RF-04) | Menu **Formatação** e atalhos: negrito, itálico, tachado, código, título 2, título 3, lista com marcadores, lista numerada, citação, divisor; aplicar de novo remove |
| RF-06 | Ver as notas por status (RF-05) | Home (seção 5) e tela **Notas**: lista em árvore por status, com contagem, raias fechadas ou abertas como a pessoa deixou |
| RF-07 | Listas longas (RF-06) | Páginas de 50 cartões no board e 200 itens na lista, com “Mostrar mais”; uma nota pedida além da página faz a página dela aparecer |
| RF-08 | Mudar o status (RF-07) | `Alt+Shift+Setas` no cartão ou item, menu Ações e campo Status da nota; ao sair da nota com status ou local mudado, o foco vai para a próxima nota da mesma coluna (“trabalhar a pilha”) |
| RF-08b | Mover para qualquer status | No menu Ações da nota, um item “Mover para …” para cada um dos quatro status; o atual fica desativado (`aria-disabled`) e escrito “(status atual)”. Anuncia “Status atualizado para …”, mostra o Desfazer e `Ctrl+Z` volta. O menu, dentro das tabelas, abre fixo na tela (abaixo ou acima do botão) para não ser cortado pela rolagem da tabela |
| RF-08c | Coluna Alterada em | As tabelas de notas (Home, Notas e Busca) têm a coluna “Alterada em”, com a data e a hora da última alteração (“18/12/2026 às 13:47”, num `<time datetime>`), atualizada quando a nota muda |
| RF-08c2 | Colunas Prioridade e Tarefas | Em todas as tabelas de notas, depois do Título: a prioridade por escrito, com seta, e as tarefas como “2 de 5”; traço quando não há. Nada disso se repete abaixo do título |
| RF-08d | Tarefas dentro da nota | Seção **Tarefas** abaixo do Conteúdo (h3 com o progresso), caixas de marcar; **Nova tarefa** só pelo botão, entre Inserir documento… e Mais ações (sem atalho); Enter inclui e abre outro campo; F2, Delete (com Ctrl+Z), Ctrl+Shift+Setas e menu “…” por tarefa. Ao mover para Concluído com tarefas abertas (campo Status, menu Ações, Alt+Shift+Setas), janela “Concluir a nota com tarefas abertas?” com Cancelar (foco inicial) e Concluir as tarefas e mover (um só Desfazer). Nota em Concluído não desmarca tarefa, e tarefa nova incluída nela já entra marcada. No .md: seção final `## Tarefas` com `- [ ]`/`- [x]` (só a última seção, só linhas de tarefa); mesclagem junta tarefas por texto; busca e exportação incluem as tarefas; limites de 200 tarefas e 300 caracteres. Progresso “2 de 5 tarefas” nas tabelas |
| RF-08e | Data de vencimento | Mais ações > **Vence em…** (janela com `input type="date"`, Salvar, Remover data); seção **Vencimento** depois das Tarefas, com a situação escrita e Alterar data… / Remover data; coluna **Vencimento** nas tabelas, depois de Tarefas: etiqueta com ícone e texto (Atrasada há N dias, Vence hoje, Vence amanhã, Vence em N dias) e a data embaixo; verde com 6 dias ou mais, amarelo de hoje a 5 dias, vermelho atrasada; concluída, só a data; sem data, traço. Muda na virada do dia. Home: quinto cartão **Atrasadas e próximos 7 dias** e lista dessas notas acima das raias, por data; concluídas ficam de fora. Ordem **Vencimento mais próximo** (sem data no fim). No .md: `vence_em: AAAA-MM-DD` (só quando há data; data inválida é ignorada); a verificação inclui a data. Conta de dias em UTC (sem efeito do horário de verão) |
| RF-08f | Notas fixadas na Home | Mais ações > **Fixar na Home** / **Desafixar da Home** na nota e no menu Ações das tabelas, com Desfazer; seção **Fixadas, N notas** (h2) acima dos cartões da Home, escondida sem fixadas: lista de links com o local e botão “…” (Abrir, Subir uma posição, Descer uma posição, Desafixar da Home); ordem com Ctrl/Cmd+Shift+Setas, anúncio “Posição X de N”; no máximo 10 (aviso ao tentar a 11ª); “Fixada na Home” abaixo do título nas tabelas; filtro **Notas fixadas** em Mostrar… e na árvore de Notas, na ordem da seção (sem reordenar por lá). No .md: `fixada: N` (só quando fixada; valor inválido ignorado); a verificação inclui a posição |
| RF-08g | Acordeão na coluna Pessoas | Telas Squads, Cargos e Empresas: com pessoas, a coluna Pessoas é um acordeão (`details`/`summary`) com “N pessoas” (e, para o leitor de tela, “no squad X”, “no cargo X” ou “na empresa X”); aberto, a lista das pessoas ativas em ordem alfabética, cada uma com link para o cadastro e o papel (Squads), o nível (Cargos) ou o squad (Empresas). Sem pessoas: “0”, sem acordeão. Enter ou Espaço abrem e fecham. Incluir, mudar ou arquivar uma pessoa atualiza o número e a lista; o acordeão aberto continua aberto e o foco fica onde estava. Só um aberto por vez em cada tela (`details` com o mesmo `name`, e o mesmo no evento de abrir para navegadores antigos); a linha aberta continua visível quando o de cima fecha |
| RF-08h | Nova anotação de qualquer tela | Ação global **Nova anotação para uma pessoa** (atalho configurável, padrão Ctrl+Shift+O; Control+Shift+O no Mac) e item **Criar… > Anotação para uma pessoa…**, em todas as telas e com uma nota aberta. Janela **Nova anotação**: campo **Pessoa (obrigatório)** (`select`) com as pessoas ativas em ordem alfabética e o squad entre parênteses, atualizado com a janela aberta (cadastradas aparecem, arquivadas somem, a escolha fica); na tela de uma pessoa ela vem escolhida e o foco vai para o Texto; depois Data e Texto como na anotação da pessoa (salva sozinho, Esc salva e fecha). Sem pessoa e com texto: não salva, erro ligado ao campo Pessoa, texto mantido. Trocar a pessoa depois de salvo move a anotação (`updateAnnotation` aceita `personId`). Ao fechar anuncia “Anotação salva para X”. Quem já usava Ctrl+Shift+O em outra ação fica com a sua; a nova ação fica sem atalho |
| RF-08i | Projetos: cadastro e lista | Tela **Projetos** (`#/projetos`, Alt+Shift+J, item no menu; Criar… > **Ideia ou projeto…** de qualquer tela). Cadastro: Título (obrigatório), Descrição (marcação), Status (os das notas), Prioridade (Alta/Média/Baixa), Esforço e Impacto (Alto/Médio/Baixo), Release alvo e Sprint (das listas, com Nova… na própria janela), Squads (vários, os de Pessoas > Squads) e Cadernos vinculados. Lista com filtros (busca no título, Mostrar, Status, Squad, Prioridade, Release, Sprint; lembrados; Limpar filtros), cartões por status que aplicam o filtro, legenda com o que aparece, ordem pela prioridade e depois título, 100 por vez com Mostrar mais; F2 Alterar, Delete arquiva, menu Ações (Abrir, Alterar…, Mover para, Vincular cadernos…, Arquivar/Reativar), Desfazer |
| RF-08j | Projetos: página, releases e sprints | Página `#/projetos/<id>`: Cadastro (Mover para, Arquivar), Squads com as pessoas (acordeão), Cadernos vinculados, Notas dos cadernos por status (20 por vez) e Anotações (como as de pessoas; Lixeira). Telas Releases e Sprints (`#/projetos/releases`, `/sprints`): criar (repetido não duplica), renomear (leva aos projetos), excluir com pergunta e Desfazer (o projeto fica com o texto), coluna Projetos em acordeão. Gravação na pasta `projetos/` (uma pasta por projeto: `_projeto.md` e um .md por anotação; `_releases.md`, `_sprints.md`, `_controle.json`), com verificação, mesclagem, exclusões e edição por fora como notas e pessoas; servidor local valida a área `projetos`. Squad renomeado muda nos projetos. Fora da exportação de notas |
| RF-09 | Ordem das notas (RF-30) | `Ctrl+Shift+Seta para cima/baixo`; “Posição n de total”; nas pontas, “Já está no topo”; em Recentes, aviso de que a ordem é a da última alteração; `updatedAt` não muda |
| RF-10 | Ordem das pastas e cadernos (RF-36) | Mesmas teclas no filtro Mostrar e na árvore Organização; caderno só muda de lugar dentro da sua pasta |
| RF-11 | Mover para caderno ou pasta (RF-08) | **Mover para…** com a árvore Local (Nota solta, pastas com seus cadernos, cadernos sem pasta), começando no lugar atual; “Agora em: Caderno Site (pasta Projetos)” |
| RF-12 | Excluir nota (RF-09) | `Delete` ou botão, com confirmação e **Não** como padrão; vai para a Lixeira; foco na vizinha |
| RF-13 | Filtrar (RF-10) | Filtro **Mostrar** em árvore: Todas, Soltas, Recentes (10 últimas), Pasta: nome (com seus cadernos), Caderno: nome. Na mesma janela, **Vários cadernos**: caixas por pasta, Marcar todos, Desmarcar todos e Mostrar os cadernos marcados (pelo menos um; um só vira Caderno: nome). Filtro `{kind: 'notebooks', ids}`, lembrado nas preferências; caderno excluído sai dele |
| RF-13b | Ordem das raias | Campo **Ordem** na Home e em Notas: Ordem manual (padrão, `Ctrl+Shift+Setas`), Alteradas recentemente, Mais novas primeiro e Mais antigas primeiro (pela criação); empate fica na ordem manual. Preferência `noteSort`, a mesma nas duas telas. Numa ordem automática, mudar a posição avisa "escolha Ordem manual" e o menu Ações não tem Subir nem Descer |
| RF-14 | Cadernos e pastas (RF-11, RF-31, RF-35) | Seção **Pastas e cadernos** na tela **Notas** (a antiga tela Organizar, fora do menu desde a 2.1.0; `#/organizar` abre Notas com o foco na árvore): árvore com Todas as notas, Notas soltas, Notas recentes, pastas com cadernos e cadernos sem pasta; `Enter` mostra as notas do item nas raias de status; Renomear (`F2`), Mover para, Excluir em cascata com contagem na pergunta, `Ctrl+Shift+Seta` para a ordem; pastas abertas lembradas; Pessoas vinculadas acima das raias quando um caderno é mostrado |
| RF-15 | Buscar (RF-12) | Seção 8 |
| RF-16 | Guardar os dados (RF-13, RF-14, RF-17) | Seção 3: `.json` na raiz, gravação segura, troca de pasta nas Configurações, releitura de mudanças externas |
| RF-17 | Importar e exportar dados (RF-15) | Configurações: **Importar** junta por ID e fica com a versão alterada por último; aceita arquivos do complemento e do web original; **Exportar** baixa o `.json` completo |
| RF-18 | Resumo dos status (RF-16) | Linha de resumo da Home e atalho que anuncia os totais |
| RF-19 | Exportar como documento (RF-19) | **Exportar…**: nota, caderno ou pasta em Word (.docx), Markdown (.md) ou HTML; um arquivo com tudo ou um por nota (baixados num .zip); títulos acessíveis, idioma pt-BR, nada sobrescrito |
| RF-20 | Nota a partir de documento e Inserir documento (RF-32) | Lê .docx, .pptx, .txt, .html e .eml no navegador, com as mesmas regras e limites do complemento (50 MB, corte em 1 MB com aviso) |
| RF-21 | Manual de uso (RF-37) | Página **Manual** acessível, aberta pelas Configurações e pela Ajuda (`F1`), com o capítulo “Novidades da versão” |
| RF-22 | **Novo** — Home consolidada | Seção 5 |
| RF-23 | **Novo** — Data de última atualização | Em todo cartão, item de lista, resultado de busca e no topo da nota (seção 7.3) |
| RF-24 | **Novo** — Verificação ortográfica | Seção 7.4 |
| RF-25 | **Novo** — Nova nota de qualquer lugar | Atalho global (seção 9) |
| RF-26 | **Novo** — Lixeira | Itens excluídos restauráveis por 30 dias, com o que estava dentro; esvaziar pede confirmação |
| RF-27 | **Novo** — Desfazer a última ação | Após mover, excluir ou mudar status, um aviso “Desfazer” de 20 segundos que não recebe o foco, e o atalho `Ctrl+Z` fora de campos de texto |
| RF-27b | Avisos somem em 20 s | O Desfazer e os alertas abaixo do cabeçalho (`#avisos-topo`) são removidos depois de 20 s (`src/ui/notices.js`), esperando enquanto o foco ou o ponteiro estão no aviso. Os alertas continuam anunciados quando aparecem |
| RF-28 | **Novo** — Tema claro, escuro e alto contraste | Segue o sistema (`prefers-color-scheme`, `forced-colors`), com escolha manual nas Configurações |

As mensagens faladas do complemento (manual, capítulo “Mensagens faladas”) viram anúncios na região `aria-live` com o mesmo texto, trocando “folha” por “nota”.

> **Pessoas:** a tela de cadastro do time, cadernos vinculados e anotações por pessoa tem especificação própria em [`PESSOAS.md`](PESSOAS.md).

## 7. Editor da nota

A nota abre numa tela própria (endereço `#/nota/<id>`, que o botão Voltar do navegador respeita), com o título da nota no `h1` e no título da aba.

### 7.1 Campos, na ordem de tabulação

| Campo | Tipo | Detalhe |
| --- | --- | --- |
| Título | `input` de texto | Obrigatório, até 200 caracteres; verificação ortográfica ligada |
| Local | Botão que mostra o local atual e abre a árvore Local num `dialog` | Nota solta, pastas e cadernos (RF-11) |
| Status | `select` | Backlog, Em andamento, Bloqueado, Concluído |
| Barra Formatação | `role="toolbar"` com setas entre os botões | Os dez formatos do RF-05, cada botão com `aria-pressed` quando o formato está aplicado no cursor |
| Conteúdo | `textarea` que cresce com o texto | Marcação leve do complemento (`## título`, `- item`, `**negrito**`…); verificação ortográfica ligada |
| Visualizar | Botão alternado | Mostra o conteúdo formatado, somente leitura, logo abaixo; nunca executa HTML |
| Inserir documento… | Botão | RF-20 |
| Situação do salvamento | Texto | Seção 7.2 |
| Atualizada em | `time` | Seção 7.3 |
| Voltar | Botão; também `Esc` | Grava o pendente e volta para onde a nota foi aberta, com o foco no cartão dela (ou na próxima da coluna, RF-08) |

### 7.2 Salvamento automático a cada 5 segundos, sem mover o foco

1. Um relógio fixo de **5 segundos** roda enquanto a ferramenta está aberta. A cada volta, se houver alteração pendente em qualquer nota, os dados vão para o `.json` (seção 3.4).
2. O salvamento **não toca no DOM do editor**: não redesenha campos, não chama `focus()`, não muda `value`, seleção, posição do cursor, rolagem nem o desfazer (`Ctrl+Z`) do campo. A gravação roda fora do fluxo da digitação e nunca bloqueia a tela por mais de 50 ms.
3. Cada nota alterada recebe `updatedAt` no momento da mudança, não no da gravação.
4. A **Situação do salvamento** mostra: Salva · Alterações não salvas… · Salva às 14:32 · Não salva (tentando de novo). O texto muda sem anúncio, para não interromper quem digita com leitor de tela.
5. Só são anunciados, por `aria-live="polite"`: a falha (“Não foi possível salvar. Tentando de novo em 5 segundos.”), a volta ao normal depois de uma falha e `Ctrl+S` (“Nota salva”). A opção **Anunciar o salvamento automático** (desligada por padrão, como no complemento) anuncia também cada gravação.
6. Ao sair da nota, trocar de aba ou fechar a janela, o pendente é gravado na hora; se o navegador fechar antes, a cópia do IndexedDB é gravada na próxima abertura.
7. O intervalo de 5 segundos fica nas Configurações (1 a 30 s) para quem quiser mudar.

### 7.3 Data da última atualização

- No topo da nota, logo abaixo do título: “**Atualizada em 05/12/2026 às 14:07** · Criada em 01/12/2026 · em MacBook do Wellington”, com `<time datetime="…">`.
- Em todo cartão, item de lista e resultado de busca: “Atualizada em 05/12/2026 às 14:07”. Hoje e ontem aparecem como “hoje às 14:07” e “ontem às 09:15”.
- Horário local do computador (América/São Paulo, por exemplo), formato brasileiro, 24 horas; gravado em UTC no arquivo.
- A data na tela da nota muda a cada gravação sem anúncio e sem mexer no foco.

### 7.4 Verificação ortográfica

1. Todos os campos de texto livre (título, conteúdo, nomes de caderno e pasta, busca) têm `spellcheck="true"` e `lang="pt-BR"`. O navegador sublinha em vermelho as palavras erradas e oferece sugestões no clique com o botão direito (ou `Shift+F10` / tecla de menu), como no Teams e no Word.
2. O dicionário é o do navegador e do sistema: no Edge e no Chrome do Windows, o do Windows; no Safari e no Chrome do Mac, o do macOS. “Adicionar ao dicionário” vale para todas as ferramentas do computador.
3. Leitores de tela informam o erro: o NVDA com “Erros de ortografia” ligado em Formatação de documentos; o VoiceOver ao ler a palavra.
4. Configurações: idioma da verificação (Português do Brasil, Inglês) e liga/desliga.
5. A marcação leve não atrapalha: `**palavra**` é verificada como “palavra”.
6. Limite conhecido: a verificação nativa depende de estar ligada no navegador; o manual explica onde ligar. Um corretor próprio (dicionário Hunspell pt-BR dentro da ferramenta) fica como opção futura, se a nativa não bastar.

## 8. Busca rápida

A busca encontra notas pelo título e pelo conteúdo enquanto se digita, sem diferenciar acentos nem maiúsculas, e responde em menos de 50 ms com 100 mil notas (seção 13).

### 8.1 Onde fica

- Campo **Buscar notas** no cabeçalho de todas as telas, dentro de um `role="search"`, alcançado por `Alt+Shift+B` (`Option+Shift+B` no Mac) de qualquer lugar.
- Ao digitar, a tela **Resultados** aparece abaixo do campo sem tirar o foco dele; `Seta para baixo` ou `Enter` leva o foco ao primeiro resultado; `Esc` limpa a busca e volta.

### 8.2 Como encontra

1. Normalização igual à do complemento: minúsculas e sem acentos (“acao” encontra “Ação”); a marcação e o HTML não entram na busca.
2. **Prefixo**: “relat” já encontra “relatório”, para os resultados aparecerem desde as primeiras letras.
3. Frase exata entre aspas: `"plano de ação"`.
4. Filtros opcionais na própria tela: Status e Local (o filtro Mostrar).
5. Relevância igual à do complemento: palavras encontradas ÷ palavras buscadas; no empate, primeiro as que têm as palavras no título, depois a alterada por último.
6. No máximo 100 resultados; sem resultado com relevância zero.

### 8.3 Resultados

- Lista com, em cada item: título (link), status, local, trecho de até 120 caracteres em volta da primeira palavra encontrada com as palavras destacadas em `mark`, relevância em porcentagem e “Atualizada em …”.
- O título da lista diz quantos há: “Resultados: 12 notas”. A contagem é anunciada (`aria-live="polite"`) 500 ms depois de parar de digitar, uma vez, sem roubar o foco: “12 notas encontradas” ou “Nenhuma nota encontrada”.
- Voltar de uma nota aberta pela busca devolve o foco ao mesmo resultado, com a lista atualizada.

### 8.4 Como fica rápida

- Índice invertido num Web Worker: cada nota vira uma lista de palavras normalizadas (título com peso maior); a busca cruza as listas em vez de percorrer todo o texto.
- O índice é montado em lotes na abertura, sem travar a tela; até terminar, a busca usa a varredura simples e avisa “Preparando a busca…”.
- Mudanças em uma nota atualizam só a entrada dela no índice.
- Cada tecla cancela a consulta anterior; o resultado só é mostrado para a última versão do texto digitado.

## 9. Atalhos de teclado

O atalho de nova nota funciona em qualquer tela e em qualquer campo, inclusive no meio da digitação de outra nota. Todos os atalhos usam modificadores, são reconhecidos pela posição da tecla (`event.code`, que funciona com Option no Mac) e podem ser trocados ou desligados nas Configurações, com aviso de conflito.

### 9.1 Globais (de qualquer lugar)

| Ação | Windows | Mac |
| --- | --- | --- |
| **Nova nota** | `Alt+Shift+N` | `Option+Shift+N` |
| Buscar | `Alt+Shift+B` | `Option+Shift+B` |
| Ir para a Home | `Alt+Shift+H` | `Option+Shift+H` |
| Ir para Notas (lista por status) | `Alt+Shift+L` | `Option+Shift+L` |
| Ir para pastas e cadernos (em Notas) | `Alt+Shift+O` | `Option+Shift+O` |
| Ir para Pessoas (time e anotações) | `Alt+Shift+P` | `Option+Shift+P` |
| Anunciar o resumo dos status | `Alt+Shift+R` | `Option+Shift+R` |
| Lista de atalhos | `Alt+Shift+K` | `Option+Shift+K` |
| Salvar agora | `Ctrl+S` | `Cmd+S` |

### 9.2 Nova nota de qualquer lugar

1. O atalho abre a janela modal **Nova nota** (`dialog`) com o foco no Título; o que estava pendente na nota aberta é gravado antes.
2. `Enter` cria e abre a nota nova com o foco no Conteúdo; `Esc` cancela e devolve o foco exatamente ao elemento e à posição do cursor de antes.
3. Com uma pergunta de confirmação aberta, o atalho não age e anuncia “Responda a pergunta aberta antes de criar uma nota”.
4. O botão **Nova nota** no cabeçalho faz o mesmo para quem usa mouse ou toque.

### 9.3 Dentro das telas

| Tecla | Onde | Ação |
| --- | --- | --- |
| `Enter` | Cartão, item, resultado | Abrir a nota |
| `Alt+Shift+Seta para a direita/esquerda` | Cartão, item | Status seguinte / anterior |
| `Ctrl+Shift+Seta para cima/baixo` (`Cmd+Shift` no Mac) | Cartão, item, Mostrar, Pastas e cadernos | Subir / descer uma posição |
| `Delete` | Cartão, item, Pastas e cadernos | Excluir, com confirmação |
| `F2` | Pastas e cadernos, nota nas raias | Renomear |
| `Setas` | Árvores e barra Formatação | Navegar; direita/esquerda abre e fecha ramos |
| `Ctrl+B`, `Ctrl+I` (`Cmd` no Mac) | Conteúdo | Negrito, itálico |
| `Esc` | Nota, janelas | Voltar ou fechar (a nota grava antes) |

### 9.4 Conflitos verificados

- `Ctrl+N`, `Cmd+N`, `Ctrl+T` e `Ctrl+W` são do navegador e não são usados.
- `Ctrl+Option` (VoiceOver) e `Insert` / `Caps Lock` (NVDA e JAWS) nunca são usados.
- No Windows, `Alt+Shift` sozinho troca o idioma do teclado quando há mais de um instalado; com a letra junto não troca, e o manual explica como trocar o atalho se houver incompatibilidade.
- Nenhum atalho de uma tecla só (WCAG 2.1.4).

## 10. Acessibilidade (WCAG 2.2 A e AA)

Todos os 55 critérios de sucesso A e AA da WCAG 2.2 são requisito de aceite; a tabela abaixo diz como cada grupo é atendido e como é testado. Os requisitos RA-01 a RA-13 do complemento valem também, traduzidos para a web.

| Critério | Nível | Como é atendido | Teste |
| --- | --- | --- | --- |
| 1.1.1 Conteúdo não textual | A | Ícones decorativos com `aria-hidden`; ícones com função têm nome no botão | axe, revisão |
| 1.3.1 Informações e relações | A | `header`, `nav`, `main`, `h1`–`h3`, listas, `label` ligado a cada campo, `fieldset` + `legend`, árvores com `role="tree"` e `aria-level` | axe, unidade de componentes |
| 1.3.2 Sequência significativa / 2.4.3 Ordem do foco | A | Ordem do DOM = ordem visual = ordem de tabulação da seção 7.1; sem `tabindex` positivo | E2E de tabulação |
| 1.3.4 Orientação / 1.3.5 Propósito da entrada | AA | Funciona em retrato e paisagem; campos de nome do computador com `autocomplete` adequado | E2E em viewport retrato |
| 1.4.1 Uso de cor | A | Status sempre escrito; erros com texto e ícone, não só vermelho | Revisão, teste em escala de cinza |
| 1.4.3 Contraste mínimo / 1.4.11 Contraste não textual | AA | Texto ≥ 4,5:1, texto grande ≥ 3:1, bordas de campos, foco e ícones ≥ 3:1, nos temas claro, escuro e alto contraste (seção 11) | Teste automático dos pares de tokens + axe |
| 1.4.4 Redimensionar texto / 1.4.10 Refluxo / 1.4.12 Espaçamento | AA | Unidades `rem`; zoom de 200% sem perda; 320 px de largura sem rolagem horizontal; estilos de espaçamento do 1.4.12 sem cortar texto | E2E a 320 px e com CSS de espaçamento injetado |
| 1.4.13 Conteúdo em foco ou passar o mouse | AA | Dicas fecham com `Esc`, não somem ao passar o mouse sobre elas | E2E |
| 2.1.1 Teclado / 2.1.2 Sem bloqueio | A | Tudo pelo teclado; janelas modais com `dialog` nativo, `Esc` sempre fecha | E2E só com teclado |
| 2.1.4 Atalhos de uma tecla | A | Nenhum; todos com modificador e configuráveis | Unidade do módulo de atalhos |
| 2.2.1 Ajustável por tempo / 2.2.2 Pausar | A | Nenhum limite de tempo; o salvamento de 5 s não interrompe nada; os avisos (Desfazer e alertas do topo) somem em 20 s, esperam enquanto o foco ou o ponteiro estão neles e são anunciados; o Desfazer tem alternativa permanente (`Ctrl+Z` e Lixeira) | Revisão |
| 2.4.1 Pular blocos / 2.4.2 Título da página | A | Link “Pular para o conteúdo”; `title` muda a cada tela (“Relatório mensal — Notas Workflow”) | E2E |
| 2.4.4 Propósito do link / 2.4.6 Cabeçalhos e rótulos | A / AA | Links com o título da nota; rótulos dizem o que mostram e quantos itens (RA-08) | axe, revisão |
| 2.4.5 Várias formas | AA | Home, Notas (raias e árvore de pastas e cadernos) e busca chegam à mesma nota | Revisão |
| 2.4.7 Foco visível / **2.4.11 Foco não encoberto** | AA | Contorno de 3 px com contraste ≥ 3:1; cabeçalho fixo não cobre o item em foco (`scroll-padding-top`) | E2E com captura do foco |
| 2.5.1 a 2.5.4 Gestos, cancelamento, rótulo no nome, movimento | A | Ações no `click`; nome acessível contém o texto visível | axe |
| **2.5.7 Movimentos de arrastar** | AA | Arrastar é opcional; mover sempre tem botão e teclado | E2E |
| **2.5.8 Tamanho do alvo (mínimo)** | AA | Alvos de pelo menos 24 × 24 px (padrão de 44 px nos botões principais) | Teste automático de medidas |
| 3.1.1 / 3.1.2 Idioma | A / AA | `lang="pt-BR"`; trechos em outro idioma marcados | axe |
| 3.2.1 a 3.2.4 Previsibilidade | A / AA | Foco e mudança de valor não mudam de tela; navegação igual em todas as telas | E2E |
| **3.2.6 Ajuda consistente** | A | Link Ajuda sempre no mesmo lugar do cabeçalho | E2E |
| 3.3.1 a 3.3.4 Erros e rótulos | A / AA | Erro escrito junto ao campo, ligado por `aria-describedby`, foco no primeiro campo com erro; excluir sempre confirma e tem Lixeira | E2E |
| **3.3.7 Entrada redundante** | A | Na Nova nota, o título digitado continua ao criar caderno ou pasta (RF-02); Local e Status lembram a última escolha | E2E |
| **3.3.8 Autenticação acessível** | AA | Não se aplica: não há login | — |
| 4.1.2 Nome, função, valor | A | HTML nativo primeiro; ARIA só onde não há elemento nativo (árvores, barra de ferramentas), seguindo o ARIA Authoring Practices | axe, unidade |
| 4.1.3 Mensagens de status | AA | Uma região `aria-live="polite"` e uma `assertive` (só para erros); anúncios curtos, sem mover o foco | E2E lendo as regiões |

Regras adicionais: o foco nunca se perde após criar, mover, excluir ou fechar (RA-06); `prefers-reduced-motion` desliga animações; `forced-colors` (alto contraste do Windows) mantém bordas e foco visíveis. Antes de cada versão, um roteiro manual com NVDA + Chrome no Windows e VoiceOver + Safari no Mac (seção 14).

## 11. Design system e tokens Itaú

Substituída por [`LAYOUT-ITAU.md`](LAYOUT-ITAU.md), que vale para **todas as telas atuais e para toda tela nova**: cores (laranja `#FF6200`, azul `#000066`), tipografia, espaços, ícones de contorno, cabeçalho em duas faixas, cartões, tabela, botões, campos, janelas, foco e os critérios LAY-01 a LAY-12. Os valores ficam em `src/css/tokens.css`, e o teste ACE-04 recusa qualquer par de tokens abaixo da WCAG 2.2 AA.

## 12. Segurança e privacidade

Nenhum dado sai do computador: a ferramenta não faz requisições para a internet e não executa nada que venha das notas. Os requisitos RS-01 a RS-11 do complemento foram adaptados para o navegador.

| ID | Requisito |
| --- | --- |
| RS-01 | Sem rede: `Content-Security-Policy` com `default-src 'self'`, `connect-src 'self'` (só o servidor local), sem CDN, sem fontes ou scripts externos, sem telemetria |
| RS-02 | Conteúdo das notas nunca vai para o `console`, nem em erros |
| RS-03 | Sem `eval`, `new Function`, `innerHTML` com dados da pessoa, nem `document.write`; HTML das notas é montado com `textContent` e elementos criados um a um |
| RS-04 | Arquivos de dados e importações acima de 200 MB são recusados sem ler tudo; documentos acima de 50 MB não são lidos |
| RS-05 | Validação de tudo o que é lido ou importado (seção 4): tipos, tamanhos, IDs, status e referências |
| RS-06 | HTML vindo do arquivo passa por um analisador com lista fixa de marcas permitidas; `script`, `style`, atributos e eventos são descartados; a visualização nunca executa nada |
| RS-07 | Gravação atômica com cópia de segurança; arquivo danificado é guardado, nunca apagado |
| RS-08 | Nenhum caminho vem dos dados: nome do arquivo fixo; exportações com nomes limpos (sem separadores, caracteres proibidos e nomes reservados do Windows, até 80 caracteres) |
| RS-09 | Excluir pede confirmação com **Não** como padrão e diz quanto será excluído; a Lixeira guarda 30 dias |
| RS-10 | Servidor local só em `127.0.0.1`, com token por sessão, conferência de `Origin` e `Host` (contra DNS rebinding) e sem listagem de pastas |
| RS-11 | Apagar a ferramenta não apaga o `.json`; o manual diz onde ele fica |
| RS-12 | Dependências só para testes (`devDependencies`); a aplicação entregue não tem nenhuma; `npm audit` sem alerta alto ou crítico |
| RS-13 | Dados sensíveis: o `.json` é texto legível, protegido pelas permissões do perfil e do OneDrive. Criptografia com senha fica como opção futura, porque exigiria digitar a senha em cada computador |

## 13. Requisitos não funcionais e desempenho

A busca, mudar status e abrir uma nota têm de continuar instantâneos com **50 mil notas**, o volume esperado para o uso real (dezenas de milhares). Cada limite abaixo é medido automaticamente (seção 14) e reprova a versão se for ultrapassado.

**Metas revistas em dezembro de 2026 para as notas em arquivos .md** (um arquivo por nota, em vez de um .json único), com a leitura e a gravação dos arquivos num Web Worker. O volume de referência passou de 100 mil para 50 mil notas. As metas saíram do medido no Chromium (10 mil / 50 mil notas: abrir 2,5 s / 12 s; gravar 0,46 s / 2,3 s; mesclar 1,1 s / 6 s; maior travada digitando 0 / 90 ms; tela bloqueada na gravação 0 / 0), com cerca do dobro de folga. Busca, status e abrir nota mantêm as metas originais. A abertura ainda lê todos os arquivos: a próxima etapa é abrir pela cópia guardada no navegador e conferir a pasta em segundo plano.

Máquinas de referência: MacBook Air M1 com 8 GB e notebook Windows com Core i5 de 8ª geração e 8 GB, Chrome e Safari atuais. Os números são o percentil 95 de 20 execuções.

| ID | Medida | 10 mil notas | 50 mil notas |
| --- | --- | --- | --- |
| RNF-01 | Abrir a ferramenta até a Home utilizável (primeira vez neste navegador) | ≤ 5 s | ≤ 25 s |
| RNF-01b | Abrir de novo, pelo cache do navegador; a pasta é conferida em seguida, em segundo plano | ≤ 1,5 s | ≤ 5 s |
| RNF-02 | Busca: da tecla ao resultado na tela | ≤ 30 ms | ≤ 50 ms (pior caso ≤ 150 ms) |
| RNF-03 | Montagem do índice de busca, em segundo plano | ≤ 0,5 s | ≤ 3 s |
| RNF-04 | Maior travada da tela enquanto se digita no Conteúdo, inclusive durante o salvamento de 5 s | ≤ 50 ms | ≤ 200 ms |
| RNF-05 | Salvamento: tempo de tela bloqueada (arquivos montados e gravados num Worker) | ≤ 50 ms | ≤ 50 ms |
| RNF-06 | Salvamento: tempo total até os arquivos gravados (em segundo plano) | ≤ 2 s | ≤ 5 s |
| RNF-07 | Mudar status ou ordem de uma nota | ≤ 50 ms | ≤ 100 ms |
| RNF-08 | Abrir uma nota | ≤ 50 ms | ≤ 100 ms |
| RNF-09 | Mesclar 50 notas mudadas fora da ferramenta (outro computador ou editor): tempo total / maior travada da tela | ≤ 2,5 s / ≤ 200 ms | ≤ 13 s / ≤ 800 ms |
| RNF-10 | Memória da página (sem contar o Worker dos arquivos) | ≤ 150 MB | ≤ 400 MB |
| RNF-11 | Lighthouse (página local) | Desempenho ≥ 90, Acessibilidade 100, Boas práticas ≥ 95 | — |

Outros requisitos: funciona sem internet; abre no Chrome, Edge, Safari e Firefox das duas últimas versões; tamanho total da aplicação ≤ 500 KB sem o manual; nenhum passo de compilação obrigatório para usar (módulos ES carregados direto).

## 14. Plano de testes e gate de qualidade

Toda alteração roda as cinco suítes — unidade, funcional, acessibilidade, segurança e desempenho — e só é aceita com **zero falhas**, como no processo de versão do complemento. O comando único é `npm test`.

### 14.1 Suítes

| Suíte | Ferramenta | O que cobre | Critério |
| --- | --- | --- | --- |
| Unidade (UNI) | `node:test` (Node 22, sem dependência) | `model`, `store`, `markup` (ida e volta sem perda), `search` (normalização, prefixo, aspas, relevância, trecho), `merge` (todos os casos de conflito e exclusão), validação, importador e exportador, atalhos | Cobertura ≥ 90% das linhas do núcleo |
| Funcional (FUN) | Playwright em Chromium, WebKit (Safari) e Firefox | Cada RF da seção 6, de ponta a ponta, só com teclado, nos modos de armazenamento A, B e C | 100% dos casos passando nos três motores |
| Acessibilidade (ACE) | `@axe-core/playwright` com regras WCAG 2.2 A e AA + testes próprios | axe em todas as telas e estados (vazio, cheio, erro, modal aberto, temas claro, escuro e alto contraste); ordem de tabulação; foco após cada ação; regiões `aria-live`; contraste de todos os pares de tokens; alvos ≥ 24 px; refluxo a 320 px; zoom de 200%; espaçamento do 1.4.12; nenhum atalho de uma tecla | Zero violações |
| Segurança (SEG) | Testes próprios + `npm audit` + ESLint com regras de segurança | Nenhuma requisição de rede (Playwright bloqueia e reprova qualquer uma); HTML hostil importado não executa; arquivos gigantes, danificados e com IDs inválidos; servidor local recusa outra origem, outro host e falta de token | Zero falhas, zero alertas altos |
| Desempenho (PERF) | Playwright + `performance.now()` + Long Tasks API, com massa de 10 mil e 100 mil notas (`gerar-massa.mjs`) | Todos os RNF da seção 13, **inclusive a busca**: 50 consultas variadas (1 a 4 palavras, prefixos, sem resultado, frase), digitação letra a letra e consultas durante o salvamento | Percentil 95 dentro do limite |
| Manual (DOC) | Teste próprio | Manual da versão atual, com todos os controles, atalhos e o capítulo de novidades; manual acessível (axe) | Zero falhas |

### 14.2 Casos obrigatórios dos pontos novos

| ID | Caso | Resultado esperado |
| --- | --- | --- |
| FUN-AS-01 | Digitar sem parar por 30 s no Conteúdo | O `.json` é gravado a cada 5 s (6 gravações, ± 1); `document.activeElement`, `selectionStart`, `selectionEnd` e `scrollTop` nunca mudam; nenhum anúncio em `aria-live` |
| FUN-AS-02 | Fechar a aba 1 s depois de digitar | O texto está no `.json` ou volta do IndexedDB ao reabrir |
| FUN-AS-03 | Falha de gravação simulada | “Não salva” na tela, um anúncio de erro, nova tentativa em 5 s, nada perdido |
| FUN-DT-01 | Editar uma nota | “Atualizada em” muda na nota, no cartão e na busca; ordem não muda a data |
| FUN-SP-01 | Campos de texto livre | Todos com `spellcheck="true"` e `lang` correto; desligar nas Configurações muda todos |
| FUN-SC-01 | Atalho de nova nota em cada tela, dentro de campos, com menu aberto e com nota em edição | A Nova nota abre com foco no Título; `Esc` devolve o foco ao ponto exato de antes; com confirmação aberta, não abre e avisa |
| FUN-HM-01 | Home com notas concluídas há 14, 15 e 16 dias | As duas primeiras aparecem em Concluído; a terceira só em “Ver todas” |
| FUN-SY-01 | Dois navegadores na mesma pasta editando notas diferentes | Os dois arquivos convergem com as duas mudanças |
| FUN-SY-02 | Dois navegadores editando a mesma nota | Nada perdido: texto local fica no editor e a outra versão vira nota “(versão de …)” |
| FUN-SY-03 | Excluir num computador | A nota não volta pelo outro |
| PERF-BU-01 | Busca com 100 mil notas | p95 ≤ 50 ms; nenhuma tarefa longa enquanto se digita |

### 14.3 Gate e relatórios

1. `npm test` roda todas as suítes e grava `reports/execucoes.json` e `reports/ULTIMA-EXECUCAO.md`, como o `run_all.py` do complemento.
2. Um gancho `pre-commit` roda unidade, acessibilidade e segurança; o `pre-push` e a integração contínua no GitHub Actions rodam tudo, inclusive desempenho.
3. Falha registrada em `reports/PROBLEMAS-<versão>.md` (ID, gravidade, causa, correção) e corrigida até zero falhas.
4. `npm run release` roda tudo de novo e se recusa a gerar o pacote `.zip` se algum teste falhar; gera `reports/RELATORIO-TESTES-<versão>.md`.
5. Roteiro manual por versão (`docs/TESTES-MANUAIS.md`): NVDA + Chrome e JAWS + Edge no Windows, VoiceOver + Safari no Mac, verificação ortográfica real, pasta no OneDrive em dois computadores.

## 15. Estrutura do projeto, entregas e fora do escopo

### 15.1 Repositório

```
notas-workflow-web/
  index.html  catalogo.html  servidor.mjs
  Abrir Notas.command   Abrir Notas.cmd
  css/   tokens.css  base.css  componentes.css
  js/    core/ (model, store, markup, search, merge, exporter, importer)
         storage/ (fsAccess, localServer, idbCache, download)
         ui/ (home, lista, nota, busca, organizar, config, dialogo, anunciar, atalhos)
         workers/ (search.worker, save.worker)
  manual/  MANUAL.md  manual.html
  tests/   unit/  e2e/  a11y/  security/  perf/  gerar-massa.mjs  run-all.mjs
  docs/    SDD.md  SDD-TESTES.md  TESTES-MANUAIS.md
  reports/
  package.json   (só devDependencies: @playwright/test, @axe-core/playwright, eslint)
```

### 15.2 Entregas, em ordem

1. Núcleo (`core/`) com testes de unidade, compatível com arquivos do complemento.
2. Armazenamento nos modos A, B e C, com mesclagem e testes de sincronização.
3. Tokens, componentes e catálogo, com testes de contraste e axe.
4. Home, lista por status, nota com salvamento de 5 s, data de atualização e ortografia.
5. Busca com Worker e testes de desempenho.
6. Pastas e cadernos em Notas, Lixeira, importar, exportar como documento, nota a partir de documento.
7. Configurações, atalhos configuráveis, manual, relatório de testes da versão 1.0.0.

Cada entrega passa pelo gate da seção 14 antes da seguinte.

### 15.3 Fora do escopo da 1.0.0

- Login, contas, nuvem própria e uso por várias pessoas no mesmo arquivo ao mesmo tempo.
- Busca semântica ou qualquer IA (exigiria rede).
- Editor rico `contenteditable` (D-04), corretor ortográfico próprio e criptografia do arquivo: candidatos a versões futuras.
- Leitura de .doc, .ppt, .rtf, .pdf e .msg, como no complemento.
- Anexos de imagens e arquivos dentro das notas.

### 15.4 Riscos

| Risco | Tratamento |
| --- | --- |
| Safari e Firefox não gravam arquivos pela página | Servidor local (D-01 B) |
| OneDrive com o arquivo só na nuvem ou em conflito | Mesclagem antes de gravar, cópias “versão de …”, recomendação de manter a pasta no dispositivo; o OneDrive pode criar `notas-workflow-web-<computador>.json` em conflitos, e a ferramenta oferece importar esse arquivo |
| Navegador pede permissão da pasta a cada abertura (modo A) | Um clique no aviso do topo; documentado |
| Tokens oficiais do Itaú diferentes dos públicos | Troca do `tokens.css` + teste de contraste automático |
| Verificação ortográfica desligada no navegador | Aviso nas Configurações e no manual |
