# Notas Workflow Web: novo layout no padrão visual do Itaú

> **Situação:** implementado em 18/12/2026 (próxima versão depois da 2.0.0). **Vale para todas as telas atuais e para toda tela nova** (seção 14).
> **Base:** Notas Workflow Web 2.0.0 (`fonte/`).
> **Referência:** https://www.itau.com.br, lida em 18/12/2026 na versão de computador (1440 px).
> **Onde fica:** `docs/LAYOUT-ITAU.md`.
> **Substitui:** a seção 11 de `ESPECIFICACAO.md` (Design system e tokens Itaú).

## 1. Objetivo

Trocar a aparência da ferramenta para seguir as cores, a tipografia, os espaços, os ícones e a estrutura de página do site do Itaú.

**Muda:** `tokens.css`, `app.css`, a estrutura do cabeçalho, os cartões da Home, os ícones e a cor do manual.

**Não muda:** funcionalidades, atalhos, textos anunciados, ordem de tabulação, nomes de campos e botões, formato dos dados e desempenho.

**Regra de desempate:** quando o padrão do site e a WCAG 2.2 AA discordarem, vale a WCAG. Cada caso está marcado como **Adaptação**.

Origem de cada valor neste documento:

- **Medido:** lido no CSS ou no estilo calculado do site.
- **Adaptação:** valor do site ajustado por acessibilidade ou pelo tipo de ferramenta.
- **Proposto:** não existe no site e foi criado para completar o layout.

## 2. Decisões que dependem de você

| ID | Decisão | Recomendação |
| --- | --- | --- |
| L-01 | Fontes Itau Display, Itau Text e Itau Icon | Usar só se já estiverem instaladas no computador. Não colocar os arquivos no repositório nem no pacote sem autorização do time de marca |
| L-02 | Ícones oficiais | Pedir os SVGs ao time do design system. Até lá, desenhar equivalentes próprios (seção 6) |
| L-03 | Logo do Itaú | Não usar. Manter o símbolo “N”, para a ferramenta não ser confundida com um canal oficial do banco |
| L-04 | Cartões de resumo na Home (seção 7.2) | Incluir. É a peça que mais aproxima a Home do site |
| L-05 | Rodapé (seção 7.6) | Deixar para a última fase ou retirar |

**A confirmar com o design system interno:** o site público usa tokens com prefixo `--ids_`, do tema `varejo.css`. Se houver um tema próprio para ferramentas internas, os valores dele prevalecem, e só a seção 3 muda.

## 3. Cores

### 3.1 Cores do site (medidas)

| Token do site | Valor | Uso no site |
| --- | --- | --- |
| `--ids_color_action_primary_base` | `#FF6200` | Laranja: cabeçalho e botão principal |
| `--ids_color_action_primary_variant` | `#E55800` | Laranja ao passar o mouse ou pressionar |
| `--ids_color_action_secondary_base` | `#000066` | Azul: botão secundário e links |
| `--ids_color_action_secondary_variant` | `#000D3C` | Azul ao passar o mouse ou pressionar |
| `--ids_color_text_heading_01` | `#000000` | Títulos |
| `--ids_color_text_body_02` | `#4C4C4C` | Texto de apoio |
| `--ids_color_bg_base` | `#FFFFFF` | Fundo da página e dos cartões |
| `--ids_color_bg_variant_01` | `#F1F2F4` | Fundo alternativo e menu aberto |
| `--ids_color_border_soft` | `#CFD1D3` | Borda dos cartões e divisórias |
| `--ids_color_border_strong` | `#5D636F` | Borda forte |
| `--ids_color_feedback_information` | `#001FBD` | Informação |
| `--ids_color_feedback_success` | `#0B5B38` | Sucesso |
| `--ids_color_feedback_error` | `#CC0000` | Erro |
| `--ids_color_feedback_alert` | `#FFCC00` | Alerta, sempre com texto preto |
| `--ids_color_action_disabled_base` | `#CFD1D3` | Fundo desativado |
| `--ids_color_action_disabled_variant` | `#999999` | Texto desativado |

O laranja usado hoje na ferramenta, `#EC7000`, e o azul `#1C2B6B` **não** são os do site atual. Devem sair.

### 3.2 Regras de contraste

