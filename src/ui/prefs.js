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
  summary: 'Alt+Shift+KeyR',
  shortcuts: 'Alt+Shift+KeyK',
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
  filter: { kind: 'all', id: null },
  lastLane: 'todo',
  lastPlace: { notebookId: null, folderId: null },
};

/** Padrões antigos: quem ainda está com eles passa para os novos (quem trocou, fica com o seu). */
const OLD_DEFAULTS = { newNote: 'Alt+Shift+KeyN', search: 'Alt+Shift+KeyB' };

export function migrateShortcuts(saved = {}) {
  const out = { ...DEFAULT_SHORTCUTS, ...saved };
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
