// Notas Workflow Web - Configurações deste computador e dos dados.

import { h, nextId } from '../dom.js';
import { announce, announceError } from '../announce.js';
import { SHORTCUT_ACTIONS, displayCombo, parseCombo } from '../shortcuts.js';
import { DEFAULT_SHORTCUTS } from '../prefs.js';

export function renderSettings(ctx, main) {
  const { prefs } = ctx;

  function section(title, ...content) {
    const id = nextId('sec');
    return h('section', { class: 'secao-config', 'aria-labelledby': id }, h('h2', { id }, title), ...content);
  }

  // Armazenamento
  const storageInfo = h('p', { id: 'config-armazenamento' }, ctx.storageDescription());
  const storageButtons = h('div', { class: 'linha-botoes' },
    ctx.canPickFolder() ? h('button', { type: 'button', class: 'botao secundario', onclick: () => ctx.pickFolder() }, 'Escolher a pasta da ferramenta…') : null,
    h('button', { type: 'button', class: 'botao secundario', onclick: async () => { const ok = await ctx.saveNow(); if (ok) announce('Notas salvas'); } }, 'Salvar agora'),
    h('button', {
      type: 'button',
      class: 'botao secundario',
      onclick: async () => {
        const changed = await ctx.persistence.checkExternal();
        announce(changed ? 'Notas atualizadas de outro computador' : 'Nenhuma mudança de outro computador');
      },
    }, 'Conferir mudanças de outro computador'));

  // Este computador
  const devId = nextId('campo');
  const device = h('input', { id: devId, type: 'text', value: prefs.device, maxlength: 100, autocomplete: 'off', spellcheck: 'false' });
  device.addEventListener('change', () => {
    const v = device.value.trim() || 'Este computador';
    ctx.savePrefs({ device: v });
    ctx.store.device = v;
    announce(`Nome deste computador: ${v}`);
  });

  // Salvamento
  const secId = nextId('campo');
  const secErr = nextId('erro');
  const seconds = h('input', { id: secId, type: 'number', min: '1', max: '30', step: '1', value: String(prefs.autosaveSeconds), inputmode: 'numeric', 'aria-describedby': secErr });
  const secMsg = h('p', { id: secErr, class: 'erro-campo', hidden: true });
  seconds.addEventListener('change', () => {
    const v = Number(seconds.value);
    if (!Number.isInteger(v) || v < 1 || v > 30) {
      secMsg.hidden = false;
      secMsg.textContent = 'Use um número inteiro de 1 a 30.';
      seconds.setAttribute('aria-invalid', 'true');
      announceError('Use um número inteiro de 1 a 30.');
      return;
    }
    secMsg.hidden = true;
    seconds.removeAttribute('aria-invalid');
    ctx.savePrefs({ autosaveSeconds: v });
    ctx.persistence.setInterval(v * 1000);
    announce(`Salvamento automático a cada ${v} ${v === 1 ? 'segundo' : 'segundos'}`);
  });
  const annId = nextId('campo');
  const announceSave = h('input', { id: annId, type: 'checkbox', checked: prefs.announceAutosave });
  announceSave.addEventListener('change', () => ctx.savePrefs({ announceAutosave: announceSave.checked }));

  // Ortografia
  const spId = nextId('campo');
  const spell = h('input', { id: spId, type: 'checkbox', checked: prefs.spellcheck });
  const langId = nextId('campo');
  const lang = h('select', { id: langId },
    h('option', { value: 'pt-BR', selected: prefs.spellLang === 'pt-BR' }, 'Português do Brasil'),
    h('option', { value: 'en-US', selected: prefs.spellLang === 'en-US' }, 'Inglês'));
  spell.addEventListener('change', () => { ctx.savePrefs({ spellcheck: spell.checked }); ctx.applySpellcheck(); announce(spell.checked ? 'Verificação ortográfica ligada' : 'Verificação ortográfica desligada'); });
  lang.addEventListener('change', () => { ctx.savePrefs({ spellLang: lang.value }); ctx.applySpellcheck(); });

  // Aparência
  const themeName = nextId('tema');
  const themes = [['system', 'Igual ao sistema'], ['light', 'Claro'], ['dark', 'Escuro']];
  const themeFs = h('fieldset', { class: 'grupo-opcoes' }, h('legend', {}, 'Tema'),
    ...themes.map(([v, label]) => {
      const id = nextId('campo');
      const r = h('input', { type: 'radio', id, name: themeName, value: v, checked: prefs.theme === v });
      r.addEventListener('change', () => { ctx.savePrefs({ theme: v }); ctx.applyTheme(); });
      return h('div', { class: 'opcao' }, r, h('label', { for: id }, label));
    }));

  // Atalhos
  const rows = SHORTCUT_ACTIONS.map(([action, label]) => {
    const id = nextId('campo');
    const errId = nextId('erro');
    const input = h('input', { id, type: 'text', value: displayCombo(prefs.shortcuts[action]), autocomplete: 'off', spellcheck: 'false', 'aria-describedby': errId, class: 'campo-atalho' });
    const err = h('p', { id: errId, class: 'erro-campo', hidden: true });
    input.addEventListener('change', () => {
      // Ação que vem sem atalho: o campo pode voltar a ficar vazio.
      if (!input.value.trim() && !DEFAULT_SHORTCUTS[action]) {
        err.hidden = true;
        input.removeAttribute('aria-invalid');
        ctx.savePrefs({ shortcuts: { ...ctx.prefs.shortcuts, [action]: '' } });
        announce(`${label}: sem atalho`);
        return;
      }
      const r = parseCombo(input.value);
      let error = r.error;
      if (!error) {
        const clash = SHORTCUT_ACTIONS.find(([a]) => a !== action && prefs.shortcuts[a] === r.combo);
        if (clash) error = `Já é o atalho de ${clash[1]}.`;
      }
      if (error) {
        err.hidden = false;
        err.textContent = error;
        input.setAttribute('aria-invalid', 'true');
        announceError(error);
        return;
      }
      err.hidden = true;
      input.removeAttribute('aria-invalid');
      ctx.savePrefs({ shortcuts: { ...prefs.shortcuts, [action]: r.combo } });
      input.value = displayCombo(r.combo);
      announce(`${label}: ${input.value}`);
    });
    return h('tr', {}, h('th', { scope: 'row' }, h('label', { for: id }, label)), h('td', {}, input, err));
  });
  const shortcutsTable = h('table', { class: 'tabela' },
    h('caption', {}, 'Atalhos de qualquer lugar da ferramenta. Digite a combinação, por exemplo Ctrl+Shift+F.'),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Ação'), h('th', { scope: 'col' }, 'Atalho'))),
    h('tbody', {}, ...rows));
  const resetShortcuts = h('button', {
    type: 'button',
    class: 'botao secundario',
    onclick: () => { ctx.savePrefs({ shortcuts: { ...DEFAULT_SHORTCUTS } }); ctx.render(); announce('Atalhos padrão restaurados'); },
  }, 'Restaurar os atalhos padrão');

  // Dados
  const importInput = h('input', { type: 'file', id: 'arquivo-importar-dados', accept: '.json,application/json', hidden: true });
  importInput.addEventListener('change', async () => {
    const f = importInput.files && importInput.files[0];
    importInput.value = '';
    if (f) await ctx.importDataFile(f);
  });

  // Importar notas de uma planilha (modelo .xlsx) ou de um .json
  const notesInput = h('input', { type: 'file', id: 'arquivo-importar-notas', accept: '.xlsx,.xlsm,.json,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', hidden: true });
  const notesResult = h('p', { id: 'resultado-importacao', class: 'resultado-importacao', hidden: true });
  notesInput.addEventListener('change', async () => {
    const f = notesInput.files && notesInput.files[0];
    notesInput.value = '';
    if (!f) return;
    const msg = await ctx.importNotesFile(f);
    if (msg) { notesResult.textContent = msg; notesResult.hidden = false; }
  });

  // Importar projetos de uma planilha (modelo .xlsx)
  const projectsInput = h('input', { type: 'file', id: 'arquivo-importar-projetos', accept: '.xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', hidden: true });
  const projectsResult = h('p', { id: 'resultado-importacao-projetos', class: 'resultado-importacao', hidden: true });
  projectsInput.addEventListener('change', async () => {
    const f = projectsInput.files && projectsInput.files[0];
    projectsInput.value = '';
    if (!f) return;
    const msg = await ctx.importProjectsFile(f);
    if (msg) { projectsResult.textContent = msg; projectsResult.hidden = false; }
  });

  const exportResult = h('p', { id: 'resultado-exportacao-projetos', class: 'resultado-importacao', hidden: true });

  // Importar arquivos .md (vários, uma pasta inteira ou um .zip exportado)
  const mdResult = h('p', { id: 'resultado-importacao-md', class: 'resultado-importacao', hidden: true });
  const mdFiles = h('input', { type: 'file', id: 'arquivo-importar-md', multiple: true, accept: '.md,.markdown,.zip,text/markdown,application/zip', hidden: true });
  const mdFolder = h('input', { type: 'file', id: 'pasta-importar-md', multiple: true, hidden: true });
  mdFolder.setAttribute('webkitdirectory', '');
  const onMd = (input, fromFolder) => input.addEventListener('change', async () => {
    const files = input.files ? [...input.files] : [];
    input.value = '';
    if (!files.length) return;
    const msg = await ctx.importMarkdownFiles(files, { fromFolder });
    if (msg) { mdResult.textContent = msg; mdResult.hidden = false; }
  });
  onMd(mdFiles, false);
  onMd(mdFolder, true);

  main.replaceChildren(
    h('h1', { tabindex: '-1' }, 'Configurações'),
    section('Onde as notas ficam', storageInfo, storageButtons),
    section('Este computador', h('div', { class: 'campo' }, h('label', { for: devId }, 'Nome deste computador'), h('p', { class: 'dica', id: `${devId}-d` }, 'Aparece nas notas alteradas aqui e nas cópias de conflito do OneDrive.'), device)),
    section('Salvamento automático',
      h('div', { class: 'campo' }, h('label', { for: secId }, 'Salvar automaticamente a cada (segundos)'), seconds, secMsg),
      h('div', { class: 'opcao' }, announceSave, h('label', { for: annId }, 'Anunciar o salvamento automático'))),
    section('Ortografia',
      h('div', { class: 'opcao' }, spell, h('label', { for: spId }, 'Verificar a ortografia nos campos de texto')),
      h('div', { class: 'campo' }, h('label', { for: langId }, 'Idioma da verificação'), lang),
      h('p', { class: 'dica' }, 'A verificação usa o dicionário do navegador e do sistema. Se as palavras erradas não forem sublinhadas, ligue a verificação ortográfica nas configurações do navegador.')),
    section('Aparência', themeFs),
    section('Atalhos de teclado', shortcutsTable, resetShortcuts),
    section('Importar notas de uma planilha',
      h('p', {}, 'Baixe o modelo, preencha uma nota por linha (Título, Status, Pasta, Caderno e Conteúdo) e importe. Cada linha vira uma nota na pasta e no caderno indicados; os que não existirem são criados. Todo o texto da linha é guardado. Também aceita um arquivo .json.'),
      h('div', { class: 'linha-botoes' },
        h('button', { type: 'button', class: 'botao secundario', onclick: () => ctx.downloadTemplate() }, 'Baixar modelo para importação'),
        h('button', { type: 'button', class: 'botao secundario', onclick: () => notesInput.click() }, 'Importar notas (Excel ou .json)…'),
        notesInput),
      notesResult),
    section('Importar projetos de uma planilha',
      h('p', {}, 'Baixe o modelo, preencha uma ideia ou projeto por linha (Título, Descrição, Status, Prioridade, Esforço, Impacto, Release, Sprint, Squads e Cadernos) e importe. Releases, sprints e cadernos que não existirem são criados. Todo o texto da linha é guardado.'),
      h('p', { class: 'dica' }, 'Vários squads ou cadernos na mesma célula: separe com ponto e vírgula. Um squad que não está cadastrado em Pessoas > Squads não é vinculado (o nome fica na descrição). Um título repetido entra como outro projeto, para você resolver em Projetos.'),
      h('div', { class: 'linha-botoes' },
        h('button', { type: 'button', class: 'botao secundario', onclick: () => ctx.downloadProjectsTemplate() }, 'Baixar modelo de projetos'),
        h('button', { type: 'button', class: 'botao secundario', onclick: () => projectsInput.click() }, 'Importar projetos (Excel)…'),
        projectsInput),
      projectsResult),
    section('Exportar projetos',
      h('p', {}, 'Grava todos os projetos (ativos, concluídos e arquivados) numa planilha do Excel, nas mesmas colunas do modelo de importação e com a coluna Arquivado. A aba Anotações traz as anotações de cada projeto. A planilha pode voltar pela importação de projetos.'),
      h('div', { class: 'linha-botoes' },
        h('button', { type: 'button', class: 'botao secundario', onclick: () => { const msg = ctx.exportProjects(); if (msg) { exportResult.textContent = msg; exportResult.hidden = false; } } }, 'Exportar projetos (Excel)')),
      exportResult),
    section('Importar arquivos .md',
      h('p', {}, 'Traz notas em Markdown para a ferramenta: notas da pasta notas (de outro computador ou de uma cópia antiga), arquivos de Exportar como documento em Markdown (uma nota por arquivo, um caderno ou uma pasta inteira num arquivo, ou o .zip com um arquivo por nota) e arquivos .md de qualquer programa.'),
      h('p', { class: 'dica' }, 'Ao escolher uma pasta, as subpastas dela viram pastas e cadernos (subpasta com subpastas vira pasta; sem subpastas, caderno), e os arquivos soltos viram notas soltas. Pastas e cadernos com o mesmo nome dos que já existem são reaproveitados. Uma nota que já existe aqui fica com a versão alterada por último; notas repetidas não são duplicadas.'),
      h('div', { class: 'linha-botoes' },
        h('button', { type: 'button', class: 'botao secundario', onclick: () => mdFiles.click() }, 'Escolher arquivos .md ou .zip…'),
        h('button', { type: 'button', class: 'botao secundario', onclick: () => mdFolder.click() }, 'Escolher uma pasta com arquivos .md…'),
        mdFiles, mdFolder),
      mdResult),
    section('Dados',
      h('p', {}, 'Exportar dados grava todas as notas, cadernos e pastas num arquivo .json. Importar junta as notas de um arquivo às suas e fica com a versão alterada por último. Aceita arquivos do NotasWorkflowNVDA.'),
      h('div', { class: 'linha-botoes' },
        h('button', { type: 'button', class: 'botao secundario', onclick: () => importInput.click() }, 'Importar dados…'),
        importInput,
        h('button', { type: 'button', class: 'botao secundario', onclick: () => ctx.exportData() }, 'Exportar dados'),
        h('button', { type: 'button', class: 'botao secundario', onclick: () => ctx.exportDocuments() }, 'Exportar como documento…'))),
    section('Ajuda', h('p', {}, h('a', { href: 'manual.html', class: 'link', target: '_blank', rel: 'noopener' }, 'Abrir o manual de uso (abre em nova aba)'))),
  );
  return { title: 'Configurações' };
}
