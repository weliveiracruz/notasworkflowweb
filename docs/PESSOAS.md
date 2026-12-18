# Notas Workflow: especificação da funcionalidade Pessoas

> **Situação:** implementada no Notas Workflow Web (branch `pessoas`). Os 15 critérios de aceite têm teste automatizado: FUN-PES-01 a 05, ACE-20 a 22 e UNI PES-01 a 08 (veja `SDD-TESTES.md`).

Dec 15, 2026 · @wellington cruz

## Objetivo e escopo

Pessoas é uma nova área do Notas Workflow Web para o coordenador (tech manager) acompanhar o time: cadastro de cada pessoa, cadernos vinculados a ela e um histórico de anotações com data. Ela fica dentro da ferramenta atual: mesmo menu, mesma pasta de dados, mesmo salvamento automático e mesmo visual.

**Faz parte:** cadastrar, listar em tabela, alterar e arquivar pessoas; vincular um ou mais cadernos a cada pessoa; criar anotações por pessoa, em ordem cronológica.

**Não faz parte:** login, acesso de outras pessoas à ferramenta, avaliação com notas ou metas, e mudanças no complemento NVDA ou no app Android.

**Princípio: sempre permissivo.** A ferramenta aceita o que for digitado e avisa, em vez de impedir. Só o nome da pessoa e o texto da anotação são obrigatórios. Nome repetido, campo vazio ou data antiga nunca bloqueiam o salvamento.

Nas tabelas abaixo, **Pedido** é o que foi solicitado. **Proposto** é um complemento sugerido para o fluxo funcionar, que pode ser retirado.

## Requisitos: pessoas

A tela **Pessoas** entra no menu principal, entre Notas e Lixeira (o Organizar entrou na tela Notas na 2.1.0), no endereço `#/pessoas`.

| ID | Requisito | Como funciona | Origem |
| --- | --- | --- | --- |
| PE-01 | Item no menu | **Pessoas** é um item do menu principal, presente em todas as telas | Pedido |
| PE-02 | Cadastrar pessoa | Botão **Nova pessoa** abre uma janela com o foco em Nome. Ao salvar, a pessoa aparece na tabela e o foco vai para a linha dela | Pedido |
| PE-03 | Listar em tabela | Uma linha por pessoa, em ordem alfabética, com as colunas Nome, Cargo, Nível, Papel, Squad, Cadernos (quantidade) e Ações | Pedido |
| PE-04 | Alterar pessoa | Ação **Alterar** (ou `F2` na linha) abre a mesma janela já preenchida. Anotações e cadernos vinculados não mudam | Pedido |
| PE-05 | Arquivar pessoa | Ação **Arquivar** tira a pessoa da lista de ativas e guarda o cadastro, os vínculos e todas as anotações. O aviso **Desfazer** aparece, sem pergunta de confirmação | Pedido |
| PE-06 | Ver arquivadas e reativar | Filtro **Mostrar**: Ativas (padrão), Arquivadas, Todas. A ação **Reativar** devolve a pessoa à lista de ativas | Proposto |
| PE-07 | Filtrar por squad | Campo **Squad** acima da tabela: Todas (padrão), cada squad cadastrada e Sem squad | Proposto |
| PE-08 | Nome repetido | Salva e avisa: “Já existe outra pessoa com este nome” | Proposto |

### Campos do cadastro

| Campo | Obrigatório | Regra |
| --- | --- | --- |
| Nome | Sim | Até 100 caracteres |
| Cargo | Não | Texto livre, por exemplo “Engenheiro de software” |
| Nível | Não | Texto curto: aceita número (“3”) ou nome (“Sênior”) |
| Papel | Não | O que a pessoa faz no time, por exemplo “Referência técnica” ou “QA” |
| Squad | Não | Texto livre |

Cargo, Nível, Papel e Squad sugerem os valores já usados em outras pessoas, para manter o mesmo nome em todo o time.

## Requisitos: cadernos vinculados

Cada pessoa pode ter um ou mais cadernos vinculados, e o mesmo caderno pode estar em várias pessoas. O vínculo é só uma referência: o caderno continua no lugar dele, sem mover nem copiar notas.

