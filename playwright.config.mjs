// Notas Workflow Web - testes de ponta a ponta, acessibilidade, segurança e desempenho.
// Chromium sempre. Safari (WebKit) e Firefox estão fora por enquanto: voltam com
// NWW_TODOS_NAVEGADORES=1 mais NWW_SAFARI=1 e/ou NWW_FIREFOX=1 (depois de
// "npx playwright install webkit firefox").
import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';

// O navegador dos testes roda no fuso de São Paulo; os testes (Node) também, para que "hoje"
// seja o mesmo dia dos dois lados (no GitHub o Node fica em UTC e, depois das 21h, já é amanhã).
process.env.TZ = 'America/Sao_Paulo';

const DATA = path.resolve('tests/.dados');
const all = process.env.NWW_TODOS_NAVEGADORES === '1';

export default defineConfig({
  testDir: 'tests',
  testMatch: /(e2e|a11y|security|perf)\/.*\.spec\.mjs$/,
  workers: 1,
  // Só no GitHub Actions: uma nova tentativa para instabilidades da máquina (o executor registra quais).
  retries: process.env.CI ? 1 : 0,
  fullyParallel: false,
  timeout: 90000,
  expect: { timeout: 7000 },
  reporter: [['list'], ['json', { outputFile: `reports/pw-${(process.argv.find((a) => /^tests\//.test(a)) || 'tests/todos').split('/')[1]}.json` }]],
  use: { baseURL: 'http://127.0.0.1:4820', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', trace: 'off',
    // Os testes de antes do editor formatado usam o campo com a marcação à mostra (que continua na
    // ferramenta, em Editar marcação). O padrão novo é testado em editor.spec.mjs.
    storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:4820', localStorage: [{ name: 'notas-workflow-web:prefs', value: '{"contentFormatted":false}' }] }] } },
  webServer: {
    command: 'node dist/servidor.mjs --porta 4820 --nao-abrir',
    url: 'http://127.0.0.1:4820/manual.html',
    reuseExistingServer: false,
    env: { NWW_DATA_DIR: DATA },
    timeout: 20000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    ...(all && process.env.NWW_SAFARI === '1' ? [{ name: 'webkit', use: { ...devices['Desktop Safari'] } }] : []),
    ...(all && process.env.NWW_FIREFOX === '1' ? [{ name: 'firefox', use: { ...devices['Desktop Firefox'] } }] : []),
  ],
});