| Combinação | Contraste | Regra |
| --- | --- | --- |
| Branco sobre `#FF6200` | 3,00:1 | Só texto de 20 px em negrito ou ícones. Nunca texto menor |
| Branco sobre `#E55800` | 3,67:1 | Igual à anterior |
| `#FF6200` sobre branco | 3,00:1 | Só ícones e faixas. Nunca texto comum |
| `#FF6200` sobre `#F1F2F4` | 2,68:1 | **Proibido**, inclusive em ícones |
| `#000066` sobre branco | 17,62:1 | Links e botões secundários |
| `#000066` sobre `#FF6200` | 5,87:1 | Indicador de foco no cabeçalho |
| `#4C4C4C` sobre branco | 8,59:1 | Texto de apoio |
| `#4C4C4C` sobre `#F1F2F4` | 7,67:1 | Texto de apoio na barra de ferramentas |
| `#CFD1D3` sobre branco | 1,53:1 | Só decoração. Nunca como borda de campo |
| `#5D636F` sobre branco | 6,03:1 | Borda de campos (**Adaptação**) |

A folga do branco sobre `#FF6200` é mínima: qualquer laranja mais claro reprova.

### 3.3 Cores dos status

| Status | Texto | Ícone | Fundo da etiqueta |
| --- | --- | --- | --- |
| Backlog | `#001FBD` | `#001FBD` | `#E6E9F8` |
| Em andamento | `#3B3B3B` | `#FF6200` no título da raia, `#3B3B3B` na etiqueta | `#FFEFE6` |
| Bloqueado | `#CC0000` | `#CC0000` | `#FAE6E6` |
| Concluído | `#0B5B38` | `#0B5B38` | `#E7EFEB` |

**Vencimento** (fora do Itaú, a pedido): etiqueta como a de status, sempre com ícone e texto. Verde `#0B5B38` em `#CDEBD9`, amarelo `#3D2F00` em `#FFE07A`, vermelho `#9C0000` em `#FAD1D1`. No tema escuro: `#9BE8C0` em `#12402A`, `#FFE07A` em `#574500`, `#FFC9C9` em `#611919`. Tokens `--prazo-*`.

Os fundos são as cores do site a 10% sobre branco. O status continua sempre escrito, nunca só por cor.

### 3.4 Novo `tokens.css`

Os nomes atuais foram mantidos, porque `app.css` e o teste ACE-04 dependem deles. Escreva os valores em hexadecimal de seis dígitos, sem `var()`: o teste só lê esse formato.

```css
:root {
  --itau-laranja: #FF6200;
  --itau-laranja-hover: #E55800;
  --itau-laranja-suave: #FFEFE6;
  --itau-azul: #000066;
  --itau-azul-hover: #000D3C;
  --itau-azul-suave: #E6E6F0;

  --cor-fundo: #FFFFFF;
  --cor-fundo-alt: #F1F2F4;
  --cor-superficie: #FFFFFF;
  --cor-texto: #000000;
  --cor-texto-suave: #4C4C4C;
  --cor-borda: #CFD1D3;
  --cor-borda-campo: #5D636F;
  --cor-erro: #CC0000;
  --cor-sucesso: #0B5B38;
  --cor-info: #001FBD;
  --cor-link: #000066;
  --cor-link-hover: #000D3C;
  --cor-topo: #FF6200;
  --cor-topo-texto: #FFFFFF;
  --cor-primario: #FF6200;
  --cor-primario-texto: #FFFFFF;
  --cor-primario-hover: #E55800;
  --cor-secundario: #000066;
  --cor-secundario-hover: #E6E6F0;
  --cor-desativado: #CFD1D3;
  --cor-desativado-texto: #4C4C4C;
  --cor-foco: #000066;
  --cor-foco-externo: #FFFFFF;
  --cor-marca-fundo: #F1F2F4;
  --cor-mark: #FFEFE6;
  --cor-aviso-fundo: #3B3B3B;
  --cor-aviso-texto: #FFFFFF;

  --status-todo: #001FBD;
  --status-todo-fundo: #E6E9F8;
  --status-inprogress: #3B3B3B;
  --status-inprogress-icone: #FF6200;
  --status-inprogress-fundo: #FFEFE6;
  --status-blocked: #CC0000;
  --status-blocked-fundo: #FAE6E6;
  --status-done: #0B5B38;
  --status-done-fundo: #E7EFEB;

  --fonte: "Itau Text", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --fonte-titulo: "Itau Display", "Itau Text", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --fonte-mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;

  --texto-xs: 0.875rem;
  --texto-base: 1rem;
  --texto-md: 1.125rem;
  --texto-lg: 1.25rem;
  --texto-xl: 1.5rem;
  --texto-xxl: 2rem;
  --altura-linha: 1.5;

  --esp-1: 0.25rem;
  --esp-2: 0.5rem;
  --esp-3: 0.75rem;
  --esp-4: 1rem;
  --esp-5: 1.25rem;
  --esp-6: 1.5rem;
  --esp-8: 2rem;
  --esp-10: 2.5rem;
  --esp-12: 3rem;
  --esp-14: 3.5rem;

  --raio: 0.5rem;
  --raio-botao: 0.75rem;
  --raio-cartao: 1rem;
  --raio-janela: 1rem;
  --raio-etiqueta: 0.25rem;
  --raio-pilula: 999px;
  --alvo: 2.75rem;
  --altura-botao: 3.125rem;
  --largura-pagina: 80rem;

  --tempo-rapido: 150ms;
  --curva-padrao: cubic-bezier(0.4, 0, 0.6, 1);

  --sombra-cartao: none;
  --sombra-janela: 0 12px 32px rgba(0, 0, 0, 0.28);
  color-scheme: light;
}
```

