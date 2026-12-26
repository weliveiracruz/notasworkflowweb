// Candidatos (FUN-CAN-*), só com o teclado.
import { test, expect } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { resetData, seed, openApp, waitAnnouncement, flushSave, DATA_DIR } from '../helpers.mjs';

test.beforeEach(() => resetData());
const dialog = (page) => page.locator('dialog[open]').last();
const press = async (page, loc, key = 'Enter') => { await loc.focus(); await page.keyboard.press(key); };
const link = (page, name) => page.locator('main tbody').getByRole('link', { name, exact: true });
async function menu(page, name, item) {
  await press(page, page.getByRole('button', { name: `Ações de ${name}` }));
  await page.getByRole('menuitem', { name: item, exact: true }).focus();
  await page.keyboard.press('Enter');
}

test('FUN-CAN-01 cadastrar, cargo novo, repetido, buscar, filtrar, mudar de etapa, excluir e desfazer', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => window.__nww.store.createCargo({ name: 'Eng', newChildren: ['Pleno', 'Sênior'] }));
  await flushSave(page);
  expect(existsSync(path.join(DATA_DIR, 'candidatos'))).toBe(false);
  await page.goto('/#/pessoas');
  await press(page, page.locator('#abrir-candidatos'));
  await expect(page.locator('h1')).toHaveText('Candidatos');
  await expect(page.locator('h1')).toBeFocused();
  await expect(page.locator('main')).toContainText('Nenhum candidato cadastrado. Use Novo candidato.');
  await press(page, page.locator('#novo-candidato'));
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Digite o nome do candidato');
  await expect(dialog(page).getByLabel('Nome (obrigatório)')).toBeFocused();
  await page.keyboard.type('Ana Souza');
  await dialog(page).getByLabel('Telefone').fill('(11) 98888-1234');
  await dialog(page).getByLabel('E-mail').fill('ana@');
  await page.keyboard.press('Enter');
  await expect(dialog(page).getByLabel('E-mail')).toBeFocused();
  await expect(dialog(page).getByLabel('E-mail')).toHaveAttribute('aria-invalid', 'true');
  await dialog(page).getByLabel('E-mail').fill('ana@x.com');
  await press(page, dialog(page).getByRole('button', { name: 'Novo cargo…' }));
  await page.keyboard.type('QA');
  await press(page, dialog(page).getByLabel('Pleno'), 'Space'); // o nível que o cargo terá
  await press(page, dialog(page).getByRole('button', { name: 'Salvar' }));
  await waitAnnouncement(page, 'Cargo QA criado e escolhido');
  await expect(dialog(page).getByLabel('Cargo', { exact: true })).toHaveValue('QA');
  await expect(dialog(page).getByLabel('Cargo', { exact: true })).toBeFocused();
  await expect(dialog(page).getByLabel('Nome (obrigatório)')).toHaveValue('Ana Souza');
  await dialog(page).getByLabel('Nível').selectOption('Pleno');
  await dialog(page).getByLabel('Etapa (obrigatório)').selectOption({ label: 'Aguardando entrevista' });
  await dialog(page).getByLabel('Anotações da entrevista').focus();
  await page.keyboard.type('Linha um');
  await page.keyboard.press('Enter'); // pula linha, não salva
  await page.keyboard.type('Linha sigilosa');
  await press(page, dialog(page).getByRole('button', { name: 'Salvar' }));
  await waitAnnouncement(page, 'Cadastro de Ana Souza salvo');
  await expect(link(page, 'Ana Souza')).toBeFocused();
  await expect(page.locator('tbody tr')).toContainText('Aguardando entrevista');
  await expect(page.locator('tbody tr')).toContainText('com anotações da entrevista');
  await expect(page.locator('main')).not.toContainText('sigilosa');
  await expect(page.getByRole('link', { name: '(11) 98888-1234' })).toHaveAttribute('href', 'tel:11988881234');
  await expect(page.getByRole('link', { name: 'ana@x.com' })).toHaveAttribute('href', 'mailto:ana@x.com');

  // Mesmo telefone: avisa quem é e deixa salvar. Esc com algo digitado pergunta.
  await press(page, page.locator('#novo-candidato'));
  await page.keyboard.type('Bia Lima');
  await page.keyboard.press('Escape');
  await press(page, dialog(page).getByRole('button', { name: 'Continuar' }));
  await dialog(page).getByLabel('Telefone').fill('98888 1234');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toContainText('Ana Souza já tem este telefone.');
  await press(page, dialog(page).getByRole('button', { name: 'Salvar mesmo assim' }));
  await expect(link(page, 'Bia Lima')).toBeFocused();

  const q = page.getByLabel('Buscar (nome, telefone ou e-mail)');
  await q.fill('8-1234');
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await q.fill('bia');
  await waitAnnouncement(page, 'Em andamento, com “bia”: 1 candidato');
  await q.fill('');
  await page.getByLabel('Etapa', { exact: true }).selectOption('waiting');
  await page.getByLabel('Cargo', { exact: true }).selectOption('QA');
  await waitAnnouncement(page, 'Aguardando entrevista, cargo QA: 1 candidato');
  await page.getByLabel('Etapa', { exact: true }).selectOption('');
  await page.getByLabel('Cargo', { exact: true }).selectOption('');

  // Saiu do filtro: o foco vai para quem ficou no lugar; Ctrl+Z volta.
  await menu(page, 'Ana Souza', 'Mover para Reprovado em entrevista');
  await waitAnnouncement(page, 'Ana Souza: Reprovado em entrevista');
  await expect(link(page, 'Bia Lima')).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(link(page, 'Ana Souza')).toHaveCount(1);
  await menu(page, 'Ana Souza', 'Mover para Proposta');
  await expect(link(page, 'Ana Souza')).toBeFocused();
  await press(page, link(page, 'Ana Souza'), 'F2');
  await expect(dialog(page).locator('h2')).toHaveText('Alterar Ana Souza');
  await page.keyboard.press('Escape');
  await expect(link(page, 'Ana Souza')).toBeFocused();

  await page.keyboard.press('Delete');
  await press(page, dialog(page).getByRole('button', { name: 'Excluir', exact: true }));
  await expect(link(page, 'Bia Lima')).toBeFocused();
  await page.goto('/#/lixeira');
  await press(page, page.getByRole('button', { name: 'Restaurar candidato Ana Souza' }));
  await page.goto('/#/pessoas/candidatos');
  await press(page, link(page, 'Bia Lima'), 'Delete');
  await press(page, dialog(page).getByRole('button', { name: 'Excluir de vez agora' }));
  await waitAnnouncement(page, 'Bia Lima excluído de vez');
  await flushSave(page);
  expect(readdirSync(path.join(DATA_DIR, 'candidatos')).filter((f) => !f.startsWith('_')).sort()).toEqual(['Ana Souza.md']);
  expect(readFileSync(path.join(DATA_DIR, 'candidatos', '_controle.json'), 'utf8')).not.toContain('Bia');
  // Voltar para Pessoas: o foco vai para o botão Candidatos.
  await press(page, page.locator('.voltar a'));
  await expect(page.locator('#abrir-candidatos')).toBeFocused();
});

