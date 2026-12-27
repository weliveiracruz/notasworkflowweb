// Histórico do candidato e Enviar e-mail (FUN-HIS-*, FUN-EMC-*, SEC-HIS, ACE-HIS): só com o teclado.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { resetData, seed, openApp, waitAnnouncement, announcements, flushSave, DATA_DIR } from '../helpers.mjs';

test.beforeEach(() => resetData());
const FILE = path.join(DATA_DIR, 'candidatos', 'Ana Souza.md');
const file = () => readFileSync(FILE, 'utf8');
const dlg = (page) => page.locator('dialog[open]').last();
const sec = (page) => page.locator('section[aria-labelledby="candidato-historico"]');
const titles = (page) => sec(page).getByRole('heading', { level: 3 });
const bodies = (page) => sec(page).locator('.anotacao-texto');
const newBtn = (page) => page.getByRole('button', { name: 'Nova anotação', exact: true });
const box = (page) => dlg(page).getByRole('textbox', { name: 'Anotação' });
const press = async (page, loc, key = 'Enter') => { await loc.focus(); await page.keyboard.press(key); };
async function menu(page, name, item) {
  await press(page, page.getByRole('button', { name: `Ações de ${name}` }));
  await page.getByRole('menuitem', { name: item, exact: true }).focus();
  await page.keyboard.press('Enter');
}
async function start(page, fields = {}, open = true) {
  seed({ notes: [{ id: 'n1', title: 'Nota' }] });
  await openApp(page);
  const id = await page.evaluate((f) => window.__nww.store.createCandidate({ name: 'Ana Souza', stage: 'waiting', email: 'ana@x.com', ...f }).id, fields);
  await flushSave(page);
  await page.goto(open ? `/#/pessoas/candidatos?id=${id}` : '/#/pessoas/candidatos');
  await expect(page.locator('h1')).toHaveText(open ? 'Ana Souza' : 'Candidatos');
  return id;
}
async function write(page, text) {
  await press(page, newBtn(page));
  await expect(box(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Control+Enter');
  await expect(dlg(page)).toHaveCount(0);
}

test('FUN-HIS-01 nova anotação: título com data, hora e etapa, foco, aviso e arquivo; a entrevista digitada não se perde', async ({ page }) => {
  await start(page);
  await expect(sec(page).getByRole('heading', { level: 2 })).toHaveText('Histórico (0)');
  await expect(sec(page)).toContainText('Nenhuma anotação no histórico.');
  await page.getByRole('textbox', { name: 'Anotações da entrevista' }).focus();
  await page.keyboard.type('Foi bem');
  await write(page, 'Falei com o RH');
  await waitAnnouncement(page, 'Anotação salva. 1 anotação no histórico. Ctrl+Z desfaz');
  await expect(titles(page)).toHaveText([/^\d\d\/\d\d\/\d{4} às \d\d:\d\d, Aguardando entrevista$/]);
  await expect(sec(page).locator('article')).toBeFocused();
  await flushSave(page);
  expect(file()).toMatch(/\nFoi bem\n\n## Histórico\n\n### \d{4}-\d\d-\d\d \d\d:\d\d.* <!-- id: [\w-]+; etapa: aguardando-entrevista -->\n\nFalei com o RH\n$/);
  await page.reload();
  await expect(bodies(page)).toHaveText(['Falei com o RH']);
  await expect(page.getByRole('textbox', { name: 'Anotações da entrevista' })).toHaveValue('Foi bem');
});

test('FUN-HIS-02 alterar, excluir e Ctrl+Z, um passo por vez; o foco nunca se perde', async ({ page }) => {
  await start(page);
  await write(page, 'primeira');
  await write(page, 'segunda');
  await press(page, sec(page).getByRole('button', { name: /^Alterar anotação de/ }).first());
  await expect(dlg(page).locator('h2')).toHaveText(/^Anotação de .*, Aguardando entrevista$/);
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' mudada');
  await page.keyboard.press('Control+Enter');
  await waitAnnouncement(page, 'Anotação alterada. Ctrl+Z desfaz');
  await expect(sec(page).locator('article').first()).toContainText(/Alterad[oa] (em|hoje)/);
  await expect(sec(page).getByRole('button', { name: /^Alterar anotação de/ }).first()).toBeFocused();
  await press(page, sec(page).getByRole('button', { name: /^Excluir anotação de/ }).first());
  await expect(dlg(page)).toContainText('Ela não vai para a Lixeira');
  await press(page, dlg(page).getByRole('button', { name: 'Excluir', exact: true }));
  await expect(bodies(page)).toHaveText(['segunda']);
  await expect(sec(page).locator('article')).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(bodies(page)).toHaveText(['primeira mudada', 'segunda']);
  await page.keyboard.press('Control+z');
  await expect(bodies(page)).toHaveText(['primeira', 'segunda']);
  await sec(page).locator('article').last().focus();
  await page.keyboard.press('Control+z');
  await expect(bodies(page)).toHaveText(['primeira']);
  await expect(newBtn(page)).toBeFocused();
});

test('FUN-HIS-03 data e hora mudadas; depois de agora dá erro no campo; vazia e Esc com texto', async ({ page }) => {
  await start(page);
  await press(page, newBtn(page));
  await page.keyboard.press('Control+Enter');
  await waitAnnouncement(page, 'Escreva a anotação, ou cancele.');
  await expect(box(page)).toBeFocused();
  await page.keyboard.type('Primeiro contato');
  await dlg(page).getByLabel('Data').fill('2099-01-01');
  await press(page, dlg(page).getByLabel('Hora'), 'Control+Enter');
  await waitAnnouncement(page, 'A data e a hora não podem ser depois de agora.');
  await expect(dlg(page).getByLabel('Data')).toBeFocused();
  await expect(dlg(page).getByLabel('Data')).toHaveAttribute('aria-invalid', 'true');
  await dlg(page).getByLabel('Data').fill('2026-01-05');
  await dlg(page).getByLabel('Hora').fill('09:15');
  await page.keyboard.press('Control+Enter');
  // Antes do cadastro: a etapa daquele dia não é conhecida.
  await expect(titles(page)).toHaveText(['05/01/2026 às 09:15']);
  await press(page, newBtn(page));
  await page.keyboard.type('rascunho');
  await page.keyboard.press('Escape');
  await expect(dlg(page).locator('h2')).toHaveText('Descartar a anotação?');
  await press(page, dlg(page).getByRole('button', { name: 'Descartar' }));
  await expect(newBtn(page)).toBeFocused();
  await expect(titles(page)).toHaveCount(1);
});

test('FUN-HIS-04 mudar de etapa registra sozinho; Desfazer tira; ordem lembrada', async ({ page }) => {
  await start(page);
  await write(page, 'antes');
  await press(page, page.getByRole('button', { name: 'Mover para…' }));
  await page.getByRole('menuitem', { name: 'Proposta' }).focus();
  await page.keyboard.press('Enter');
  await expect(bodies(page)).toHaveText(['antes', 'Mudou de Aguardando entrevista para Proposta.']);
  await expect(titles(page)).toHaveText([/Aguardando entrevista$/, /Proposta$/]);
  const order = page.getByRole('button', { name: 'Mais recentes primeiro' });
  await press(page, order);
  await expect(order).toHaveAttribute('aria-pressed', 'true');
  await expect(bodies(page).last()).toHaveText('antes');
  await flushSave(page);
  await page.reload();
  await expect(bodies(page).last()).toHaveText('antes');
  await page.evaluate(() => { const s = window.__nww.store; s.setCandidateStage(s.candidates[0].id, 'contact'); });
  await expect(bodies(page)).toHaveCount(3);
  await page.locator('h1').focus();
  await page.keyboard.press('Control+z');
  await expect(bodies(page)).toHaveCount(2);
  await expect(page.locator('dl.cadastro')).toContainText('Proposta');
});

test('FUN-HIS-05 pela lista: Nova anotação no menu, a contagem embaixo do nome e o texto fora da lista', async ({ page }) => {
  await start(page, { notes: '<p>x</p>' }, false);
  await menu(page, 'Ana Souza', 'Nova anotação…');
  await expect(dlg(page).locator('h2')).toHaveText('Nova anotação: Ana Souza');
  await page.keyboard.type('Ligou hoje');
  await page.keyboard.press('Control+Enter');
  await waitAnnouncement(page, 'Anotação salva. 1 anotação no histórico. Ctrl+Z desfaz');
  await expect(page.getByRole('button', { name: 'Ações de Ana Souza' })).toBeFocused();
  const row = page.locator('main tbody tr');
  await expect(row).toContainText('com anotações da entrevista');
  await expect(row).toContainText('1 anotação no histórico');
  await expect(row).not.toContainText('Ligou hoje');
  await menu(page, 'Ana Souza', 'Nova anotação…');
  await expect(box(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Ações de Ana Souza' })).toBeFocused();
  await expect(row).toContainText('1 anotação no histórico');
});

test('FUN-HIS-06 anotação vinda de outro computador aparece sem mexer no foco nem no que se digita; fora da busca, da Home e da exportação', async ({ page }) => {
  const id = await start(page);
  await write(page, 'daqui');
  await flushSave(page);
  const text = page.getByRole('textbox', { name: 'Anotações da entrevista' });
  await text.focus();
  writeFileSync(FILE, `${file().trimEnd()}\n\n### 2026-01-02 08:00 — Banco\n\npalavrarara\n`);
  await page.evaluate(() => window.__nww.persistence.checkExternal());
  await expect(bodies(page)).toHaveText(['palavrarara', 'daqui']);
  await expect(text).toBeFocused();
  for (const r of ['#/', '#/busca?q=palavrarara', '#/pessoas']) {
    await page.goto(`/${r}`);
    await page.waitForTimeout(150);
    expect(await page.locator('main').innerText()).not.toContain('Ana Souza');
  }
  const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.__nww.exportData())]);
  expect(readFileSync(await dl.path(), 'utf8')).not.toContain('palavrarara');
  // Contratado: o histórico continua no candidato, pelo link da pessoa.
  await page.evaluate((x) => window.__nww.store.setCandidateStage(x, 'hired'), id);
  await page.goto('/#/pessoas');
  await press(page, page.getByRole('link', { name: 'Ana Souza' }));
  await expect(page.locator('main')).not.toContainText('palavrarara');
  await press(page, page.getByRole('link', { name: 'Ver a entrevista' }));
  await expect(bodies(page).first()).toHaveText('palavrarara');
});

test.describe('campo que mostra a formatação (o padrão)', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test('FUN-HIS-07 lista e negrito na anotação; o Tab dá a volta por todos os campos da janela', async ({ page }) => {
    await start(page);
    await press(page, newBtn(page));
    await expect(box(page)).toBeFocused();
    await page.keyboard.type('- **prazo** combinado');
    const stops = [];
    for (let i = 0; i < 20; i += 1) {
      await page.keyboard.press('Tab');
      const at = await page.evaluate(() => { const a = document.activeElement; return a.isContentEditable ? 'texto' : a.type === 'date' || a.type === 'time' ? a.type : a.textContent.trim(); });
      if (stops[stops.length - 1] !== at) stops.push(at); // data e hora têm várias partes
      if (at === 'texto') break;
    }
    expect(stops).toEqual(['Tabela', 'Editar marcação', 'date', 'time', 'Cancelar', 'Salvar', 'texto']);
    await page.keyboard.press('Control+Enter');
    await expect(bodies(page).locator('ul li strong')).toHaveText('prazo');
  });
});