| ID | Requisito | Como funciona | Origem |
| --- | --- | --- | --- |
| CV-01 | Vincular cadernos | Botão **Vincular cadernos** na tela da pessoa abre a lista de cadernos, agrupada por pasta, com uma caixa de seleção em cada um. Dá para marcar vários de uma vez | Pedido |
| CV-02 | Ver os cadernos da pessoa | Tabela com Caderno, Pasta, Notas (quantidade) e Ações | Pedido |
| CV-03 | Abrir um caderno | O nome do caderno abre a tela Notas já filtrada por ele | Proposto |
| CV-04 | Desvincular | Ação **Desvincular**, com aviso Desfazer. O caderno e as notas não são excluídos | Proposto |
| CV-05 | Criar caderno ao vincular | Botão **Novo caderno** na janela de vínculo. O caderno criado já vem marcado | Proposto |
| CV-06 | Ver as pessoas de um caderno | Na tela Notas, o caderno escolhido na árvore mostra “Pessoas vinculadas”, com link para cada uma | Proposto |
| CV-07 | Caderno excluído | Some da lista da pessoa. Se for restaurado da Lixeira, o vínculo volta | Proposto |

Renomear um caderno ou mudá-lo de pasta mantém o vínculo.

## Requisitos: anotações por pessoa

Abrir uma pessoa leva a `#/pessoas/<id>`, com o nome no título da tela e três seções, nesta ordem: **Cadastro**, **Cadernos vinculados** e **Anotações**. As anotações vão da mais antiga para a mais recente.

| ID | Requisito | Como funciona | Origem |
| --- | --- | --- | --- |
| AN-01 | Abrir a pessoa | `Enter` ou clique no nome, na tabela de pessoas | Pedido |
| AN-02 | Criar anotação | Botão **Nova anotação** abre o editor com o foco em Texto. A anotação pertence só àquela pessoa | Pedido |
| AN-03 | Data em cada anotação | O campo Data vem com o dia de hoje e pode ser trocado, para registrar depois uma conversa que já aconteceu | Pedido |
| AN-04 | Ordem cronológica | Ordena pelo campo Data. No mesmo dia, vale a hora em que a anotação foi criada. Trocar a data reposiciona a anotação | Pedido |
| AN-05 | Inverter a ordem | Botão **Mais recentes primeiro**. A escolha fica lembrada no navegador | Proposto |
| AN-06 | Alterar anotação | Mesmo editor, com salvamento automático. A data da anotação não muda sozinha | Proposto |
| AN-07 | Excluir anotação | Pede confirmação e vai para a Lixeira de 30 dias, como as notas | Proposto |
| AN-08 | Anotar em pessoa arquivada | Permitido. A tela mostra “Pessoa arquivada” abaixo do nome | Proposto |

O texto usa o mesmo editor das notas: marcação leve, tabelas, colar do Word e do Excel, verificação ortográfica e limite de 1 MB. Anotações não têm status e não aparecem na Home nem na tela Notas.

## Requisitos: squads e cargos

Pedido de 17/12/2026. Decisões: os campos da pessoa continuam texto livre, com sugestões filtradas; squads e cargos têm telas próprias.

| ID | Requisito |
| --- | --- |
| SC-01 | Os botões **Novo squad** e **Novo cargo** ficam ao lado de **Nova pessoa**, na tela Pessoas. Abaixo deles, os links **Squads (N)** e **Cargos (N)** levam às telas próprias, `#/pessoas/squads` e `#/pessoas/cargos`. |
| SC-02 | **Novo squad**: Nome (obrigatório) e os papéis do squad. Em **Papéis já criados**, caixas de seleção com todos os papéis criados em outros squads, cada uma dizendo em quais squads já é usada. Em **Novo papel**, digita e pressiona Enter (ou **Adicionar papel**) para criar; os novos aparecem numa lista com **Remover**. Um novo com o mesmo nome de um existente (sem diferenciar maiúsculas e acentos) não é duplicado: o existente é marcado e o anúncio diz "QA já existe: marcado". |
| SC-03 | **Novo cargo**: Nome (obrigatório) e os níveis do cargo, do mesmo jeito: **Níveis já criados** em outros cargos e **Novo nível**. Os níveis ficam na ordem em que foram criados (Júnior, Pleno, Sênior). |
| SC-04 | Telas **Squads** e **Cargos**: tabela em ordem alfabética (Nome, Papéis ou Níveis, Pessoas, Empresas, Ações) com **Alterar** (também `F2` na linha) e **Excluir**. Renomear um squad ou cargo muda também nas pessoas que o têm (sem diferenciar maiúsculas e acentos), com o anúncio de quantas foram atualizadas. Excluir não pergunta, mostra Desfazer e não mexe nas pessoas (o texto do campo continua) nem nos papéis e níveis, que seguem disponíveis para outros squads e cargos. |
| SC-05 | No cadastro da pessoa, os campos continuam texto livre, mas sugerem: **Squad** e **Cargo**, os cadastrados; **Papel**, os papéis do squad digitado; **Nível**, os níveis do cargo digitado. Sem squad ou cargo cadastrado, sugerem todos os papéis ou níveis e os valores já usados no time. |
| SC-06 | Um arquivo `.md` para cada lista, na pasta `pessoas`: `_squads.md` (cada `## Nome` é um squad e cada `- Papel` embaixo dele, um papel dele), `_papeis.md` (um `- Nome` por papel), `_cargos.md` (cada `## Nome` é um cargo e cada `- Nível` embaixo, em ordem) e `_niveis.md`. Cada item leva no fim da linha um comentário, que não aparece na visualização do Markdown, com id, data de alteração e verificação. Vão para os outros computadores pela mesma mesclagem: fica a alteração mais recente, item por item, e a exclusão vale. Ficam fora da exportação de notas. |
| SC-07 | Os quatro arquivos podem ser editados num editor de texto. Uma linha nova vira item novo, com o mesmo id em todos os computadores, porque o id vem do nome. Uma linha mudada ganha data nova e vale na mesclagem. Uma linha apagada vira exclusão. Um papel ou nível citado num squad ou cargo e ausente da lista é criado. Um arquivo que sumiu inteiro não apaga nada. |

