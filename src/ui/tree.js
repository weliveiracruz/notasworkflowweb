// Notas Workflow Web - árvore acessível (padrão Treeview do ARIA Authoring Practices).
// Um só item na tabulação (tabindex móvel); setas navegam; direita/esquerda abrem e fecham;
// Home/End; letras procuram pelo começo do nome; Enter ativa.
// nodes: [{id, label, description?, icon?, children?: [] | () => [], expanded?, data}]

import { h, clear, icon } from './dom.js';

export class Tree {
  /**
   * options: {label, labelledBy, onActivate(node, ev), onSelect(node), onKey(ev, node) -> bool,
   * className}
   */
  constructor(options = {}) {
    this.options = options;
    this.el = h('ul', {
      role: 'tree',
      class: `arvore ${options.className || ''}`,
      'aria-label': options.labelledBy ? undefined : options.label,
      'aria-labelledby': options.labelledBy,
    });
    this.nodes = [];
    this.expanded = new Set();
    this.activeId = null;
    this.byId = new Map();
    this.items = new Map();
    this.typeBuffer = '';
    this.typeTimer = null;
    this.el.addEventListener('keydown', (e) => this.onKeyDown(e));
    this.el.addEventListener('click', (e) => this.onClick(e));
    this.el.addEventListener('focusin', (e) => {
      const li = e.target.closest('[role="treeitem"]');
      if (li && li.dataset.id !== this.activeId) this.setActive(li.dataset.id, { focus: false });
    });
  }

  setNodes(nodes, { activeId } = {}) {
    this.nodes = nodes;
    for (const n of this.walkAll(nodes)) if (n.expanded) this.expanded.add(n.id);
    if (activeId !== undefined) this.activeId = activeId;
    this.render();
  }

  *walkAll(nodes) {
    for (const n of nodes) {
      yield n;
      if (Array.isArray(n.children)) yield* this.walkAll(n.children);
    }
  }

  childrenOf(node) {
    if (typeof node.children === 'function') node.children = node.children();
    return node.children || [];
  }

  hasChildren(node) {
    if (typeof node.children === 'function') return node.hasChildren !== false;
    return Array.isArray(node.children) && node.children.length > 0;
  }

  /** Itens visíveis, na ordem. */
  visible() {
    const out = [];
    const walk = (list) => {
      for (const n of list) {
        out.push(n);
        if (this.hasChildren(n) && this.expanded.has(n.id)) walk(this.childrenOf(n));
      }
    };
    walk(this.nodes);
    return out;
  }

  render() {
    const hadFocus = this.el.contains(document.activeElement);
    clear(this.el);
    this.byId.clear();
    this.items.clear();
    const build = (list, level, container, parent) => {
      list.forEach((n, i) => {
        this.byId.set(n.id, n);
        n.parentId = parent ? parent.id : null;
        const expandable = this.hasChildren(n);
        const open = expandable && this.expanded.has(n.id);
        const label = h('span', { class: 'arvore-rotulo' }, n.icon ? icon(n.icon) : null, h('span', { class: 'arvore-nome' }, n.label));
        if (n.description) label.append(h('span', { class: 'arvore-descricao' }, n.description));
        const li = h('li', {
          role: 'treeitem',
          'aria-level': level,
          'aria-setsize': list.length,
          'aria-posinset': i + 1,
          'aria-expanded': expandable ? String(open) : undefined,
          'aria-selected': n.selected ? 'true' : undefined,
          tabindex: '-1',
          dataset: { id: n.id },
          class: `arvore-item${n.selected ? ' selecionado' : ''}${n.current ? ' atual' : ''}`,
        }, h('div', { class: 'arvore-linha' },
          expandable ? h('span', { class: 'arvore-seta', 'aria-hidden': 'true' }, icon(open ? 'down' : 'next')) : h('span', { class: 'arvore-seta', 'aria-hidden': 'true' }),
          label));
        li.firstChild.style.setProperty('--nivel', String(level - 1));
        this.items.set(n.id, li);
        container.append(li);
        if (open) {
          const group = h('ul', { role: 'group' });
          li.append(group);
          build(this.childrenOf(n), level + 1, group, n);
        }
      });
    };
    build(this.nodes, 1, this.el, null);
    const vis = this.visible();
    if (!this.activeId || !this.items.has(this.activeId)) this.activeId = vis.length ? vis[0].id : null;
    const active = this.items.get(this.activeId);
    if (active) active.setAttribute('tabindex', '0');
    if (hadFocus && active) active.focus({ preventScroll: false });
  }