test('FUN-CAN-02 página: escrever a entrevista salvando sozinho; contratar, completar cadastro, ver a entrevista, desfazer; privacidade', async ({ page }) => {
  seed({ notes: [{ id: 'n1', title: 'Nota' }] });
  await openApp(page);
  await page.evaluate(() => window.__nww.store.createCandidate({ name: 'Ana Souza', stage: 'offer', profile: 'QA', level: 'Pleno', email: 'ana@x.com' }));
  await page.goto('/#/pessoas/candidatos');
  await press(page, link(page, 'Ana Souza'));
  await expect(page.locator('h1')).toHaveText('Ana Souza');
  await expect(page.locator('dl.cadastro')).toContainText('Proposta, desde ');
  const text = page.getByRole('textbox', { name: 'Anotações da entrevista' });
  await text.focus();
  await page.keyboard.type('Resposta exemplar');
  await flushSave(page);
  await page.reload(); // fechou no meio: o que já estava salvo continua
  await page.waitForSelector('body.pronto');
  await expect(text).toHaveValue('Resposta exemplar');
  await text.focus();
  await page.keyboard.press('End');
  await page.keyboard.type(' em testes');
  await page.keyboard.press('Escape');
  await expect(page.locator('h1')).toHaveText('Candidatos');
  await expect(link(page, 'Ana Souza')).toBeFocused();

  await menu(page, 'Ana Souza', 'Mover para Contratado');
  await waitAnnouncement(page, 'Ana Souza agora está no Time');
  await expect(link(page, 'Ana Souza')).toHaveCount(0);
  await press(page, page.getByRole('button', { name: 'Completar cadastro' }));
  await expect(dialog(page).locator('h2')).toHaveText('Alterar Ana Souza');
  await expect(dialog(page).getByLabel('Cargo')).toHaveValue('QA');
  await expect(dialog(page).getByLabel('Papel')).toHaveValue('');
  await expect(dialog(page).getByLabel('Nível')).toHaveValue('Pleno');
  await page.keyboard.press('Escape');
  await page.goto('/#/pessoas');
  await press(page, page.getByRole('link', { name: 'Ana Souza' }));
  await press(page, page.getByRole('link', { name: 'Ver a entrevista' }));
  await expect(text).toHaveValue('Resposta exemplar em testes');
  await press(page, page.getByRole('button', { name: 'Mover para…' }));
  await page.getByRole('menuitem', { name: 'Guardar contato' }).focus();
  await page.keyboard.press('Enter');
  await waitAnnouncement(page, 'Ana Souza: Guardar contato. A pessoa continua no Time');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => window.__nww.store.people.length)).toBe(0);
  await expect(page.locator('dl.cadastro')).toContainText('Proposta');

  // Já existe alguém com o nome: pergunta.
  await page.evaluate(() => window.__nww.store.createPerson({ name: 'Ana Souza', cargo: 'Eng' }));
  await press(page, page.getByRole('button', { name: 'Mover para…' }));
  await page.getByRole('menuitem', { name: 'Contratado' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toContainText('Ana Souza (Eng) já está em Pessoas.');
  await page.keyboard.press('Escape');
  await expect(page.locator('dl.cadastro')).toContainText('Proposta');

  // Nada de candidatos na busca, na Home, nas contagens nem na exportação.
  await page.evaluate(() => { const s = window.__nww.store; s.updateCandidate(s.candidates[0].id, { name: 'Zuleica Candidata' }); });
  for (const r of ['#/', '#/busca?q=zuleica', '#/busca?q=exemplar', '#/pessoas', '#/pessoas/squads']) {
    await page.goto(`/${r}`);
    await page.waitForTimeout(150);
    expect(await page.locator('main').innerText()).not.toContain('Zuleica Candidata');
  }
  const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.__nww.exportData())]);
  expect(readFileSync(await dl.path(), 'utf8')).not.toContain('Zuleica');
});