`--cor-desativado-texto` é uma **Adaptação**: o site usa `#999999`, que é pouco legível sobre `#CFD1D3` (1,86:1). A WCAG isenta controles desativados, mas aqui eles continuam legíveis.

### 3.5 Tema escuro (Proposto)

O site não traz tema escuro. Os valores abaixo mantêm a ferramenta coerente. Aplique-os nos dois blocos: `@media (prefers-color-scheme: dark)` e `:root[data-tema="escuro"]`.

```css
:root[data-tema="escuro"] {
  --itau-laranja: #FF7824;
  --itau-laranja-hover: #FF8A3D;
  --itau-laranja-suave: #3D2113;
  --cor-fundo: #121212;
  --cor-fundo-alt: #1E1E1E;
  --cor-superficie: #1E1E1E;
  --cor-texto: #F2F2F2;
  --cor-texto-suave: #C4C4C4;
  --cor-borda: #4A4A4A;
  --cor-borda-campo: #9A9A9A;
  --cor-erro: #FF8080;
  --cor-sucesso: #5FD39A;
  --cor-info: #9DB2FF;
  --cor-link: #9DB2FF;
  --cor-link-hover: #FFFFFF;
  --cor-topo: #1E1E1E;
  --cor-topo-texto: #FFFFFF;
  --cor-primario: #FF7824;
  --cor-primario-texto: #121212;
  --cor-primario-hover: #FF8A3D;
  --cor-secundario: #9DB2FF;
  --cor-secundario-hover: #2A2A2A;
  --cor-desativado: #4A4A4A;
  --cor-desativado-texto: #F2F2F2;
  --cor-foco: #FFFFFF;
  --cor-foco-externo: #FF7824;
  --cor-marca-fundo: #2A2A2A;
  --cor-mark: #3D2113;
  --status-todo: #9DB2FF;
  --status-todo-fundo: #2A2A2A;
  --status-inprogress: #FF8A3D;
  --status-inprogress-icone: #FF8A3D;
  --status-inprogress-fundo: #2A2A2A;
  --status-blocked: #FF8080;
  --status-blocked-fundo: #2A2A2A;
  --status-done: #5FD39A;
  --status-done-fundo: #2A2A2A;
  color-scheme: dark;
}
```

No tema escuro, o cabeçalho é cinza-escuro com uma linha laranja de 4 px embaixo, para evitar uma faixa laranja muito luminosa.

## 4. Tipografia

Famílias do site: **Itau Display** nos títulos, **Itau Text** no restante e **Itau Icon** nos ícones.

| Elemento na ferramenta | Família | Tamanho / linha | Peso | Origem |
| --- | --- | --- | --- | --- |
| Título da tela (`h1`) | Display | 32 / 48 px | 700 | Medido (escala do site) |
| Título de seção (`h2`) | Display | 24 / 32 px | 700 | Medido |
| Título de raia ou cartão | Display | 20 / 28 px | 700 | Medido |
| Menu do cabeçalho | Text | 20 / 26 px | 700 | Medido |
| Botão principal e secundário | Text | 20 / 26 px | 700 | Medido |
| Texto comum e tabela | Text | 16 / 24 px | 400 | Medido |
| Título da nota na tabela | Text | 16 / 24 px | 700 | Proposto |
| Data, status e dica | Text | 14 / 20 px | 400 ou 700 | Medido (escala do site) |

Regras:

- Não usar 12 px, embora a escala do site tenha esse tamanho (**Adaptação**).
- Não usar texto em itálico nas mensagens de lista vazia.
- Usar `rem` em todos os tamanhos.
- Se as fontes não estiverem instaladas, entra a fonte do sistema. O layout tem de funcionar nos dois casos.

## 5. Espaço, forma e movimento