  get active() {
    return this.byId.get(this.activeId) || null;
  }

  setActive(id, { focus = true, select = true } = {}) {
    const prev = this.items.get(this.activeId);
    if (prev) prev.setAttribute('tabindex', '-1');
    this.activeId = id;
    const li = this.items.get(id);
    if (!li) return;
    li.setAttribute('tabindex', '0');
    if (focus) {
      li.focus();
      li.scrollIntoView({ block: 'nearest' });
    }
    if (select && this.options.onSelect) this.options.onSelect(this.byId.get(id));
  }

  /** Mostra e foca um item, abrindo os ramos acima dele. */
  reveal(id, { focus = true } = {}) {
    let node = this.byId.get(id);
    if (!node) {
      // procura também nos ramos ainda fechados (filhos já carregados)
      const find = (list, chain) => {
        for (const n of list) {
          if (n.id === id) return chain;
          const kids = Array.isArray(n.children) ? n.children : null;
          if (kids) { const r = find(kids, [...chain, n.id]); if (r) return r; }
        }
        return null;
      };
      const chain = find(this.nodes, []);
      if (!chain) return false;
      chain.forEach((c) => this.expanded.add(c));
      this.render();
      node = this.byId.get(id);
    } else {
      let p = node.parentId;
      let changed = false;
      while (p) { if (!this.expanded.has(p)) { this.expanded.add(p); changed = true; } p = this.byId.get(p) && this.byId.get(p).parentId; }
      if (changed) this.render();
    }
    this.setActive(id, { focus, select: false });
    return true;
  }

  focus() {
    const li = this.items.get(this.activeId);
    if (li) li.focus();
  }

  toggle(node, open) {
    if (!this.hasChildren(node)) return;
    const isOpen = this.expanded.has(node.id);
    const want = open === undefined ? !isOpen : open;
    if (want === isOpen) return;
    if (want) this.expanded.add(node.id); else this.expanded.delete(node.id);
    if (this.options.onToggle) this.options.onToggle(node, want);
    this.render();
    this.setActive(node.id, { select: false });
  }

  onClick(e) {
    const li = e.target.closest('[role="treeitem"]');
    if (!li) return;
    e.stopPropagation();
    const node = this.byId.get(li.dataset.id);
    this.setActive(node.id);
    if (e.target.closest('.arvore-seta') && this.hasChildren(node)) { this.toggle(node); return; }
    if (this.options.onActivate) this.options.onActivate(node, e);
    else if (this.hasChildren(node)) this.toggle(node);
  }

  onKeyDown(e) {
    const node = this.active;
    if (!node) return;
    if (this.options.onKey && this.options.onKey(e, node)) { e.preventDefault(); return; }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const vis = this.visible();
    const i = vis.findIndex((n) => n.id === node.id);
    let handled = true;
    switch (e.key) {
      case 'ArrowDown': if (i < vis.length - 1) this.setActive(vis[i + 1].id); break;
      case 'ArrowUp': if (i > 0) this.setActive(vis[i - 1].id); break;
      case 'Home': this.setActive(vis[0].id); break;
      case 'End': this.setActive(vis[vis.length - 1].id); break;
      case 'ArrowRight':
        if (this.hasChildren(node)) {
          if (!this.expanded.has(node.id)) this.toggle(node, true);
          else { const kids = this.childrenOf(node); if (kids.length) this.setActive(kids[0].id); }
        }
        break;
      case 'ArrowLeft':
        if (this.hasChildren(node) && this.expanded.has(node.id)) this.toggle(node, false);
        else if (node.parentId) this.setActive(node.parentId);
        break;
      case 'Enter':
        if (this.options.onActivate) this.options.onActivate(node, e);
        else this.toggle(node);
        break;
      case ' ':
        if (this.options.onActivate) this.options.onActivate(node, e);
        break;
      default:
        handled = false;
        if (e.key.length === 1 && /\S/.test(e.key)) {
          handled = true;
          clearTimeout(this.typeTimer);
          this.typeBuffer += e.key.toLocaleLowerCase('pt-BR');
          this.typeTimer = setTimeout(() => { this.typeBuffer = ''; }, 700);
          const order = [...vis.slice(i + 1), ...vis.slice(0, i + 1)];
          const norm = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');
          const target = order.find((n) => norm(n.label).startsWith(norm(this.typeBuffer)))
            || order.find((n) => norm(n.label).replace(/^(pasta|caderno):?\s*/, '').startsWith(norm(this.typeBuffer)));
          if (target) this.setActive(target.id);
        }
    }
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }
}