/** Guarda o endereço em vez de abrir o programa de e-mail. */
const catchMail = (page) => page.evaluate(() => { window.__mail = []; const c = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function click() { if (this.href.startsWith('mailto:')) window.__mail.push(this.href); else c.call(this); }; });
const mails = (page) => page.evaluate(() => window.__mail);

test('FUN-EMC-01 Enviar e-mail na tela e no menu da lista: só o endereço, foco no lugar e nenhum arquivo muda', async ({ page }) => {
  await start(page, { email: 'ana+vaga@x.com', notes: '<p>segredo</p>' });
  await catchMail(page);
  const before = file();
  const b = page.getByRole('button', { name: 'Enviar e-mail' });
  await press(page, b);
  await waitAnnouncement(page, 'Abrindo o e-mail para Ana Souza');
  await expect(b).toBeFocused();
  await page.goto('/#/pessoas/candidatos');
  await menu(page, 'Ana Souza', 'Enviar e-mail');
  await expect(page.getByRole('button', { name: 'Ações de Ana Souza' })).toBeFocused();
  await expect.poll(() => mails(page)).toEqual(['mailto:ana%2Bvaga@x.com', 'mailto:ana%2Bvaga@x.com']);
  await flushSave(page);
  expect(file()).toBe(before);
});