## Requisitos: empresa

| ID | Requisito |
| --- | --- |
| EM-01 | Na pessoa (Nova pessoa e Alterar), o campo **Empresa**, depois de Squad. Texto livre, com sugestão das empresas já cadastradas. Uma empresa nova entra na lista sozinha; a mesma empresa escrita de outro jeito (maiúsculas, acentos) reaproveita a existente. |
| EM-02 | A lista de empresas fica em `pessoas/_empresas.md` (um `- Nome` por empresa), como a de níveis, e é mesclada entre computadores item por item. A empresa da pessoa fica no `_pessoa.md`. Os arquivos de pessoa gravados antes do campo não contam como mudados por fora. |
| EM-03 | Na tela Pessoas, a tabela ganha a coluna **Empresa**. Ao escolher um squad no filtro, aparece e é anunciado o resumo: "CX Analytics: 4 pessoas. Empresas: Itaú 3, Accenture 1." O resumo conta as pessoas que a tabela mostra (Ativas, Arquivadas ou Todas), da empresa com mais pessoas para a com menos, e "Sem empresa" por último. O filtro também lista os squads cadastrados ainda sem ninguém. |
| EM-05 | **Nova empresa** fica ao lado de Novo cargo, e o link **Empresas (N)** junto de Squads e Cargos. A janela tem só o Nome (obrigatório). Uma empresa com o mesmo nome de uma existente (maiúsculas e acentos à parte) não é criada de novo: o anúncio diz "A empresa Itaú já existe". |
| EM-06 | Tela **Empresas** (`#/pessoas/empresas`): tabela com Nome, Pessoas (ativas), Squads (as squads dessas pessoas, com quantas em cada) e Ações. **Alterar** (também `F2`) renomeia a empresa e as pessoas dela, anunciando quantas foram atualizadas; o nome de outra empresa existente é recusado. **Excluir** não pergunta, mostra Desfazer e não mexe nas pessoas. |
| EM-04 | Nas telas Squads e Cargos, a coluna **Empresas** mostra a mesma contagem das pessoas ativas de cada squad ou cargo. |

## Dados e armazenamento

Cada pessoa é uma pasta e cada anotação é um arquivo `.md`, seguindo o modelo atual das notas. Os arquivos ficam em `pessoas/`, ao lado de `notas/`: dentro de `notas/`, a ferramenta os leria como notas comuns.

```
NotasWorkflowWeb/
  notas/
  pessoas/
    _controle.json            exclusões e Lixeira
    Ana Souza/
      _pessoa.md              cadastro
      2026-12-15 a1b2c3.md    uma anotação
```

| Registro | Campos |
| --- | --- |
| Pessoa | `id`, `nome`, `cargo`, `nivel`, `papel`, `squad`, `cadernos` (lista de ids), `arquivadaEm` (vazio se ativa), `criadaEm`, `atualizadaEm` |
| Anotação | `id`, `pessoaId`, `data` (dia escolhido), `criadaEm`, `atualizadaEm`, texto |

- **Salvamento:** ciclo de 5 segundos já existente, em segundo plano e sem mover o foco. Só os arquivos alterados são gravados.
- **Vários computadores:** a mesclagem é por pessoa e por anotação. Fica a versão mais recente; se os dois lados mudaram, a outra é preservada como cópia.
- **Data sem fuso:** `data` guarda só o dia (`2026-12-15`), para não mudar de dia entre computadores.
- **Servidor local:** hoje só aceita caminhos dentro de `notas/`. Precisa aceitar também `pessoas/`, com as mesmas validações.
- **Dados existentes:** nada em `notas/` é alterado. A pasta `pessoas/` é criada no primeiro cadastro.
- **Privacidade:** as anotações falam de pessoas do time. A pasta `pessoas/` entra no `.gitignore` e fica fora da exportação de notas. Os cadernos vinculados continuam comuns: as notas deles aparecem na Home, na busca e na exportação.

