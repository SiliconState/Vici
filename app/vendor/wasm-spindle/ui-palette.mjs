// Cmd/Ctrl+K Command Palette + Composer inline `@file`/`@tab` mentions and `/` slash commands.
import { loadPlaybooks } from './ui-playbooks.mjs';

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** Installs Cmd/Ctrl+K quick switcher and composer `@`/`/` autocomplete popup. */
export function createPaletteController({
  promptEl,
  getThreads,
  getCurrentThreadId,
  getWorkspaceFiles,
  actions,
}) {
  // ---- Cmd/Ctrl+K Modal Command Palette ----
  const dialog = el('dialog', 'palette-dialog');
  dialog.id = 'palette-dialog';
  dialog.setAttribute('aria-label', 'Command palette');
  const searchWrap = el('div', 'palette-search');
  const input = el('input', 'palette-input');
  input.type = 'search';
  input.placeholder = 'Jump to thread, workspace file, playbook, or command… (Esc to close)';
  input.autocomplete = 'off';
  input.spellcheck = false;
  const list = el('div', 'palette-list');
  list.setAttribute('role', 'listbox');
  searchWrap.append(input);
  dialog.append(searchWrap, list);
  document.body.append(dialog);

  let items = [];
  let activeIdx = 0;

  function buildPaletteItems(query) {
    const q = query.trim().toLowerCase();
    const out = [];
    const hasThread = Boolean(getCurrentThreadId());

    const baseActions = [
      { kind: 'Action', title: 'New thread', sub: 'Return to start and begin a new conversation', run: () => actions.newThread() },
      ...(hasThread ? [
        { kind: 'View', title: 'Open Workspace Files', sub: 'Browse & edit files in this thread', run: () => actions.openTab('files') },
        { kind: 'View', title: 'Open Workspace Changes / Diff', sub: 'Inspect Myers diffs & revert files', run: () => actions.openTab('changes') },
        { kind: 'View', title: 'Open Preview DevTools', sub: 'Live preview, viewport switcher & console', run: () => actions.openTab('preview') },
        { kind: 'View', title: 'Open Interactive Linux Terminal', sub: 'Run shell commands directly (0 tokens)', run: () => actions.openTab('terminal') },
        { kind: 'Action', title: 'Capture Active Tab Data to Workspace', sub: 'Save visible text, HTML tables (CSV) & links into /workspace/captured/', run: () => actions.captureTab() },
        { kind: 'Action', title: 'Import Local Folder', sub: 'Copy a local directory into this workspace', run: () => actions.importFolder() },
        { kind: 'Action', title: 'Sync Workspace to Local Folder', sub: 'Review Myers diffs and write approved changes to disk', run: () => actions.syncFolder() },
        { kind: 'Action', title: 'Compact Thread History', sub: 'Summarize earlier turns to free context window', run: () => actions.compact() },
      ] : []),
      { kind: 'Action', title: 'Model & Thread Settings', sub: 'Switch provider, model, effort, or network', run: () => actions.openModel() },
      { kind: 'Action', title: 'Settings (Providers, MCP, Pages, Storage)', sub: 'Configure keys, MCP servers & appearance', run: () => actions.openSettings() },
      { kind: 'Action', title: 'Open Playbooks & Saved Messages', sub: 'Launch a reusable multi-step prompt workflow', run: () => actions.openSaved() },
    ];
    for (const a of baseActions) out.push(a);

    if (hasThread) {
      for (const f of (getWorkspaceFiles() ?? []).slice(0, 300)) {
        out.push({ kind: 'File', title: f.path, sub: 'Open in Code Editor', run: () => actions.openFile(f.path) });
      }
    }
    for (const pb of loadPlaybooks()) {
      out.push({ kind: 'Playbook', title: pb.title, sub: pb.summary, run: () => actions.usePlaybook(pb) });
    }
    for (const th of (getThreads() ?? []).slice(0, 60)) {
      out.push({ kind: 'Thread', title: th.title || 'Untitled', sub: `${th.model ?? ''} · ${th.state ?? ''}`, run: () => actions.openThread(th.id) });
    }

    if (!q) return out.slice(0, 30);
    return out
      .filter((it) => `${it.kind} ${it.title} ${it.sub}`.toLowerCase().includes(q))
      .slice(0, 30);
  }

  function paintPalette() {
    items = buildPaletteItems(input.value);
    activeIdx = Math.min(activeIdx, Math.max(0, items.length - 1));
    list.replaceChildren();
    if (!items.length) {
      list.append(el('div', 'palette-empty', 'No matching commands, files, or threads.'));
      return;
    }
    items.forEach((item, idx) => {
      const btn = el('button', `palette-row${idx === activeIdx ? ' active' : ''}`);
      btn.type = 'button';
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', String(idx === activeIdx));
      btn.append(
        el('span', 'palette-kind mono', item.kind),
        el('span', 'palette-main', item.title),
        el('small', 'palette-sub', item.sub),
      );
      btn.onmouseenter = () => { activeIdx = idx; updateActiveClass(); };
      btn.onclick = () => {
        dialog.close();
        item.run();
      };
      list.append(btn);
    });
  }

  function updateActiveClass() {
    const rows = list.querySelectorAll('.palette-row');
    rows.forEach((r, i) => {
      r.classList.toggle('active', i === activeIdx);
      r.setAttribute('aria-selected', String(i === activeIdx));
    });
    rows[activeIdx]?.scrollIntoView({ block: 'nearest' });
  }

  function openPalette() {
    if (dialog.open) return;
    input.value = '';
    activeIdx = 0;
    paintPalette();
    dialog.showModal();
    input.focus();
  }

  input.addEventListener('input', () => { activeIdx = 0; paintPalette(); });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (items.length) { activeIdx = (activeIdx + 1) % items.length; updateActiveClass(); }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (items.length) { activeIdx = (activeIdx - 1 + items.length) % items.length; updateActiveClass(); }
    } else if (event.key === 'Enter' && items[activeIdx]) {
      event.preventDefault();
      const chosen = items[activeIdx];
      dialog.close();
      chosen.run();
    }
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });

  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (dialog.open) {
        dialog.close();
      } else if (!document.querySelector('dialog[open]')) {
        openPalette();
      }
    }
  });

  // ---- Inline Composer `@` Mentions & `/` Slash Commands ----
  const pop = el('div', 'composer-pop');
  pop.id = 'composer-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'listbox');
  promptEl.closest('#box')?.prepend(pop);

  let popItems = [];
  let popIdx = 0;
  let popRange = null; // { start, end } in promptEl.value

  const SLASH_COMMANDS = [
    { cmd: '/files', sub: 'Open Workspace Files', needThread: true, run: () => actions.openTab('files') },
    { cmd: '/changes', sub: 'Inspect Workspace Changes & Diffs', needThread: true, run: () => actions.openTab('changes') },
    { cmd: '/preview', sub: 'Open Preview DevTools & Console', needThread: true, run: () => actions.openTab('preview') },
    { cmd: '/terminal', sub: 'Open Interactive Linux Terminal', needThread: true, run: () => actions.openTab('terminal') },
    { cmd: '/capture', sub: 'Capture active tab text & CSV tables to workspace', needThread: false, run: () => actions.captureTab() },
    { cmd: '/compact', sub: 'Compact conversation history', needThread: true, run: () => actions.compact() },
    { cmd: '/model', sub: 'Open Model & Network settings', needThread: false, run: () => actions.openModel() },
    { cmd: '/settings', sub: 'Open Extension Settings & MCP', needThread: false, run: () => actions.openSettings() },
    { cmd: '/playbooks', sub: 'Open Playbooks & Saved Messages', needThread: false, run: () => actions.openSaved() },
    { cmd: '/new', sub: 'Start a new thread', needThread: false, run: () => actions.newThread() },
    { cmd: '/clear', sub: 'Clear the message box', needThread: false, run: () => { promptEl.value = ''; promptEl.dispatchEvent(new Event('input')); } },
  ];

  function hidePop() {
    pop.hidden = true;
    popItems = [];
    popRange = null;
  }

  function applyPopItem(item) {
    if (!item) return;
    const range = popRange;
    hidePop();
    if (item.run) {
      if (item.stripRange && range) {
        const val = promptEl.value;
        const before = val.slice(0, range.start);
        const after = val.slice(range.end);
        promptEl.value = `${before}${after}`;
        promptEl.setSelectionRange(before.length, before.length);
      } else {
        promptEl.value = '';
      }
      promptEl.dispatchEvent(new Event('input'));
      item.run();
      return;
    }
    if (item.insert && range) {
      const val = promptEl.value;
      const before = val.slice(0, range.start);
      const after = val.slice(range.end);
      promptEl.value = `${before}${item.insert}${after}`;
      const pos = before.length + item.insert.length;
      promptEl.setSelectionRange(pos, pos);
      promptEl.dispatchEvent(new Event('input'));
      promptEl.focus();
    }
  }

  function updatePop() {
    const val = promptEl.value;
    const caret = promptEl.selectionStart ?? val.length;
    const before = val.slice(0, caret);
    const hasThread = Boolean(getCurrentThreadId());

    // 1. Slash command at the very start of the composer
    const slashMatch = /^\/([a-z0-9-]*)$/i.exec(before);
    if (slashMatch && val.trim() === before.trim()) {
      const q = slashMatch[1].toLowerCase();
      popItems = SLASH_COMMANDS
        .filter((c) => (!c.needThread || hasThread) && c.cmd.slice(1).startsWith(q))
        .map((c) => ({
          title: c.cmd,
          sub: c.sub,
          run: c.run,
        }));
      popRange = { start: 0, end: caret };
    } else {
      // 2. `@` mention anywhere after whitespace or start of input
      const atMatch = /(?:^|\s)@([^\s]*)$/.exec(before);
      if (atMatch) {
        const q = atMatch[1].toLowerCase();
        const start = caret - atMatch[1].length - 1;
        const candidates = [
          { title: '@tab', sub: 'Capture active tab text & CSV tables into /workspace/captured/', stripRange: true, run: () => actions.captureTab() },
          ...(getWorkspaceFiles() ?? [])
            .filter((f) => !q || f.path.toLowerCase().includes(q))
            .slice(0, 12)
            .map((f) => ({ title: `@${f.path}`, sub: 'Reference workspace file', insert: `\`${f.path}\` ` })),
        ].filter((c) => !q || c.title.toLowerCase().includes(q));
        popItems = candidates.slice(0, 10);
        popRange = { start, end: caret };
      } else {
        hidePop();
        return;
      }
    }

    if (!popItems.length) {
      hidePop();
      return;
    }
    popIdx = Math.min(popIdx, popItems.length - 1);
    pop.replaceChildren(...popItems.map((it, idx) => {
      const btn = el('button', `pop-row${idx === popIdx ? ' active' : ''}`);
      btn.type = 'button';
      btn.append(el('span', 'mono pop-title', it.title), el('small', 'pop-sub', it.sub));
      btn.onmousedown = (e) => { e.preventDefault(); applyPopItem(it); };
      return btn;
    }));
    pop.hidden = false;
  }

  promptEl.addEventListener('input', () => { popIdx = 0; updatePop(); });
  promptEl.addEventListener('click', updatePop);
  promptEl.addEventListener('blur', () => setTimeout(hidePop, 120));
  promptEl.addEventListener('keydown', (event) => {
    if (pop.hidden || !popItems.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      popIdx = (popIdx + 1) % popItems.length;
      pop.querySelectorAll('.pop-row').forEach((n, i) => n.classList.toggle('active', i === popIdx));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      popIdx = (popIdx - 1 + popItems.length) % popItems.length;
      pop.querySelectorAll('.pop-row').forEach((n, i) => n.classList.toggle('active', i === popIdx));
    } else if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
      event.preventDefault();
      event.stopImmediatePropagation();
      applyPopItem(popItems[popIdx]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      hidePop();
    }
  }, true); // capture so Enter selects popup item before composer form submits!

  return { openPalette };
}