| Item | Valor | Origem |
| --- | --- | --- |
| Base de espaçamento | 4 px: 4, 8, 12, 16, 20, 24, 32, 40, 48, 56 | Medido |
| Largura máxima da página | 1280 px, com 56 px de margem interna (1168 px de conteúdo) | Medido |
| Espaço vertical de cada seção | 36 px em cima e embaixo | Medido |
| Espaço entre cartões | 32 px | Medido |
| Margem interna do cartão | 24 px | Medido |
| Raio do cartão | 16 px | Medido |
| Raio do botão | 12 px | Medido |
| Raio do botão pequeno e do campo | 8 px | Medido no botão, Proposto no campo |
| Raio da etiqueta | 4 px | Medido |
| Borda do cartão | 1 px, `#CFD1D3`, sem sombra | Medido |
| Transição | 150 ms, `cubic-bezier(0.4, 0, 0.6, 1)` | Medido (tokens) |

Quebras de tela do site: **768, 1024, 1280 e 1600 px** (48, 64, 80 e 100 rem).

Densidade (**Adaptação**): o site é uma vitrine, e a ferramenta lista milhares de notas. Por isso as linhas da tabela têm 48 px no mínimo, o espaço entre raias é de 24 px e o espaço vertical das seções é de 24 px.

## 6. Ícones

O site desenha os ícones com a fonte Itau Icon, escrevendo o nome do ícone como texto. **Não adotar essa técnica:** sem a fonte instalada, a tela mostraria a palavra “busca_outline” no lugar do desenho. A função `icon()` de `src/ui/dom.js`, com SVG embutido e `aria-hidden="true"`, deve ser mantida.

Os nomes abaixo foram testados no site e têm desenho. Use-os para pedir os SVGs.

| Uso na ferramenta | Nome em `icon()` | Ícone do Itaú |
| --- | --- | --- |
| Home | `home` (novo) | `home_outline` |
| Notas, nota | `note` | `documento_outline` |
| Pessoas | `person` (novo) | `usuario_outline` |
| Lixeira, excluir | `trash` (novo) | `excluir_outline` |
| Configurações | `settings` (novo) | `configuracao_outline` |
| Buscar | `search` | `busca_outline` |
| Criar | `plus` | `mais` |
| Ajuda | `help` (novo) | `ajuda_outline` |
| Filtro Mostrar | `filter` (novo) | `filtro_outline` |
| Backlog | `backlog` | `comprovante_outline` |
| Em andamento | `inprogress` | `relogio_outline` |
| Bloqueado | `blocked` | `cadeado_outline` |
| Concluído | `done` | `confirmacao_outline` |
| Salvo | `check` | `check` |
| Aviso, erro | `warn` | `aviso_outline` |
| Editar | `edit` (novo) | `editar_outline` |
| Fechar | `close` (novo) | `fechar` |
| Voltar | `back` | `seta_esquerda` |
| Avançar em link | `next` (novo) | `seta_direita` |
| Abrir e recolher | `down`, `up` (novos) | `seta_baixo`, `seta_cima` |
| Ordenar | `sort` (novo) | `ordenar_outline` |
| Importar, exportar | `upload`, `download` (novos) | `upload_outline`, `download_outline` |
| Data | `calendar` (novo) | `calendario_outline` |

Não encontrei desenho com os nomes que testei para **pasta, caderno, organizar, teclado e mais ações (três pontos)**. Podem existir com outro nome: confirme no design system. Até lá, mantenha os SVGs atuais, redesenhados no mesmo estilo.

Estilo do desenho: área de 24 × 24, contorno de cerca de 2 px, cantos arredondados, sem preenchimento, uma cor só (`currentColor`).

A função `icon()` atual só aceita um `path` preenchido. Ela precisa aceitar também ícones de contorno (`fill: none`, `stroke: currentColor`).

Ícone nunca substitui texto, exceto no botão “…” da tabela, que já tem nome acessível.

## 7. Estrutura das telas

### 7.1 Cabeçalho, em duas faixas

No site, a faixa laranja leva marca e menu, com uma faixa clara de ação logo abaixo quando o menu abre. A ferramenta usa as duas faixas de forma permanente.

**Faixa 1, laranja** (`#FF6200`, 80 px de altura):

1. Símbolo “N”, quadrado branco de 48 px, raio 12 px, letra `#000066`
2. Nome “Notas Workflow”, branco, Display, 20 px, negrito
3. Menu: Home, Notas, Pessoas, Lixeira, Configurações (o Organizar virou a seção Pastas e cadernos da tela Notas)

**Faixa 2, cinza-clara** (`#F1F2F4`, borda inferior de 1 px `#CFD1D3`):

1. Campo Buscar notas e botão **Buscar** (secundário)
2. Botão **Criar…** (principal)
3. Botão **Atalhos** (texto, azul) e link **Ajuda** (azul)
4. Linha de situação: “Salvo em … · 1 nota nesta visualização”, 14 px, `#4C4C4C`

Motivos:

- A linha de situação tem 14 px e não pode ficar em branco sobre laranja (3,00:1).
- O botão principal laranja não apareceria sobre a faixa laranja.
- A ordem no HTML continua a mesma, e a tabulação não muda.