## Acessibilidade e teclado

Tudo funciona só com o teclado e com leitor de tela, em conformidade com a WCAG 2.2 AA, como no resto da ferramenta.

- **Tabela de pessoas:** tabela HTML nativa, com legenda (“Pessoas ativas, 15”), cabeçalhos de coluna e o nome como cabeçalho da linha.
- **Histórico:** cada seção da pessoa tem um título de nível 2, e cada anotação, um título de nível 3 com a data por extenso, como “15 de dezembro de 2026”. Assim dá para saltar de uma anotação a outra pela tecla de títulos.
- **Ações:** cada botão diz a quem se refere, por exemplo “Arquivar Ana Souza”.
- **Foco:** ao arquivar, vai para a próxima linha, ou para **Nova pessoa** se a tabela ficar vazia. Ao fechar uma janela, volta para onde estava.
- **Anúncios:** “Ana Souza arquivada”, “Ana Souza reativada”. O salvamento automático não é anunciado.
- **Erros:** ligados ao campo, em texto, com o foco no campo: “Digite o nome da pessoa”.

| Tecla | Onde | Ação |
| --- | --- | --- |
| `Alt+Shift+P` (Mac: `Option+Shift+P`) | Qualquer tela | Ir para Pessoas; configurável |
| `Enter` | Nome na tabela | Abrir o histórico |
| `F2` | Linha da pessoa | Alterar o cadastro |
| `Delete` | Anotação | Excluir, com confirmação |
| `Esc` | Janelas | Na anotação, salva e fecha. No cadastro, cancela |

## Critérios de aceite

A funcionalidade está pronta quando todos os itens abaixo passam em teste automatizado e os testes atuais continuam passando.

1. O item Pessoas aparece no menu de todas as telas e abre a lista.
2. Cadastrar uma pessoa só com o nome funciona, e ela aparece na tabela em ordem alfabética.
3. Salvar sem nome mostra o erro e mantém o que foi digitado nos outros campos.
4. Cadastrar um nome repetido salva e mostra o aviso.
5. Alterar nome, cargo, nível, papel ou squad mantém as anotações e os cadernos vinculados.
6. Arquivar tira a pessoa das ativas; em Arquivadas, o cadastro, os vínculos e as anotações estão completos. Reativar desfaz.
7. Vincular três cadernos de uma vez mostra os três na tela da pessoa, e as notas deles continuam no mesmo lugar.
8. O mesmo caderno vinculado a duas pessoas aparece nas duas. Desvincular de uma não afeta a outra.
9. Renomear ou mover um caderno mantém o vínculo. Excluir tira da lista, e restaurar devolve.
10. Uma anotação nova recebe a data de hoje e aparece só no histórico daquela pessoa.
11. Com anotações de 10/12, 01/12 e 15/12, criadas nessa sequência, a ordem mostrada é 01/12, 10/12, 15/12.
12. Trocar a data de uma anotação muda a posição dela, sem perder o foco.
13. Pessoas, vínculos e anotações continuam lá depois de fechar e abrir a ferramenta, e aparecem em outro computador pelo OneDrive.
14. Nenhuma anotação de pessoa aparece na Home, em Notas ou nos arquivos de `notas/`.
15. As telas novas não têm falhas na verificação automática de acessibilidade, e o fluxo completo funciona só com o teclado.

## Pontos a confirmar (decisões aplicadas)

- [x] **Squads e cargos na pessoa:** sugerir e filtrar, com texto livre (não lista fechada).
- [x] **Onde gerenciar:** telas próprias, Squads e Cargos, a partir da tela Pessoas.
- [x] **Arquivos:** um `.md` para cada lista (squads, papéis, cargos e níveis), e não um por item nem um `.json`.

Sem outra resposta, valeu a opção indicada em cada item. Qualquer uma pode ser mudada depois.

- [x] **Permissivo:** sem bloqueios. Só o nome (no cadastro) é obrigatório; nome repetido salva e avisa; anotar em pessoa arquivada é permitido.
- [x] **Versão:** só o Notas Workflow Web. O complemento NVDA e o Android ficam para depois.
- [x] **Ordem inicial:** da mais antiga para a mais recente. O botão **Mais recentes primeiro** inverte e a escolha fica lembrada.
- [x] **Nível:** aceita número ou nome (texto curto).
- [x] **Busca geral:** as anotações ficam fora da busca, da Home, de Notas e da exportação de notas.
