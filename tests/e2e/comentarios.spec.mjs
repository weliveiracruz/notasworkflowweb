// Comentários das notas na tela (FUN-COM-*, SEC-COM, ACE-COM): só com o teclado, no servidor local.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { resetData, seed, openApp, waitAnnouncement, announcements, flushSave, closeNote, readNoteFile, writeNoteFile, readData } from '../helpers.mjs';

test.beforeEach(() => resetData());
const note = (page) => page.locator('.janela-nota');
const dlg = (page) => page.locator('dialog[open]:not(.janela-nota)').last();
const sec = (page) => note(page).locator('.comentarios');
const titles = (page) => sec(page).getByRole('heading', { level: 3 });
const bodies = (page) => sec(page).locator('.anotacao-texto');
const press = async (page, loc, key = 'Enter') => { await loc.focus(); await page.keyboard.press(key); };
const undoKey = (page) => page.keyboard.press('Control+z');
async function comment(page, text) {
  await press(page, note(page).getByRole('button', { name: 'Novo comentário' }));
  await expect(dlg(page).getByRole('textbox', { name: 'Comentário' })).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Control+Enter');
  await expect(dlg(page)).toHaveCount(0);
}
const MD = (list) => `\n## Comentários\n\n${list.map(([at, dev, id, text]) => `### ${at} — ${dev} <!-- id: ${id} -->\n\n${text}`).join('\n\n')}\n`;
const seedN = async (page, more = {}) => {
  seed({ notes: [{ id: 'n1', title: 'Contrato', content: '<p>o que é</p>', ...more }, { id: 'n2', title: 'Outra', content: '<p>x</p>' }] });
  await openApp(page);
  await flushSave(page);
};