Item de menu atual: traço branco de 4 px, com 16 px de largura, centralizado embaixo do texto, como no site, mais `aria-current="page"`. Ao passar o mouse, o texto fica sublinhado.

O cabeçalho **não** fica fixo na rolagem, ao contrário do site (**Adaptação**): com zoom alto, uma faixa fixa cobre o item em foco.

HTML esperado em `src/index.html`:

```html
<header class="topo">
  <div class="topo-marca">
    <div class="topo-interno">
      <p class="marca">…</p>
      <nav id="navegacao" aria-label="Principal">…</nav>
    </div>
  </div>
  <div class="topo-ferramentas">
    <div class="topo-interno">
      <form id="form-busca" class="busca" role="search">…</form>
      <div class="topo-acoes" id="topo-acoes">…</div>
      <p class="estado">…</p>
    </div>
  </div>
</header>
```

Os `id` não mudam. `.topo-interno` tem largura máxima de 80 rem e margem interna lateral de 56 px (16 px abaixo de 768 px).

### 7.2 Home

Ordem de cima para baixo:

1. **Título “Home”**, com “Mostrando: …” e o botão **Mostrar…** à direita
2. **Cartões de resumo** (Proposto), inspirados em “Resolva as questões do dia a dia”
3. **Quatro raias**, uma embaixo da outra, como hoje

**Cartões de resumo:** quatro cartões lado a lado, cada um com ícone de 24 px, nome do status em negrito e quantidade, por exemplo “3 notas”.

- São botões dentro de uma lista. Ao acionar, o foco vai para o título da raia.
- O nome acessível é “Backlog, 3 notas”.
- Não usar link com `#`, porque o endereço da ferramenta já usa `#/`.
- Colunas: 4 a partir de 1024 px, 2 a partir de 768 px e 1 abaixo disso.
- O parágrafo `#resumo-status` continua no HTML, visualmente oculto, com o mesmo texto de hoje.
- São atualizados junto com o resumo, sem anúncio extra.

**Raias:**

- Cartão branco, borda de 1 px `#CFD1D3`, raio 16 px, margem interna 24 px, sem sombra.
- Sai a faixa colorida no topo. A identificação fica no ícone colorido e no nome escrito.
- A quantidade fica ao lado do nome, em 16 px, `#4C4C4C`.
- Mensagem vazia em texto normal, 16 px, `#4C4C4C`.
- “Ver todas as concluídas (0)” vira link azul, em negrito, com seta à direita, como “Quero aproveitar” no site.

### 7.3 Tabela de notas

| Parte | Estilo |
| --- | --- |
| Cabeçalho | 14 px, negrito, `#4C4C4C`, linha inferior de 1 px `#5D636F` |
| Linha | Mínimo de 48 px, divisória de 1 px `#CFD1D3`, última sem divisória |
| Mouse ou foco na linha | Fundo `#F1F2F4` |
| Título da nota | 16 px, negrito, `#000066`, sublinhado |
| Local | 16 px, `#4C4C4C` |
| Botão “…” | 44 × 44 px, raio 8 px, sem borda, ícone `#3B3B3B` |

As larguras de coluna e a reciclagem de linhas continuam iguais, por causa do desempenho.

### 7.4 Demais telas

| Tela | Aplicação |
| --- | --- |
| Notas | Raias recolhíveis no estilo do cartão, com seta à direita apontando para baixo ou para cima |
| Notas, Pastas e cadernos | Árvore em um cartão. Item mostrado com fundo `#F1F2F4` e barra lateral azul de 4 px |
| Pessoas, Squads, Cargos, Empresas | Mesma tabela da seção 7.3. Filtros em linha, acima da tabela |
| Pessoa | Um cartão para o cadastro, um para os cadernos e um para as anotações |
| Busca | Filtros em um cartão. Resultados na tabela, com destaque `#FFEFE6` e negrito |
| Lixeira | Um cartão com divisórias, no lugar de um cartão por item |
| Configurações | Um cartão por grupo, com título de 20 px |
| Nota | Janela com raio 16 px, título de 24 px e barra de formatação em `#F1F2F4` |
| Manual (`static/manual.html`) | Mesmas cores. Elas estão escritas direto no arquivo, linhas 9 a 15 |

### 7.5 Telas pequenas e zoom

- **Abaixo de 1024 px:** o menu passa para uma segunda linha na faixa laranja.
- **Abaixo de 768 px:** margens de 16 px, busca na largura toda e botões abaixo dela.
- **320 px:** sem rolagem horizontal da página. Só a tabela pode rolar, dentro do cartão.
- Não esconder o menu atrás de um botão: os itens ficam sempre disponíveis.