test('FUN-EMC-02 sem e-mail ou incompleto: avisa e leva ao campo E-mail; depois de salvar, envia', async ({ page }) => {
  await start(page, { email: '' });
  await catchMail(page);
  const b = page.getByRole('button', { name: 'Enviar e-mail' });
  await press(page, b);
  await expect(dlg(page)).toContainText('Ana Souza não tem e-mail cadastrado.');
  await page.keyboard.press('Escape');
  await expect(b).toBeFocused();
  await press(page, b);
  await press(page, dlg(page).getByRole('button', { name: 'Cadastrar e-mail' }));
  await expect(dlg(page).getByLabel('E-mail')).toBeFocused();
  await page.keyboard.type('ana@y.com');
  await page.keyboard.press('Enter');
  await expect(b).toBeFocused();
  expect(await mails(page)).toEqual([]);
  await page.keyboard.press('Enter');
  await expect.poll(() => mails(page)).toEqual(['mailto:ana@y.com']);
  await page.evaluate(() => { const s = window.__nww.store; s.updateCandidate(s.candidates[0].id, { email: 'ana@' }); });
  await page.goto('/#/pessoas/candidatos');
  await menu(page, 'Ana Souza', 'Enviar e-mail');
  await expect(dlg(page)).toContainText('não está completo: ana@. Corrija para enviar.');
  await press(page, dlg(page).getByRole('button', { name: 'Corrigir e-mail' }));
  await expect(dlg(page).getByLabel('E-mail')).toBeFocused();
  expect(await mails(page)).toHaveLength(1);
});

