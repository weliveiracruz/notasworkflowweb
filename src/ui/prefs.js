// Notas Workflow Web - preferências deste computador (localStorage, com proteção).

const KEY = 'notas-workflow-web:prefs';

// Ctrl+Shift+F e Ctrl+Shift+B (Control+Shift no Mac): livres no Chrome, no Edge e no Safari.
// Ctrl+Shift+N não serve: o navegador abre a janela anônima e nem passa a tecla para a página.
export const DEFAULT_SHORTCUTS = {
  newNote: 'Ctrl+Shift+KeyF',
  search: 'Ctrl+Shift+KeyB',
  home: 'Alt+Shift+KeyH',
  notes: 'Alt+Shift+KeyL',
  organize: 'Alt+Shift+KeyO',
  people: 'Alt+Shift+KeyP',
  projects: 'Alt+Shift+KeyJ',
  // Ctrl+Shift+O: no Chrome, no Edge e no Firefox do Windows abre os favoritos, mas a página pode
  // usar a combinação (não é reservada como Ctrl+Shift+N, T, W e P). No Mac (Control) está livre.
  newAnnotation: 'Ctrl+Shift+KeyO',
  newTopic: '', // sem atalho até a pessoa escolher um em Configurações
  summary: 'Alt+Shift+KeyR',
  shortcuts: 'Alt+Shift+KeyK',
  prioNone: 'Alt+Shift+Digit1',
  prioLow: 'Alt+Shift+Digit2',
  prioMedium: 'Alt+Shift+Digit3',
  prioHigh: 'Alt+Shift+Digit4',
  prioUrgent: 'Alt+Shift+Digit5',
};

export const DEFAULTS = {
  device: '',
  autosaveSeconds: 5,
  announceAutosave: false,
  spellcheck: true,
  spellLang: 'pt-BR',
  theme: 'system',
  shortcuts: { ...DEFAULT_SHORTCUTS },
  openLanes: { todo: true, inprogress: true, blocked: true, done: false },
  noteSort: 'manual', // ordem das notas nas raias da Home e de Notas
  notesTreeOpen: [], // pastas abertas na árvore da tela Notas
  birthdaysDismissed: [], // lembretes de aniversário descartados neste computador
  filter: { kind: 'all', id: null },
  lastLane: 'todo',
  lastPlace: { notebookId: null, folderId: null },
};

/** Padrões antigos: quem ainda está com eles passa para os novos (quem trocou, fica com o seu). */
const OLD_DEFAULTS = { newNote: 'Alt+Shift+KeyN', search: 'Alt+Shift+KeyB' };

export function migrateShortcuts(saved = {}) {
  const out = { ...DEFAULT_SHORTCUTS, ...saved };
  // Ação nova (ex.: Nova anotação) cujo padrão a pessoa já usa em outra ação: fica sem atalho
  // (dá para escolher um em Configurações) em vez de roubar a combinação.
  for (const [action, combo] of Object.entries(DEFAULT_SHORTCUTS)) {
    if (action in saved) continue;
    if (Object.entries(saved).some(([a, c]) => a !== action && c === combo)) out[action] = '';
  }
  for (const [action, old] of Object.entries(OLD_DEFAULTS)) {
    if (saved[action] !== old) continue;
    const next = DEFAULT_SHORTCUTS[action];
    const taken = Object.entries(out).some(([a, c]) => a !== action && c === next);
    if (!taken) out[action] = next;
  }
  return out;
}

let cache = null;

export function loadPrefs() {
  if (cache) return cache;
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
  } catch {
    saved = {};
  }
  cache = { ...DEFAULTS, ...saved, shortcuts: migrateShortcuts(saved.shortcuts || {}), openLanes: { ...DEFAULTS.openLanes, ...(saved.openLanes || {}) } };
  const s = Number(cache.autosaveSeconds);
  cache.autosaveSeconds = Number.isFinite(s) ? Math.min(30, Math.max(1, Math.round(s))) : 5;
  if (!cache.device) {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    cache.device = /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Este computador';
  }
  return cache;
}

export function savePrefs(patch) {
  cache = { ...loadPrefs(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch { /* navegador sem armazenamento: vale só nesta sessão */ }
  return cache;
}

export function resetPrefsCache() {
  cache = null;
}
