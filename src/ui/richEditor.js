// Notas Workflow Web - editor que mostra a formatação enquanto se escreve (ProseMirror, embutido no
// index.html). Os elementos são de verdade (h2, ul, table…), para o leitor de tela dizer o que cada
// linha é. Tab sai do campo, menos dentro de uma tabela. Nada aqui grava: quem usa recebe onInput.

import { EditorState, Plugin, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { Slice, Fragment } from 'prosemirror-model';
import { history, undo, redo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap, chainCommands, setBlockType, toggleMark, wrapIn, lift, joinBackward } from 'prosemirror-commands';
import { splitListItem, liftListItem, wrapInList } from 'prosemirror-schema-list';
import {
  tableEditing, isInTable, goToNextCell, selectedRect, addRowBefore, addRowAfter, addColumnBefore, addColumnAfter, deleteRow, deleteColumn, deleteTable,
} from 'prosemirror-tables';
import { inputRules, InputRule, textblockTypeInputRule, wrappingInputRule, undoInputRule } from 'prosemirror-inputrules';
import { schema, docFromHtml, htmlFromDoc, htmlFromFragment, tableNode } from '../core/richdoc.js';
import { FORMAT_NAMES, textToHtml, htmlToText, isRichHtml, pasteHtmlToText, tsvToTable } from '../core/markup.js';
import { announce } from './announce.js';
import { describePaste } from './richText.js';

const N = schema.nodes;
const M = schema.marks;
const MARK = { bold: M.strong, italic: M.em, strike: M.s, code: M.code };

// ---- regras ao digitar --------------------------------------------------------------------------

/** "**x**" vira x em negrito: tira os sinais e marca só o meio. */
function markRule(re, type, name, said) {
  return new InputRule(re, (state, match, start, end) => {
    const inner = match[1];
    if (state.doc.rangeHasMark(start, end, M.code) || !state.doc.resolve(start).parent.type.allowsMarkType(type)) return null;
    // O último sinal ainda não entrou no texto: ele é a tecla que disparou a regra.
    const at = start + match[0].lastIndexOf(inner);
    const tr = state.tr;
    if (at + inner.length < end) tr.delete(at + inner.length, end);
    tr.delete(start, at).addMark(start, start + inner.length, type.create()).removeStoredMark(type);
    said(name);
    return tr;
  });
}

function rules(said) {
  const block = (rule, name) => { const h = rule.handler; rule.handler = (...a) => { const tr = h(...a); if (tr) said(name); return tr; }; return rule; };
  return inputRules({ rules: [
    ...[1, 2, 3, 4, 5, 6].map((level) => block(textblockTypeInputRule(new RegExp(`^#{${level}}\\s$`), N.heading, { level }), `Título ${level}`)),
    block(wrappingInputRule(/^[-*]\s$/, N.bullet_list), FORMAT_NAMES.bullet),
    block(wrappingInputRule(/^(\d{1,9})\.\s$/, N.ordered_list, (m) => ({ order: Number(m[1]) }), (m, node) => node.childCount + node.attrs.order === Number(m[1])), FORMAT_NAMES.ordered),
    block(wrappingInputRule(/^>\s$/, N.blockquote), FORMAT_NAMES.quote),
    block(textblockTypeInputRule(/^```\s$/, N.code_block), 'Bloco de código'),
    markRule(/\*\*([^\s*](?:[^*]*[^\s*])?)\*\*$/, M.strong, 'Negrito', said),
    markRule(/(?<![\p{L}\p{N}_*])\*([^\s*](?:[^*]*[^\s*])?)\*$/u, M.em, 'Itálico', said),
    markRule(/~~([^\s~](?:[^~]*[^\s~])?)~~$/, M.s, 'Tachado', said),
    markRule(/`([^`]+)`$/, M.code, 'Código', said),
  ] });
}

// ---- onde o cursor está ----------------------------------------------------------------------------

function around(state, ...types) {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d -= 1) if (types.includes($from.node(d).type)) return { node: $from.node(d), depth: d, pos: $from.before(d) };
  return null;
}
const inCell = (state) => Boolean(around(state, N.table_cell, N.table_header));

/** Formatos ativos no cursor, com os mesmos nomes da barra. */
export function activeKinds(state) {
  const out = new Set();
  const { from, to, empty, $from } = state.selection;
  for (const [kind, type] of Object.entries(MARK)) if (empty ? type.isInSet(state.storedMarks || $from.marks()) : state.doc.rangeHasMark(from, to, type)) out.add(kind);
  const h = around(state, N.heading);
  if (h && h.node.attrs.level === 2) out.add('heading2');
  if (h && h.node.attrs.level === 3) out.add('heading3');
  if (around(state, N.bullet_list)) out.add('bullet');
  if (around(state, N.ordered_list)) out.add('ordered');
  if (around(state, N.blockquote)) out.add('quote');
  return out;
}

// ---- comandos -----------------------------------------------------------------------------------------

/** Tira a seleção de lista e citação, deixando parágrafos. */
function unwrap(view) {
  for (let k = 0; k < 20; k += 1) {
    if (around(view.state, N.list_item)) { if (!liftListItem(N.list_item)(view.state, view.dispatch)) return; } else if (around(view.state, N.blockquote)) { if (!lift(view.state, view.dispatch)) return; } else return;
  }
}

/** Aplica ou tira um formato. Devolve {applied} ou null se não dá para usar aqui. */
export function runFormat(view, kind) {
  const has = activeKinds(view.state).has(kind);
  const go = (cmd) => cmd(view.state, view.dispatch);
  if (MARK[kind]) return go(toggleMark(MARK[kind])) ? { applied: !has } : null;
  if (inCell(view.state)) return null;
  if (kind === 'heading2' || kind === 'heading3') {
    if (has) return go(setBlockType(N.paragraph)) ? { applied: false } : null;
    unwrap(view);
    return go(setBlockType(N.heading, { level: kind === 'heading2' ? 2 : 3 })) ? { applied: true } : null;
  }
  if (kind === 'divider') {
    const { $to } = view.state.selection;
    const top = $to.after(1);
    const tr = view.state.tr;
    const next = view.state.doc.resolve(top).nodeAfter;
    tr.insert(top, next ? [N.horizontal_rule.create()] : [N.horizontal_rule.create(), N.paragraph.create()]);
    tr.setSelection(TextSelection.near(tr.doc.resolve(top + 1), 1));
    view.dispatch(tr.scrollIntoView());
    return { applied: true };
  }
  unwrap(view);
  if (has) return { applied: false };
  if (around(view.state, N.heading, N.code_block)) go(setBlockType(N.paragraph));
  const type = { bullet: N.bullet_list, ordered: N.ordered_list, quote: N.blockquote }[kind];
  return go(kind === 'quote' ? wrapIn(type) : wrapInList(type)) ? { applied: true } : null;
}

/** Sai da tabela (ou do código) para o parágrafo de baixo, criando um se não houver. */
function exitBelow(state, dispatch) {
  const box = around(state, N.table, N.code_block);
  if (!box) return false;
  const after = box.pos + box.node.nodeSize;
  if (dispatch) {
    const tr = state.tr;
    const next = state.doc.resolve(after).nodeAfter;
    if (!next || !next.isTextblock) tr.insert(after, N.paragraph.create());
    dispatch(tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView());
  }
  return true;
}
/** Seta para baixo na última linha de uma tabela ou código no fim do texto: cria onde continuar. */
function downOut(state, dispatch, view) {
  const box = around(state, N.table, N.code_block);
  if (!box || !state.selection.empty || state.doc.resolve(box.pos + box.node.nodeSize).nodeAfter) return false;
  if (box.node.type === N.table) { if (selectedRect(state).bottom !== box.node.childCount) return false; }
  if (view && !view.endOfTextblock('down')) return false;
  return exitBelow(state, dispatch);
}

const lineBreak = (state, dispatch) => { if (!inCell(state)) return false; if (dispatch) dispatch(state.tr.replaceSelectionWith(N.hard_break.create()).scrollIntoView()); return true; };
/** Backspace no começo de um título, item ou citação tira a formatação. */
function plainAtStart(state, dispatch) {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset || inCell(state)) return false;
  if ($from.parent.type === N.heading || $from.parent.type === N.code_block) return setBlockType(N.paragraph)(state, dispatch);
  if (around(state, N.list_item)) return liftListItem(N.list_item)(state, dispatch);
  if (around(state, N.blockquote)) return lift(state, dispatch);
  return false;
}
const emptyItemOut = (state, dispatch) => { const li = around(state, N.list_item); return Boolean(li && state.selection.empty && !li.node.textContent && !li.node.firstChild.childCount) && liftListItem(N.list_item)(state, dispatch); };

function tabInTable(dir, said) {
  return (state, dispatch, view) => {
    if (!isInTable(state)) return false;
    const r = selectedRect(state);
    const last = r.right === r.map.width && r.bottom === r.map.height;
    if (dir > 0 && last) { if (dispatch) said('Fora da tabela'); return exitBelow(state, dispatch); }
    if (dir < 0 && r.left === 0 && r.top === 0) return false; // Shift+Tab na primeira célula sai do campo
    return goToNextCell(dir)(state, dispatch, view);
  };
}

/** A primeira linha é sempre o cabeçalho, como na marcação. */
const headerRow = new Plugin({
  appendTransaction(trs, old, state) {
    if (!trs.some((t) => t.docChanged)) return null;
    let tr = null;
    state.doc.forEach((node, pos) => {
      if (node.type !== N.table) return;
      node.forEach((row, rowAt, r) => row.forEach((cell, cellAt) => {
        const want = r ? N.table_cell : N.table_header;
        if (cell.type !== want) { tr = tr || state.tr; tr.setNodeMarkup(pos + 1 + rowAt + 1 + cellAt, want, cell.attrs); }
      }));
    });
    return tr;
  },
});

// ---- colar ----------------------------------------------------------------------------------------------

/** Pedaço da nota (em marcação) pronto para entrar no cursor. */
function sliceOf(state, md) {
  const doc = docFromHtml(textToHtml(md));
  if (inCell(state)) {
    // Dentro de uma célula: só texto, com uma quebra por linha.
    const parts = [];
    doc.descendants((n) => {
      if (!n.isTextblock) return true;
      if (parts.length) parts.push(N.hard_break.create());
      n.forEach((c) => parts.push(c));
      return false;
    });
    return new Slice(Fragment.from(parts), 0, 0);
  }
  const open = (n) => (n.type === N.paragraph ? 1 : 0);
  return new Slice(doc.content, open(doc.firstChild), open(doc.lastChild));
}

// ---- o editor ------------------------------------------------------------------------------------------

export class RichEditor {
  constructor({ html, id, labelledBy, describedBy, spellcheck, lang, rows = 14, onInput, onSelect, onOpenLink }) {
    this.original = html || '';
    this.touched = false;
    const said = (t) => announce(t);
    let plainPaste = false;
    const plugins = [
      headerRow,
      rules(said),
      keymap({
        'Mod-z': chainCommands(undoInputRule, undo),
        'Mod-y': redo,
        'Shift-Mod-z': redo,
        'Mod-b': () => { this.format('bold'); return true; },
        'Mod-i': () => { this.format('italic'); return true; },
        Tab: tabInTable(1, said),
        'Shift-Tab': tabInTable(-1, said),
        Enter: chainCommands(lineBreak, emptyItemOut, splitListItem(N.list_item)),
        'Shift-Enter': chainCommands(lineBreak, emptyItemOut, splitListItem(N.list_item), baseKeymap.Enter),
        Backspace: chainCommands(undoInputRule, plainAtStart, joinBackward),
        ArrowDown: downOut,
      }),
      // Esc fica de fora: ele salva e fecha a nota.
      keymap(Object.fromEntries(Object.entries(baseKeymap).filter(([k]) => k !== 'Mod-Enter' && k !== 'Escape'))),
      keymap({ 'Mod-Enter': (state, dispatch) => { const m = M.link.isInSet(state.selection.$from.marks()) || (state.selection.$from.nodeAfter && M.link.isInSet(state.selection.$from.nodeAfter.marks)); if (m && onOpenLink) { onOpenLink(m.attrs.id); return true; } return exitBelow(state, dispatch); } }),
      tableEditing(),
      history(),
    ];
    this.plugins = plugins;
    this.dom = document.createElement('div');
    this.view = new EditorView({ mount: this.dom }, {
      state: EditorState.create({ doc: docFromHtml(this.original), plugins }),
      attributes: {
        id, role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': labelledBy, ...(describedBy ? { 'aria-describedby': describedBy } : {}),
        class: 'campo-conteudo campo-formatado', spellcheck: spellcheck ? 'true' : 'false', lang, 'data-linhas': String(rows),
      },
      editable: () => !this.disabled,
      dispatchTransaction: (tr) => {
        const state = this.view.state.apply(tr);
        this.view.updateState(state);
        if (tr.docChanged && !tr.getMeta('de-fora')) { this.touched = true; onInput(); }
        if (tr.docChanged || tr.selectionSet || tr.storedMarksSet) onSelect();
      },
      handleKeyDown: (view, e) => { plainPaste = Boolean((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'v' || e.key === 'V')); return false; },
      handleClick: (view, pos, e) => {
        const a = (e.ctrlKey || e.metaKey) && e.target.closest && e.target.closest('a[href^="nota:"]');
        if (!a || !onOpenLink) return false;
        e.preventDefault();
        onOpenLink(a.getAttribute('href').slice(5));
        return true;
      },
      handleDOMEvents: {
        // Esc é da janela (salva e fecha): o ProseMirror não pode ficar com ele.
        keydown: (view, e) => e.key === 'Escape',
        click: (view, e) => { if (e.target.closest && e.target.closest('a')) e.preventDefault(); return false; },
      },
      handlePaste: (view, e) => {
        const plain = plainPaste;
        plainPaste = false;
        const data = e.clipboardData;
        if (!data) return false;
        const text = data.getData('text/plain');
        const html = data.getData('text/html');
        if (plain) {
          const lines = text.replace(/\r\n?/g, '\n').split('\n');
          const nodes = lines.map((l) => N.paragraph.create(null, l ? [schema.text(l)] : []));
          view.dispatch(view.state.tr.replaceSelection(inCell(view.state) ? sliceOf(view.state, text) : new Slice(Fragment.from(nodes), 1, 1)).scrollIntoView().setMeta('paste', true));
          return true;
        }
        const own = /data-pm-slice/.test(html);
        let md = own || isRichHtml(html) ? pasteHtmlToText(html) : tsvToTable(text);
        const formatted = Boolean(md && md.trim());
        if (!formatted) md = text.replace(/\r\n?/g, '\n');
        if (!md) return Boolean(html);
        view.dispatch(view.state.tr.replaceSelection(sliceOf(view.state, md)).scrollIntoView().setMeta('paste', true));
        if (formatted && !own) announce(describePaste(md));
        return true;
      },
      clipboardTextSerializer: (slice) => htmlToText(htmlFromFragment(slice.content)),
    });
    this.dom.addEventListener('fechar', () => this.destroy());
  }

  get html() { return this.touched ? htmlFromDoc(this.view.state.doc) : this.original; }

  /** Troca o texto (mudou em outro computador), sem contar como edição daqui. */
  setHtml(html) {
    this.original = html || '';
    this.touched = false;
    this.view.updateState(EditorState.create({ doc: docFromHtml(this.original), plugins: this.plugins }));
  }

  format(kind) {
    const r = runFormat(this.view, kind);
    this.view.focus();
    announce(!r ? `${FORMAT_NAMES[kind]} não pode ser usado aqui` : r.applied ? FORMAT_NAMES[kind] : `${FORMAT_NAMES[kind]} removido`);
    return r;
  }

  insert(md) {
    this.view.dispatch(this.view.state.tr.replaceSelection(sliceOf(this.view.state, md)).scrollIntoView());
  }

  /** Link para uma nota: no trecho selecionado ou, sem seleção, com o título. */
  insertLink(id, title) {
    const { state } = this.view;
    // Ctrl+A pega o documento inteiro: vale o texto de dentro.
    const { $from, $to, empty } = TextSelection.between(state.selection.$from, state.selection.$to);
    const mark = M.link.create({ id });
    const tr = state.tr;
    if (!empty && $from.sameParent($to) && $from.parent.type.allowsMarkType(M.link)) {
      tr.addMark($from.pos, $to.pos, mark).setSelection(TextSelection.create(tr.doc, $to.pos));
    } else {
      // Várias linhas selecionadas: nada é apagado; o link entra no fim da seleção.
      const at = $to.pos;
      const text = schema.text(title, $to.parent.type.allowsMarkType(M.link) ? [mark] : []);
      tr.insert(at, text).setSelection(TextSelection.create(tr.doc, at + text.nodeSize));
    }
    this.view.dispatch(tr.removeStoredMark(M.link).scrollIntoView());
  }

  selectedText() { const { from, to } = this.view.state.selection; return this.view.state.doc.textBetween(from, to, ' '); }
  active() { return activeKinds(this.view.state); }
  focus() { this.view.focus(); }
  setDisabled(off) { this.disabled = off; this.view.setProps({ editable: () => !off }); }
  destroy() { if (!this.view.isDestroyed) this.view.destroy(); }

  /** Itens do menu Tabela, conforme o cursor está ou não numa tabela. */
  tableItems() {
    const { state } = this.view;
    const run = (cmd, text) => () => { cmd(this.view.state, this.view.dispatch); this.view.focus(); announce(typeof text === 'function' ? text() : text); };
    if (!isInTable(state)) {
      return [{ label: 'Incluir tabela', action: () => {
        const cells = () => [[], [], []];
        const { $from } = this.view.state.selection;
        const at = $from.after(1);
        const tr = this.view.state.tr.insert(at, tableNode([cells(), cells(), cells()]));
        tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1), 1));
        this.view.dispatch(tr.scrollIntoView());
        this.view.focus();
        announce('Tabela incluída: 3 linhas e 3 colunas, contando o cabeçalho. Tab vai para a próxima célula');
      } }];
    }
    const size = () => { const b = around(this.view.state, N.table); return b ? `${b.node.childCount} ${b.node.childCount === 1 ? 'linha' : 'linhas'} e ${b.node.firstChild.childCount} ${b.node.firstChild.childCount === 1 ? 'coluna' : 'colunas'}` : ''; };
    const r = selectedRect(state);
    return [
      { label: 'Incluir linha acima', disabled: r.top === 0, action: run(addRowBefore, () => `Linha incluída. ${size()}`) },
      { label: 'Incluir linha abaixo', action: run(addRowAfter, () => `Linha incluída. ${size()}`) },
      { label: 'Incluir coluna antes', action: run(addColumnBefore, () => `Coluna incluída. ${size()}`) },
      { label: 'Incluir coluna depois', action: run(addColumnAfter, () => `Coluna incluída. ${size()}`) },
      { label: 'Excluir linha', disabled: r.map.height === 1, action: run(deleteRow, () => `Linha excluída. ${size()}`) },
      { label: 'Excluir coluna', disabled: r.map.width === 1, action: run(deleteColumn, () => `Coluna excluída. ${size()}`) },
      { label: 'Excluir tabela', action: run(deleteTable, 'Tabela excluída') },
    ];
  }
}
