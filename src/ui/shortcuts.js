// Notas Workflow Web - atalhos globais configuráveis (seção 9). Sempre com modificador
// (WCAG 2.1.4); reconhecidos pela posição da tecla (event.code), o que funciona com Option no Mac.

import { isMac } from './dom.js';

export const SHORTCUT_ACTIONS = [
  ['newNote', 'Nova nota'],
  ['search', 'Buscar'],
  ['home', 'Ir para a Home'],
  ['notes', 'Ir para Notas'],
  ['organize', 'Ir para pastas e cadernos (em Notas)'],
  ['people', 'Ir para Pessoas'],
  ['projects', 'Ir para Projetos'],
  ['newAnnotation', 'Nova anotação para uma pessoa'],
  ['newTopic', 'Assunto para uma pessoa'],
  ['summary', 'Anunciar o resumo dos status'],
  ['shortcuts', 'Lista de atalhos'],
  ['prioNone', 'Prioridade da nota na lista: Sem prioridade'],
  ['prioLow', 'Prioridade da nota na lista: Baixa'],
  ['prioMedium', 'Prioridade da nota na lista: Média'],
  ['prioHigh', 'Prioridade da nota na lista: Alta'],
  ['prioUrgent', 'Prioridade da nota na lista: Urgente'],
];
/** Atalhos que só valem com o foco no título de uma nota numa lista. */
export const PRIO_ACTIONS = { prioNone: null, prioLow: 'low', prioMedium: 'medium', prioHigh: 'high', prioUrgent: 'urgent' };

// Combinações do navegador. Ctrl/Cmd(+Shift)+N, T e W nem chegam à página no Chrome e no Firefox;
// Ctrl+Shift+P é a janela privada do Firefox.
const RESERVED = ['Ctrl+Shift+KeyN', 'Ctrl+Shift+KeyT', 'Ctrl+Shift+KeyW', 'Ctrl+Shift+KeyP', 'Meta+Shift+KeyN', 'Meta+Shift+KeyT', 'Meta+Shift+KeyW', 'Meta+Shift+KeyP', 'Ctrl+KeyN', 'Ctrl+KeyT', 'Ctrl+KeyW', 'Ctrl+KeyL', 'Ctrl+KeyR', 'Ctrl+KeyS', 'Ctrl+KeyZ', 'Ctrl+KeyC', 'Ctrl+KeyV', 'Ctrl+KeyX', 'Ctrl+KeyA', 'Ctrl+KeyF', 'Ctrl+KeyP', 'Meta+KeyN', 'Meta+KeyT', 'Meta+KeyW', 'Meta+KeyQ', 'Meta+KeyS', 'Meta+KeyZ', 'Meta+KeyC', 'Meta+KeyV', 'Meta+KeyX', 'Meta+KeyA', 'Meta+KeyF'];

/** Combinação do evento no formato gravado: "Alt+Shift+KeyN". */
export function comboOf(e) {
  const parts = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.metaKey) parts.push('Meta');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(e.code);
  return parts.join('+');
}

/** Texto para mostrar: "Alt+Shift+N" (Windows) ou "Option+Shift+N" (Mac). */
export function displayCombo(combo, mac = isMac()) {
  return combo.split('+').map((p) => {
    if (p === 'Alt') return mac ? 'Option' : 'Alt';
    if (p === 'Meta') return mac ? 'Cmd' : 'Win';
    if (p === 'Ctrl') return mac ? 'Control' : 'Ctrl';
    if (/^Key[A-Z]$/.test(p)) return p.slice(3);
    if (/^Digit\d$/.test(p)) return p.slice(5);
    return p;
  }).join('+');
}

/** "Option+Shift+n" -> "Alt+Shift+KeyN", ou um erro em texto. */
export function parseCombo(text) {
  const parts = String(text || '').split('+').map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return { error: 'Use pelo menos um modificador (Alt, Ctrl, Shift ou Cmd) e uma tecla, por exemplo Ctrl+Shift+F.' };
  const mods = new Set();
  let key = null;
  for (const raw of parts) {
    const p = raw.toLowerCase();
    if (['alt', 'option', 'opt', '⌥'].includes(p)) mods.add('Alt');
    else if (['ctrl', 'control', 'controle'].includes(p)) mods.add('Ctrl');
    else if (['shift', '⇧', 'maiúsculas'].includes(p)) mods.add('Shift');
    else if (['cmd', 'command', 'meta', 'win', '⌘'].includes(p)) mods.add('Meta');
    else if (/^[a-z]$/.test(p)) key = `Key${p.toUpperCase()}`;
    else if (/^\d$/.test(p)) key = `Digit${p}`;
    else return { error: `Tecla não reconhecida: ${raw}. Use uma letra ou um número.` };
  }
  if (!key) return { error: 'Falta a tecla, por exemplo a letra N.' };
  if (!mods.has('Alt') && !mods.has('Ctrl') && !mods.has('Meta')) return { error: 'Use Alt, Ctrl ou Cmd na combinação: só Shift atrapalharia a digitação.' };
  if (mods.has('Ctrl') && mods.has('Alt') && isMac()) return { error: 'Control+Option é a tecla do VoiceOver no Mac. Escolha outra combinação.' };
  const combo = ['Ctrl', 'Meta', 'Alt', 'Shift'].filter((m) => mods.has(m)).concat(key).join('+');
  if (RESERVED.includes(combo)) return { error: 'Essa combinação é do navegador. Escolha outra.' };
  return { combo };
}

/** Ação de um evento de teclado, ou null. */
export function actionFor(e, shortcuts) {
  if (!(e.altKey || e.ctrlKey || e.metaKey)) return null;
  const combo = comboOf(e);
  for (const [action] of SHORTCUT_ACTIONS) if (shortcuts[action] === combo) return action;
  return null;
}