test('FUN-CAN-03 cargo: só os cadastrados; sem nenhum, avisa e leva a Cargos; nível do cargo; perfil antigo fica', async ({ page }) => {
  await openApp(page);
  await page.goto('/#/pessoas/candidatos');
  const cargo = () => dialog(page).getByLabel('Cargo', { exact: true });
  const nivel = () => dialog(page).getByLabel('Nível');
  await press(page, page.locator('#novo-candidato'));
  await expect(cargo()).toHaveAccessibleDescription(/Nenhum cargo cadastrado\. Cadastre primeiro em Pessoas > Cargos\./);
  await expect(cargo().locator('option')).toHaveText(['Sem cargo']);
  // O link pergunta antes de sair, se algo já foi digitado.
  await dialog(page).getByLabel('Nome (obrigatório)').fill('Ana');
  await press(page, dialog(page).getByRole('link', { name: 'Abrir Cargos' }));
  await press(page, dialog(page).getByRole('button', { name: 'Continuar' }));
  await expect(dialog(page).getByLabel('Nome (obrigatório)')).toHaveValue('Ana');
  await press(page, dialog(page).getByRole('link', { name: 'Abrir Cargos' }));
  await press(page, dialog(page).getByRole('button', { name: 'Descartar' }));
  await expect(page.locator('h1')).toHaveText('Cargos');

  await page.evaluate(() => {
    const s = window.__nww.store;
    s.createCargo({ name: 'Engenheiro', newChildren: ['Júnior', 'Pleno'] });
    s.createCargo({ name: 'Gestor', newChildren: ['Pleno', 'Diretor'] });
    s.createProfile('Perfil antigo sem uso');
    s.createCandidate({ name: 'Bia', profile: 'Designer', level: 'Pleno' });
    s.createCandidate({ name: 'Cris', profile: 'engenheiro', level: 'Júnior' });
  });
  await page.goto('/#/pessoas/candidatos');
  await expect(page.locator('tbody tr').nth(0)).toContainText('Designer (não está em Cargos)');
  await expect(page.locator('tbody tr').nth(1)).toContainText('Engenheiro');
  await expect(page.getByLabel('Cargo', { exact: true }).locator('option')).toHaveText(['Todos', 'Engenheiro', 'Gestor', 'Designer (não está em Cargos)', 'Sem cargo']);
  await page.getByLabel('Cargo', { exact: true }).selectOption('Engenheiro');
  await waitAnnouncement(page, 'Em andamento, cargo Engenheiro: 1 candidato');
  await page.getByLabel('Cargo', { exact: true }).selectOption('');

  await press(page, link(page, 'Bia'), 'F2');
  await expect(cargo().locator('option')).toHaveText(['Sem cargo', 'Engenheiro', 'Gestor', 'Designer (não está em Cargos)']);
  await press(page, dialog(page).getByRole('button', { name: 'Salvar' })); // sem mexer: continua Designer
  await expect(page.locator('tbody tr').nth(0)).toContainText('Designer (não está em Cargos)');

  await press(page, page.locator('#novo-candidato'));
  await dialog(page).getByLabel('Nome (obrigatório)').fill('Davi');
  await cargo().selectOption('Engenheiro');
  await expect(nivel().locator('option')).toHaveText(['Sem nível', 'Júnior', 'Pleno']);
  await nivel().selectOption('Pleno');
  await cargo().selectOption('Gestor');
  await expect(nivel()).toHaveValue('Pleno'); // o cargo novo também tem
  await cargo().focus();
  await nivel().selectOption('Diretor');
  await cargo().selectOption('Engenheiro');
  await expect(nivel()).toHaveValue('');
  await waitAnnouncement(page, 'O cargo Engenheiro não tem o nível Diretor. Agora: Sem nível');
  await press(page, dialog(page).getByRole('button', { name: 'Salvar' }));
  await expect(link(page, 'Davi')).toBeFocused();
  // Cargo renomeado em Pessoas acompanha; no arquivo o campo continua com o nome de sempre.
  await page.evaluate(() => { const s = window.__nww.store; const c = s.catalogByName('cargos', 'Engenheiro'); s.updateCargo(c.id, { name: 'Engenheiro de software', childIds: c.levelIds }); });
  await expect(page.locator('tbody tr').filter({ hasText: 'Davi' })).toContainText('Engenheiro de software');
  await flushSave(page);
  expect(readFileSync(path.join(DATA_DIR, 'candidatos', 'Cris.md'), 'utf8')).toMatch(/^perfil: "Engenheiro de software"$/m);
  expect(readFileSync(path.join(DATA_DIR, 'candidatos', '_perfis.md'), 'utf8')).toContain('Perfil antigo sem uso');
});