### 7.6 Rodapé (Proposto)

Faixa `#4C4C4C` com texto branco (8,59:1), em uma linha: “Notas Workflow Web”, versão e link para o manual. Sem CNPJ, endereço, logo ou texto institucional do banco.

## 8. Componentes

### 8.1 Botões

| Tipo | Normal | Mouse ou pressionado | Uso |
| --- | --- | --- | --- |
| Principal | Fundo `#FF6200`, texto branco | Fundo `#E55800` | Uma ação principal por área |
| Secundário | Transparente, texto e borda de 1 px `#000066` | Fundo `#E6E6F0`, texto `#000D3C` | Buscar, Mostrar…, Cancelar |
| Texto | Transparente, texto `#000066`, sublinhado | Texto `#000D3C` | Atalhos, Mostrar mais |
| Perigo | Transparente, texto e borda `#CC0000` | Fundo `#FAE6E6` | Excluir |
| Só ícone | Transparente, ícone `#3B3B3B` | Ícone `#000000`, fundo `#F1F2F4` | “…” e fechar |
| Desativado | Fundo `#CFD1D3`, texto `#4C4C4C` | Igual | Sem `opacity` |

Medidas do principal e do secundário: altura mínima de 50 px, margem interna de 10 × 23 px, raio 12 px, texto de 20 px em negrito. O texto do botão principal **não pode** ficar abaixo de 20 px, porque perderia o contraste mínimo.

### 8.2 Campos

- Altura mínima de 48 px, raio 8 px, borda de 1 px `#5D636F`, fundo branco.
- Rótulo acima, 16 px, negrito, sempre visível. O da busca continua visualmente oculto.
- Erro: borda de 2 px `#CC0000`, ícone e texto escrito.
- Caixas de seleção e opções: 24 px, com `accent-color: #000066`.

### 8.3 Etiqueta de status

Raio 4 px, margem interna 4 × 8 px, texto de 14 px em negrito, cores da seção 3.3, ícone e texto, sem borda. Em alto contraste, recebe borda.

**Correção incluída:** perto do fim de `app.css`, na parte Pessoas, uma regra `.etiqueta { color: var(--cor-texto-suave) }` anula as cores de status. É por isso que a etiqueta Backlog aparece cinza hoje. Renomeie essa regra para uma classe própria de Pessoas.

### 8.4 Janelas, menus e avisos

| Componente | Estilo |
| --- | --- |
| Janela | Branca, raio 16 px, margem interna 24 px, título de 24 px, fundo escurecido `rgba(0, 0, 0, 0.6)` |
| Botões da janela | À direita, com o principal por último |
| Menu Criar e “…” | Branco, raio 12 px, borda `#5D636F`, itens de 48 px |
| Aviso de erro | Fundo `#FAE6E6`, ícone `#CC0000`, texto preto |
| Desfazer | Fundo `#3B3B3B`, texto branco, raio 4 px |

### 8.5 Foco

O site usa o contorno padrão do navegador. A ferramenta mantém o próprio, mais visível (**Adaptação**):

```css
:focus-visible {
  outline: 3px solid var(--cor-foco);
  outline-offset: 2px;
  box-shadow: 0 0 0 6px var(--cor-foco-externo);
}
```

O azul `#000066` aparece bem sobre branco (17,62:1), cinza-claro (15,73:1) e laranja (5,87:1).

## 9. Arquivos a alterar

| Arquivo | Alteração |
| --- | --- |
| `src/css/tokens.css` | Substituir pelos tokens das seções 3.4 e 3.5 |
| `src/css/app.css` | Cabeçalho, botões, campos, cartões, tabela, etiquetas, janelas, avisos e quebras de tela. Trocar cores fixas (`#1C2B6B`, `#FFFFFF`, `rgba(14, 22, 56, …)`) e `--itau-laranja-texto` por tokens |
| `src/index.html` | Duas faixas no cabeçalho, sem mudar `id` nem ordem |
| `src/ui/dom.js` | Ícones novos e suporte a contorno |
| `src/ui/views/home.js` | Cartões de resumo e seta no link |
| `src/ui/views/*.js` | Só classes e agrupamento em cartões |
| `static/manual.html` | Cores das linhas 9 a 15 |
| `tests/a11y/acessibilidade.spec.mjs` | Ajustes da seção 10 |
| `docs/ESPECIFICACAO.md` | Seção 11 aponta para este documento |
| `CHANGELOG.md` | Entrada da nova versão |

Restrições técnicas:

- O `index.html` é um arquivo único com política de segurança que bloqueia recursos externos. Nada de CDN, Google Fonts ou atributo `style=""`.
- Não carregar CSS, fontes ou imagens direto do site do Itaú.
- O tamanho total continua em até 500 KB (hoje, cerca de 373 KB).
- As classes `.coluna`, `.coluna-*`, `.coluna-titulo`, `.raia-*`, `.cartao-titulo`, `.cartao-local`, `.resultado`, `.arvore-linha` e o `id` `topo-acoes` são usados pelo código ou pelos testes. Não renomear.

## 10. Testes e critérios de aceite

**ACE-04 vai reprovar** se não for ajustado: ele exige 4,5:1 entre `cor-topo-texto` e `cor-topo`, e o laranja com branco tem 3,00:1. A mudança correta é baixar esse par para 3 **e** criar um teste que garanta texto grande no cabeçalho. Não basta baixar o limite.

| ID | Critério |
| --- | --- |
| LAY-01 | Todos os textos da faixa laranja têm pelo menos 20 px e peso 700, no estilo calculado |
| LAY-02 | Todos os botões principais têm texto de pelo menos 20 px e peso 700 |
| LAY-03 | ACE-04 cobre também os pares novos: status sobre o fundo da etiqueta, desativado, aviso e botão secundário |
| LAY-04 | Nenhuma cor antiga (`#EC7000`, `#1C2B6B`, `#A84A00`, `#FDEBDC`) permanece em `src/` ou `static/` |
| LAY-05 | A ordem de tabulação do cabeçalho é igual à da versão 2.0.0 |
| LAY-06 | Os nomes acessíveis de botões, campos e regiões já existentes não mudam |
| LAY-07 | Cada cartão de resumo diz status e quantidade, e leva o foco ao título da raia |
| LAY-08 | Sem rolagem horizontal da página em 320 px e com zoom de 200% e 400% |
| LAY-09 | Foco visível nas duas faixas do cabeçalho, nos cartões e na tabela, nos temas claro e escuro |
| LAY-10 | Em alto contraste, cartões, etiquetas e botões mantêm borda |
| LAY-11 | A tela funciona com e sem as fontes Itaú instaladas |
| LAY-12 | Todos os testes existentes passam, e as metas de desempenho não pioram |

Roteiro manual com leitor de tela (VoiceOver e NVDA):

1. Percorrer o cabeçalho com Tab e conferir se a ordem e os nomes são os mesmos.
2. Na Home, acionar cada cartão de resumo e conferir onde o foco para.
3. Conferir se nenhum nome de ícone é lido.
4. Mudar o status de uma nota e conferir se há um único anúncio.

## 11. Ordem de implementação

1. **Tokens:** trocar `tokens.css`, corrigir a regra `.etiqueta` e ajustar ACE-04.
2. **Base:** tipografia, botões, campos, foco e etiquetas.
3. **Cabeçalho:** duas faixas.
4. **Home:** raias, tabela e cartões de resumo.
5. **Demais telas:** Notas (com Pastas e cadernos), Pessoas, Busca, Lixeira, Configurações e nota.
6. **Ícones:** conjunto novo e `icon()` com contorno.
7. **Manual, rodapé e documentação.**

Cada fase termina com os testes passando. As fases 1, 2 e 3 vão no mesmo envio: com o cabeçalho laranja, o texto branco só passa no contraste depois que o menu e os botões crescem e a linha de situação sai para a faixa clara.

## 12. Fora do escopo

- Banner rotativo, vídeos, fotos e carrosséis do site: são peças de vitrine e atrapalhariam o uso diário.
- Menu expansível do site: a ferramenta tem só cinco itens.
- Logo, selos e textos institucionais do Itaú.
- Mudanças no complemento NVDA e no app Android.

## 13. Instrução para a próxima alteração

> Implemente o layout descrito em `docs/LAYOUT-ITAU.md` no Notas Workflow Web, seguindo as fases da seção 11, uma de cada vez. Não mude funcionalidades, atalhos, anúncios, nomes acessíveis nem a ordem de tabulação. Não inclua fontes, ícones ou logo do Itaú no repositório. Rode todos os testes ao fim de cada fase e acrescente os critérios LAY-01 a LAY-12. Se algo do documento conflitar com a WCAG 2.2 AA, pare e me avise.

## 14. Telas novas e decisões tomadas

**Toda tela nova segue este documento**, sem exceção:

- Cores, tamanhos, raios e espaços só por tokens de `src/css/tokens.css`; nada escrito direto no CSS. Cor nova entra como token, nos dois temas, e como par no teste ACE-04.
- Componentes prontos em `src/css/app.css`: `.cabecalho-tela` (h1 de 32 px com filtro ou ação à direita), `.cartao-secao` (cartão branco, borda `#CFD1D3`, raio 16 px, 24 px por dentro), `.botao` (`primario`, uma por área; `secundario`; `texto`; `perigo`; `icone-so`; `pequeno` em tabelas e barras), `.tabela` e `.tabela-notas`, `.etiqueta-*`, campos, janelas (`dialog.janela`), menus, árvore e avisos.
- Títulos: h1 da tela, h2 de seção ou cartão; nunca pular nível.
- Ícones só por `icon()` de `src/ui/dom.js` (contorno, 24 × 24, `aria-hidden`); ícone novo entra lá, com o nome do ícone oficial do Itaú ao lado.
- A tela nova entra em `ROUTES` de `tests/a11y/layout.spec.mjs` (LAY-02 e LAY-08) e no axe (ACE-01).

Decisões da seção 2, como foram aplicadas:

| ID | Aplicado |
| --- | --- |
| L-01 | As famílias Itau Display e Itau Text estão só na pilha de fontes: valem se estiverem instaladas. Nenhum arquivo de fonte no repositório nem no pacote |
| L-02 | Ícones de contorno próprios, desenhados no estilo da seção 6, até chegarem os SVGs oficiais |
| L-03 | Sem logo do Itaú: símbolo “N” |
| L-04 | Cartões de resumo incluídos na Home |
| L-05 | Rodapé incluído, com nome, versão e link para o manual |

## 15. Ajuste fino (dezembro de 2026)

Regras que vieram da auditoria medida das telas (nota “Ajuste fino de layout”). Valem para todas as telas, inclusive as novas, e cada uma tem um teste de layout (LAY-11 a LAY-16). Os testes rodam no GitHub com a fonte DejaVu, mais larga que as do Mac e do Windows: uma tela nova tem de caber com ela também (para testar aqui, faça a DejaVu ser a fonte do sistema no fontconfig).

| ID | Regra | Teste |
| --- | --- | --- |
| A1 | Nenhuma tela escreve “null” ou “undefined”. Em `replaceChildren`, nunca passar um valor vazio: use `...(x ? [x] : [])` | LAY-11 |
| A2 | Coluna **Ações**, sempre a última. Com botões de texto (Alterar, Arquivar…): título e botões à direita, e o título recua o mesmo que o texto do botão (`calc(var(--esp-4) + 1px)`), para as bordas do texto coincidirem. Com o botão “…” (só ícone): título e botão centralizados no mesmo eixo. O título recebe a classe `col-acoes` | LAY-12 |
| A3 | O botão de texto que abre uma linha de botões alinha o texto com o conteúdo de cima (margem negativa igual ao recuo do botão, `--recuo`). A área de toque continua com 44 px | LAY-12 |
| A4 | Cartão de resumo: ícone ao lado do nome (18 px, negrito), quantidade embaixo, todos da mesma altura na linha (118 px com Inter, San Francisco ou Segoe UI; 142 px com a DejaVu do Linux; eram 170). No celular, ícone em cima do nome, para o nome usar a largura toda. Home (5 cartões): 1 coluna abaixo de 352 px, 2 abaixo de 768 px, 3 de 1024 px até 1280 px e 5 a partir de 1280 px; Projetos (4): 2 e depois 4. No celular, os cartões da Home somam 438 px de altura (eram 550) | LAY-13 |
| A5 | No celular, a tabela tem largura mínima de 40 rem e rola de lado dentro do cartão (permitido pela WCAG 1.4.10); o título da nota tem pelo menos 12 rem. A página nunca rola de lado | LAY-14 |
| A6 | Botões da barra de formatação com 8 px de margem interna lateral, e a janela da nota com até 68 rem de largura: os 10 botões cabem numa linha no computador, também com fontes mais largas | LAY-15 |
| A7 | As partes da linha de situação do topo ficam alinhadas pelo centro | LAY-15 |
| A8 | Parágrafos e dicas com no máximo 38em de largura (cerca de 76 caracteres por linha; a leitura confortável vai de 45 a 80) | LAY-16 |
| A9 | No celular, os filtros ocupam a largura toda, um embaixo do outro, com 16 px entre eles | LAY-14 |
| A10 | Cartão de filtros com o mesmo espaço em cima e embaixo: o último campo não leva margem | LAY-15 |
| A11 | Fixadas da Home em colunas de pelo menos 22 rem | — |
| A12 | Tamanho dos botões: ação de página ou de seção (Nova pessoa, Mostrar…, Salvar agora) com 50 px e texto de 20 px (seção 8.1); ação de linha (tabelas, Lixeira, anotações, árvore) com 44 px e texto de 16 px (`pequeno`, ou automático dentro de `.tabela`, `.tabela-notas`, `.item-lixeira` e `.anotacao`). Nunca menos de 44 px de toque | LAY-12 (toque) |