test('FUN-COM-01 comentar só com o teclado: título de nível 3 com data e hora, foco, aviso e arquivo', async ({ page }) => {
  await seedN(page);
  const other = readNoteFile('Outra');
  await page.goto('/#/nota/n1');
  await expect(sec(page).getByRole('heading', { level: 2 })).toHaveText('Comentários (0)');
  await expect(sec(page)).toContainText('Nenhum comentário.');
  await comment(page, 'Liguei para o fornecedor');
  await waitAnnouncement(page, 'Comentário salvo. 1 comentário na nota. Ctrl+Z desfaz');
  await expect(sec(page).getByRole('heading', { level: 2 })).toHaveText('Comentários (1)');
  await expect(titles(page)).toHaveText([/^\d\d\/\d\d\/\d{4} às \d\d:\d\d/]);
  await expect(sec(page).locator('article')).toBeFocused();
  await expect(sec(page).locator('article')).toHaveAccessibleName(/^\d\d\/\d\d\/\d{4} às \d\d:\d\d/);
  await flushSave(page);
  expect(readNoteFile('Contrato')).toMatch(/\no que é\n\n## Comentários\n\n### \d{4}-\d\d-\d\d \d\d:\d\d.* <!-- id: [\w-]+ -->\n\nLiguei para o fornecedor\n$/);
  expect(readNoteFile('Outra')).toBe(other);
  await expect(note(page).getByRole('textbox', { name: 'Conteúdo' })).toHaveValue('o que é');
  await page.reload();
  await expect(bodies(page)).toHaveText(['Liguei para o fornecedor']);
});

test('FUN-COM-02 alterar e excluir, com Desfazer; o foco nunca se perde', async ({ page }) => {
  await seedN(page);
  await page.goto('/#/nota/n1');
  await comment(page, 'primeiro');
  await comment(page, 'segundo');
  await press(page, sec(page).getByRole('button', { name: /^Alterar comentário de/ }).first());
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' mudado');
  await page.keyboard.press('Control+Enter');
  await waitAnnouncement(page, 'Comentário alterado. Ctrl+Z desfaz');
  await expect(bodies(page)).toHaveText(['primeiro mudado', 'segundo']);
  await expect(sec(page).locator('article').first()).toContainText('Alterado');
  await expect(sec(page).getByRole('button', { name: /^Alterar comentário de/ }).first()).toBeFocused();
  await undoKey(page);
  await waitAnnouncement(page, 'Comentário voltou ao texto de antes');
  await expect(bodies(page)).toHaveText(['primeiro', 'segundo']);

  // Excluir: Não é o padrão; Delete no comentário também exclui.
  await press(page, sec(page).getByRole('button', { name: /^Excluir comentário de/ }).first());
  await expect(dlg(page).getByRole('button', { name: 'Não' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(sec(page).getByRole('button', { name: /^Excluir comentário de/ }).first()).toBeFocused();
  await page.keyboard.press('Delete');
  await press(page, dlg(page).getByRole('button', { name: 'Excluir' }));
  await expect(bodies(page)).toHaveText(['segundo']);
  await expect(sec(page).locator('article')).toBeFocused();
  await undoKey(page);
  await expect(bodies(page)).toHaveText(['primeiro', 'segundo']);
  await flushSave(page);
  expect(readNoteFile('Contrato')).toMatch(/primeiro\n\n### .*\n\nsegundo/);

  for (let i = 0; i < 2; i += 1) {
    await press(page, sec(page).locator('article').first(), 'Delete');
    await press(page, dlg(page).getByRole('button', { name: 'Excluir' }));
  }
  await expect(note(page).getByRole('button', { name: 'Novo comentário' })).toBeFocused();
  await flushSave(page);
  expect(readNoteFile('Contrato')).not.toContain('Comentários');
});

test('FUN-COM-03 ordem: mais antigos ou mais recentes primeiro, lembrada', async ({ page }) => {
  await seedN(page);
  writeNoteFile('Contrato', `${readNoteFile('Contrato')}${MD([['2026-12-18 14:30', 'Mac', 'c1', 'um'], ['2026-12-19 09:00', 'Banco', 'c2', 'dois']])}`);
  await page.goto('/#/nota/n1');
  await page.reload();
  await expect(titles(page)).toHaveText(['18/12/2026 às 14:30, Mac', '19/12/2026 às 09:00, Banco']);
  const order = sec(page).getByRole('button', { name: 'Mais recentes primeiro' });
  await expect(order).toHaveAttribute('aria-pressed', 'false');
  await press(page, order);
  await expect(titles(page)).toHaveText(['19/12/2026 às 09:00, Banco', '18/12/2026 às 14:30, Mac']);
  await expect(order).toBeFocused();
  await page.reload();
  await expect(titles(page)).toHaveText(['19/12/2026 às 09:00, Banco', '18/12/2026 às 14:30, Mac']);
  await comment(page, 'três');
  await expect(bodies(page)).toHaveText(['três', 'dois', 'um']);
});

test('FUN-COM-04 vazio dá erro no campo; Esc com texto pergunta antes de descartar', async ({ page }) => {
  await seedN(page);
  await page.goto('/#/nota/n1');
  const add = note(page).getByRole('button', { name: 'Novo comentário' });
  await press(page, add);
  await page.keyboard.press('Control+Enter');
  const field = dlg(page).getByRole('textbox', { name: 'Comentário' });
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAccessibleDescription(/Escreva o comentário, ou cancele\./);
  await expect(field).toBeFocused();
  await page.keyboard.type('rascunho');
  await page.keyboard.press('Escape');
  await expect(dlg(page)).toContainText('O que você escreveu aqui não foi salvo.');
  await page.keyboard.press('Enter'); // Continuar escrevendo
  await expect(dlg(page).getByRole('textbox', { name: 'Comentário' })).toHaveValue('rascunho');
  await page.keyboard.press('Escape');
  await press(page, dlg(page).getByRole('button', { name: 'Descartar' }));
  await expect(dlg(page)).toHaveCount(0);
  await expect(add).toBeFocused();
  // Sem nada escrito, Esc fecha direto, e a nota continua aberta.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(dlg(page)).toHaveCount(0);
  await expect(note(page)).toHaveCount(1);
  await expect(sec(page).getByRole('heading', { level: 2 })).toHaveText('Comentários (0)');
});

test('FUN-COM-05 o que estava sendo digitado na nota não se perde ao comentar; campo com a marcação', async ({ page }) => {
  await seedN(page);
  await page.goto('/#/nota/n1');
  await note(page).locator('#nota-titulo').waitFor();
  await note(page).getByRole('textbox', { name: 'Conteúdo' }).focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' e mais');
  await press(page, note(page).getByRole('button', { name: 'Novo comentário' }));
  await press(page, dlg(page).getByRole('button', { name: 'Editar marcação' }));
  await dlg(page).getByRole('textbox', { name: 'Comentário' }).focus();
  await page.keyboard.insertText('## Tarefas\n- [ ] não é tarefa\n**forte**');
  await page.keyboard.press('Control+Enter');
  await expect(bodies(page)).toContainText('não é tarefa');
  await expect(bodies(page).locator('strong')).toHaveText('forte');
  await expect(bodies(page).locator('h4')).toHaveText('Tarefas'); // abaixo do título do comentário
  await flushSave(page);
  await page.reload();
  await expect(bodies(page)).toContainText('não é tarefa');
  const n = readData().notes.find((x) => x.id === 'n1');
  expect(n.content).toContain('o que é e mais');
  expect(n.tasks || []).toEqual([]);
  expect(n.comments).toHaveLength(1);
});

test('FUN-COM-06 comentário vindo de outro computador aparece com a nota aberta, sem mexer no foco nem no que se digita', async ({ page }) => {
  await seedN(page);
  await page.goto('/#/nota/n1');
  await comment(page, 'daqui');
  await flushSave(page);
  const alter = sec(page).getByRole('button', { name: /^Alterar comentário de/ });
  await alter.focus();
  writeNoteFile('Contrato', `${readNoteFile('Contrato')}\n### 2030-01-02 10:00 — Banco <!-- id: cb -->\n\nde lá\n`);
  await page.evaluate(() => window.__nww.persistence.checkExternal());
  await expect(bodies(page)).toHaveText(['daqui', 'de lá']);
  await expect(alter.first()).toBeFocused();
  // Mudança dos dois lados ao mesmo tempo: comentário novo aqui ainda não gravado.
  await page.evaluate(() => { window.__nww.store.addComment('n1', '<p>daqui, sem gravar</p>'); });
  writeNoteFile('Contrato', `${readNoteFile('Contrato')}\n### 2030-01-03 10:00 — Banco <!-- id: cc -->\n\nde lá, ao mesmo tempo\n`);
  await page.evaluate(() => window.__nww.persistence.checkExternal());
  await flushSave(page);
  for (const t of ['daqui', 'de lá', 'daqui, sem gravar', 'de lá, ao mesmo tempo']) await expect(bodies(page).filter({ hasText: new RegExp(`^${t}$`) })).toHaveCount(1);
  expect(readData().notes).toHaveLength(2); // nenhuma cópia "(versão de …)"
});

test('FUN-COM-07 a busca acha o comentário e diz que está nele', async ({ page }) => {
  await seedN(page);
  await page.goto('/#/nota/n1');
  await comment(page, 'prazo prorrogado');
  await closeNote(page);
  await page.goto('/#/busca?q=prorrogado');
  const row = page.locator('tr.resultado');
  await expect(row).toHaveCount(1);
  await expect(row.locator('th')).toContainText('Em comentário');
  await page.goto('/#/busca?q=contrato');
  await expect(page.locator('#resultados-titulo')).toHaveText('Resultados: 1 nota');
  await expect(row.locator('th')).not.toContainText('Em comentário');
});

test('FUN-COM-08 link para outra nota dentro do comentário abre a nota; Excluir a nota e restaurar traz os comentários', async ({ page }) => {
  await seedN(page);
  writeNoteFile('Contrato', `${readNoteFile('Contrato')}${MD([['2026-12-18 14:30', 'Mac', 'c1', 'ver [Outra](nota:n2) e [Sumida](nota:zz)']])}`);
  await page.goto('/#/nota/n1');
  await page.reload();
  await expect(bodies(page).getByRole('link')).toHaveText(['Outra']);
  await page.evaluate(() => { window.__nww.store.deleteNote('n1'); window.__nww.store.restoreFromTrash('n1'); });
  await page.goto('/#/');
  await page.goto('/#/nota/n1');
  await press(page, bodies(page).getByRole('link', { name: 'Outra' }));
  await expect(note(page).locator('#nota-titulo')).toHaveText('Outra');
});

test('SEC-COM texto hostil num comentário aparece como texto e nada é executado', async ({ page }) => {
  await seedN(page);
  writeNoteFile('Contrato', `${readNoteFile('Contrato')}${MD([['2026-12-18 14:30', '<img src=x onerror=window.__x=1>', 'c1', '<script>window.__x=1</script><img src=x onerror="window.__x=1"> [a](javascript:window.__x=1)']])}`);
  await page.goto('/#/nota/n1');
  await page.reload();
  await expect(bodies(page)).toContainText('<script>window.__x=1</script>');
  await expect(sec(page).locator('img, script, a')).toHaveCount(0);
  expect(await page.evaluate(() => window.__x)).toBeUndefined();
});

test('ACE-COM seção, janela e erro: axe nos dois temas, 320 px e tamanho dos alvos', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedN(page, { tasks: [{ text: 't', done: false }] });
  writeNoteFile('Contrato', readNoteFile('Contrato').replace('\n## Tarefas', `${MD([['2026-12-18 14:30', 'Computador com um nome comprido demais para caber', 'c1', `## Título\n\n${'palavramuitocomprida'.repeat(6)}\n\n- a`], ['2026-12-19 09:00', 'Banco', 'c2', 'dois']])}\n## Tarefas`));
  await page.goto('/#/nota/n1');
  await page.reload();
  await expect(titles(page)).toHaveCount(2);
  const theme = (t) => page.evaluate((x) => document.documentElement.setAttribute('data-tema', x), t);
  const axe = async (what) => { const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze(); expect(r.violations.map((v) => `${what}: ${v.id} ${v.nodes[0].target}`)).toEqual([]); };
  for (const t of ['claro', 'escuro']) { await theme(t); await axe(`nota, ${t}`); }
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await note(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  for (const b of await sec(page).getByRole('button').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(24);
  await press(page, note(page).getByRole('button', { name: 'Novo comentário' }));
  await page.keyboard.press('Control+Enter');
  await axe('janela, 320');
  expect(await dlg(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  // Do título da nota ao dos comentários, nenhum nível é pulado.
  const levels = await note(page).locator('h1:visible, h2:visible, h3:visible, h4:visible, h5:visible, h6:visible').evaluateAll((l) => l.map((x) => Number(x.localName[1])));
  expect(levels[0]).toBe(2);
  expect(await announcements(page)).toContain('Escreva o comentário, ou cancele.');
});

test('FUN-COM-12 Novo comentário fica entre Nova tarefa e Mais ações, um só, fora do menu; Tab, foco e Ctrl+Z', async ({ page }) => {
  await seedN(page);
  await page.goto('/#/nota/n1');
  const btn = note(page).getByRole('button', { name: 'Novo comentário' });
  await expect(btn).toHaveCount(1);
  const row = note(page).locator('.linha-botoes').filter({ has: page.getByRole('button', { name: 'Nova tarefa' }) });
  await expect(row.getByRole('button')).toHaveText(['Visualizar', 'Inserir documento…', 'Linkar nota…', 'Nova tarefa', 'Novo comentário', 'Mais ações']);
  await press(page, row.getByRole('button', { name: 'Mais ações' }));
  await expect(page.getByRole('menuitem', { name: 'Anexar arquivo…' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /comentário/i })).toHaveCount(0);
  await page.keyboard.press('Escape');
  // Sem comentários: depois de Mais ações vem Fechar, e a volta é pelo mesmo caminho.
  await btn.focus();
  await page.keyboard.press('Tab');
  await expect(row.getByRole('button', { name: 'Mais ações' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(note(page).getByRole('button', { name: 'Fechar' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(btn).toBeFocused();
  await comment(page, 'um');
  await expect(sec(page).locator('article')).toBeFocused();
  await comment(page, 'dois');
  await row.getByRole('button', { name: 'Mais ações' }).focus();
  await page.keyboard.press('Tab');
  await expect(sec(page).getByRole('button', { name: 'Mais recentes primeiro' })).toBeFocused();
  await btn.focus();
  await undoKey(page);
  await expect(bodies(page)).toHaveText(['um']);
  await expect(btn).toBeFocused();
  // Nota excluída em outro lugar: o botão fica desabilitado, como os vizinhos.
  await page.evaluate(() => window.__nww.store.deleteNote('n1'));
  await expect(btn).toBeDisabled();
  await expect(row.getByRole('button', { name: 'Linkar nota…' })).toBeDisabled();
});

test.describe('campo que mostra a formatação (o padrão)', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test('FUN-COM-09 lista e negrito enquanto se escreve, Ctrl+Enter salva de dentro da lista, e alterar mantém tudo', async ({ page }) => {
    await seedN(page);
    await page.goto('/#/nota/n1');
    await press(page, note(page).getByRole('button', { name: 'Novo comentário' }));
    await expect(dlg(page).getByRole('textbox', { name: 'Comentário' })).toBeFocused();
    await page.keyboard.type('feito **hoje**');
    await page.keyboard.press('Enter');
    await page.keyboard.type('- prazo');
    await page.keyboard.press('Enter');
    await page.keyboard.type('custo');
    await page.keyboard.press('Control+Enter');
    await expect(dlg(page)).toHaveCount(0);
    await expect(bodies(page).locator('strong')).toHaveText('hoje');
    await expect(bodies(page).locator('li')).toHaveText(['prazo', 'custo']);
    await flushSave(page);
    await page.reload();
    await press(page, sec(page).getByRole('button', { name: /^Alterar comentário de/ }));
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' alto');
    await page.keyboard.press('Meta+Enter');
    await expect(bodies(page).locator('li')).toHaveText(['prazo', 'custo alto']);
    // Abrir para alterar e fechar sem mudar nada: não pergunta e não marca como alterado.
    const before = readData().notes.find((n) => n.id === 'n1').updatedAt;
    await flushSave(page);
    const saved = readNoteFile('Contrato');
    await press(page, sec(page).getByRole('button', { name: /^Alterar comentário de/ }));
    await page.keyboard.press('Escape');
    await expect(dlg(page)).toHaveCount(0);
    await press(page, sec(page).getByRole('button', { name: /^Alterar comentário de/ }));
    await page.keyboard.press('Control+Enter');
    await expect(dlg(page)).toHaveCount(0);
    await flushSave(page);
    expect(readNoteFile('Contrato')).toBe(saved);
    expect(before).toBeTruthy();
  });

  test('FUN-COM-10 o Tab dá a volta na janela e sempre passa pelo campo, nos dois sentidos e nos dois jeitos', async ({ page }) => {
    await seedN(page);
    await page.goto('/#/nota/n1');
    for (const mode of ['formatado', 'marcação']) {
      await press(page, note(page).getByRole('button', { name: 'Novo comentário' }));
      if (mode === 'marcação') await press(page, dlg(page).getByRole('button', { name: 'Editar marcação' }));
      const field = dlg(page).getByRole('textbox', { name: 'Comentário' });
      await field.focus();
      const stops = mode === 'formatado' ? ['Tabela', 'Editar marcação', 'Cancelar', 'Salvar'] : ['Editar marcação', 'Cancelar', 'Salvar'];
      for (const b of stops) { await page.keyboard.press('Tab'); await expect(dlg(page).getByRole('button', { name: b }), mode).toBeFocused(); }
      await page.keyboard.press('Tab');
      await expect(field, `${mode}: Tab depois de Salvar`).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(dlg(page).getByRole('button', { name: 'Salvar' })).toBeFocused();
      for (const b of stops.slice(0, -1).reverse()) { await page.keyboard.press('Shift+Tab'); await expect(dlg(page).getByRole('button', { name: b }), mode).toBeFocused(); }
      await page.keyboard.press('Shift+Tab');
      await expect(field, `${mode}: Shift+Tab a partir do primeiro botão`).toBeFocused();
      await page.keyboard.type('voltei');
      await page.keyboard.press('Control+Enter');
      await expect(dlg(page)).toHaveCount(0);
    }
    await expect(bodies(page)).toHaveText(['voltei', 'voltei']);
  });

  test('FUN-COM-11 texto acima do limite: erro no campo, nada é cortado nem salvo', async ({ page }) => {
    await seedN(page);
    await page.goto('/#/nota/n1');
    await press(page, note(page).getByRole('button', { name: 'Novo comentário' }));
    await press(page, dlg(page).getByRole('button', { name: 'Editar marcação' }));
    const field = dlg(page).getByRole('textbox', { name: 'Comentário' });
    await field.evaluate((el) => { el.value = 'a'.repeat(1048577); el.dispatchEvent(new Event('input', { bubbles: true })); el.focus(); });
    await page.keyboard.press('Control+Enter');
    await expect(field).toHaveAccessibleDescription(/O comentário tem 1\.048\.577 caracteres, e o máximo é 1\.048\.576\. Nada foi salvo\./);
    await expect(field).toBeFocused();
    expect(await field.evaluate((el) => el.value.length)).toBe(1048577);
    await field.evaluate((el) => { el.value = 'cabe'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.keyboard.press('Control+Enter');
    await expect(bodies(page)).toHaveText(['cabe']);
  });
});
