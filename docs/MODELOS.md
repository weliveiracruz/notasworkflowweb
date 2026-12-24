# Modelos de nota

Para criar notas que se repetem (one-on-one, reunião de squad, incidente) já com as seções.

## Regras

1. **Salvar como modelo…** fica em Mais ações da nota e no menu Ações das tabelas. Pede o nome (vem o título da nota) e guarda o conteúdo e as tarefas, desmarcadas. Status, local, vencimento e fixada não entram. Nota vazia é recusada.
2. O nome é único, sem diferenciar maiúsculas nem acentos. Salvar com um nome existente pergunta antes de substituir (Não é o padrão e volta ao nome). É assim que se muda o conteúdo de um modelo.
3. **Usar modelo** é uma lista na janela Nova nota, depois do Título. Só aparece quando há modelos. Um título vazio, ou preenchido por outro modelo, recebe o nome do modelo, com anúncio; o que foi digitado fica.
4. A nota criada é uma cópia, sem vínculo com o modelo. Criada em Concluído, as tarefas já entram marcadas.
5. A tela **Modelos de nota** (`#/notas/modelos`, link no alto de Notas) mostra Nome, Seções, Tarefas, Alterado em e Ações: Renomear (`F2`) e Excluir. Excluir pergunta, tem Desfazer e não passa pela Lixeira.

## Arquivos

`modelos/`, ao lado de `notas/`, nasce no primeiro modelo: um `.md` por modelo, com o cabeçalho `tipo: modelo`, e `_controle.json` com as exclusões. Valem as regras das notas: edição por fora, arquivo novo sem cabeçalho e mesclagem entre computadores (se os dois mudaram o mesmo modelo, a outra versão fica com “(versão de …)” no nome).

Código: `src/core/templates.js`, `src/core/template-vault.js` e `src/ui/views/templates.js`.