test('SEC-HIS texto hostil no histórico aparece como texto e nada é executado', async ({ page }) => {
  await start(page);
  await flushSave(page);
  writeFileSync(FILE, `${file().trimEnd()}\n\n## Histórico\n\n### 2026-01-02 08:00 — <img src=x onerror=window.__x=1> <!-- etapa: <img src=x onerror=window.__x=1 -->\n\n<script>window.__x=1</script><img src=x onerror="window.__x=1"> [a](javascript:window.__x=1)\n`);
  await page.reload();
  await expect(bodies(page)).toContainText('<script>window.__x=1</script>');
  await expect(sec(page).locator('img, script, a')).toHaveCount(0);
  expect(await page.evaluate(() => window.__x)).toBeUndefined();
});

test('ACE-HIS página, janela, erros e aviso de e-mail: axe nos dois temas, 320 px, alvos e níveis de título', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page, { email: '' });
  await page.evaluate(() => { const s = window.__nww.store; const { id } = s.candidates[0]; s.addHistory(id, `<h2>T</h2><p>${'palavramuitocomprida'.repeat(6)}</p>`); s.setCandidateStage(id, 'rejected'); });
  await expect(titles(page)).toHaveCount(2);
  const axe = async (what) => { const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze(); expect(r.violations.map((v) => `${what}: ${v.id} ${v.nodes[0].target}`)).toEqual([]); };
  for (const w of [1280, 320]) {
    await page.setViewportSize({ width: w, height: 800 });
    for (const t of ['claro', 'escuro']) { await page.evaluate((x) => document.documentElement.setAttribute('data-tema', x), t); await axe(`página ${w} ${t}`); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
    for (const b of await sec(page).getByRole('button').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(24);
    await press(page, newBtn(page));
    await page.keyboard.press('Control+Enter');
    await page.keyboard.type('x');
    await dlg(page).getByLabel('Data').fill('2099-01-01');
    await page.keyboard.press('Control+Enter');
    await axe(`janela ${w}`);
    expect(await dlg(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await page.keyboard.press('Escape');
    await press(page, dlg(page).getByRole('button', { name: 'Descartar' }));
    await press(page, page.getByRole('button', { name: 'Enviar e-mail' }));
    await axe(`sem e-mail ${w}`);
    await page.keyboard.press('Escape');
  }
  const levels = await page.locator('main').locator('h1:visible, h2:visible, h3:visible, h4:visible').evaluateAll((l) => l.map((x) => Number(x.localName[1])));
  levels.reduce((a, b) => { expect(b).toBeLessThanOrEqual(a + 1); return b; }, 0);
  expect(await announcements(page)).toContain('Escreva a anotação, ou cancele.');
});
