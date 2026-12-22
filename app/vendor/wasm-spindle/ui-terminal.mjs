// Zero-token Interactive Linux Terminal tab backed by the thread's Wasm Linux runner.
// Supports live output streaming, ANSI SGR color rendering, persistent cwd, command
// history, Ctrl+C cancellation, and quick-command chips.

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

const ANSI_FG = {
  30: 'ansi-black', 31: 'ansi-red', 32: 'ansi-green', 33: 'ansi-yellow',
  34: 'ansi-blue', 35: 'ansi-magenta', 36: 'ansi-cyan', 37: 'ansi-white',
  90: 'ansi-bright-black', 91: 'ansi-red', 92: 'ansi-green', 93: 'ansi-yellow',
  94: 'ansi-blue', 95: 'ansi-magenta', 96: 'ansi-cyan', 97: 'ansi-white',
};

/** Parses ANSI SGR escape sequences into DOM text/span nodes safely (no innerHTML). */
export function parseAnsiToFragment(text) {
  const frag = document.createDocumentFragment();
  // Strip private OSC cwd sentinel and non-SGR CSI control sequences.
  const cleaned = String(text ?? '')
    .replace(/\x1b\]999;cwd=[^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-9;?]*[A-LN-Za-ln-z]/g, '');
  const re = /\x1b\[([0-9;]*)m/g;
  let last = 0;
  let fg = '';
  let bold = false;
  let dim = false;

  const pushText = (chunk) => {
    if (!chunk) return;
    if (!fg && !bold && !dim) {
      frag.append(document.createTextNode(chunk));
      return;
    }
    const span = document.createElement('span');
    const classes = [];
    if (fg) classes.push(fg);
    if (bold) classes.push('ansi-bold');
    if (dim) classes.push('ansi-dim');
    span.className = classes.join(' ');
    span.textContent = chunk;
    frag.append(span);
  };

  let match;
  while ((match = re.exec(cleaned)) !== null) {
    if (match.index > last) pushText(cleaned.slice(last, match.index));
    const codes = (match[1] || '0').split(';').map((c) => Number(c) || 0);
    for (const code of codes) {
      if (code === 0) { fg = ''; bold = false; dim = false; }
      else if (code === 1) bold = true;
      else if (code === 2) dim = true;
      else if (code === 22) { bold = false; dim = false; }
      else if (code === 39) fg = '';
      else if (ANSI_FG[code]) fg = ANSI_FG[code];
    }
    last = re.lastIndex;
  }
  if (last < cleaned.length) pushText(cleaned.slice(last));
  return frag;
}

const QUICK_COMMANDS = ['ls -la', 'git status', 'git diff --stat', 'python3 --version', 'pytest'];

/** Creates a stateful Interactive Terminal mounted inside `container`. */
export function createTerminalController({ container, getThreadId, ask, toast, onWorkspaceChanged }) {
  const byThread = new Map();
  const stateOf = (id) => {
    if (!byThread.has(id)) byThread.set(id, { cwd: '/workspace', history: [], cursor: -1, running: false });
    return byThread.get(id);
  };

  const root = el('div', 'ws-terminal');
  const head = el('div', 'term-bar');
  const chips = el('div', 'term-chips');
  for (const cmd of QUICK_COMMANDS) {
    const chip = el('button', 'term-chip mono', cmd);
    chip.type = 'button';
    chip.onclick = () => run(cmd);
    chips.append(chip);
  }
  const clearBtn = el('button', 'editor-btn', 'Clear');
  clearBtn.type = 'button';
  clearBtn.title = 'Clear terminal output (Ctrl+L)';
  head.append(chips, el('span', 'grow'), clearBtn);

  const output = el('div', 'term-output mono');
  output.setAttribute('role', 'log');
  output.setAttribute('aria-live', 'off');
  const welcome = el('div', 'term-line term-meta', 'Wasm Linux shell — commands run directly against this thread’s workspace (0 model tokens).');
  output.append(welcome);

  const form = el('form', 'term-form');
  const promptLabel = el('span', 'term-prompt mono', '/workspace $');
  const input = el('input', 'term-input mono');
  input.type = 'text';
  input.placeholder = 'Run a Linux command… (Up/Down history, Ctrl+C stop)';
  input.autocomplete = 'off';
  input.spellcheck = false;
  const runBtn = el('button', 'editor-btn primary', 'Run');
  runBtn.type = 'submit';
  const stopBtn = el('button', 'editor-btn danger', 'Stop');
  stopBtn.type = 'button';
  stopBtn.hidden = true;
  form.append(promptLabel, input, runBtn, stopBtn);

  root.append(head, output, form);
  container.replaceChildren(root);

  let activeBlock = null;
  let activeThread = null;

  function shortCwd(cwd) {
    return cwd === '/workspace' ? '/workspace' : cwd.replace(/^\/workspace\//, './');
  }

  function syncPrompt() {
    const id = getThreadId();
    const st = id ? stateOf(id) : { cwd: '/workspace', running: false };
    promptLabel.textContent = `${shortCwd(st.cwd)} $`;
    runBtn.hidden = st.running;
    stopBtn.hidden = !st.running;
    input.disabled = !id;
    input.readOnly = st.running;
    for (const btn of chips.querySelectorAll('button')) btn.disabled = !id || st.running;
  }

  function appendStream(text) {
    if (!activeBlock || !text) return;
    activeBlock.append(parseAnsiToFragment(text));
    output.scrollTop = output.scrollHeight;
  }

  async function run(rawCmd) {
    const id = getThreadId();
    const cmd = String(rawCmd ?? '').trim();
    if (!id || !cmd) return;
    const st = stateOf(id);
    if (st.running) return;
    if (cmd === 'clear') {
      output.replaceChildren();
      input.value = '';
      return;
    }
    st.history.push(cmd);
    if (st.history.length > 200) st.history.shift();
    st.cursor = st.history.length;
    input.value = '';
    st.running = true;
    activeThread = id;
    syncPrompt();

    const entry = el('div', 'term-entry');
    const cmdLine = el('div', 'term-cmd');
    cmdLine.append(el('span', 'term-prompt-inline', `${shortCwd(st.cwd)} $ `), document.createTextNode(cmd));
    activeBlock = el('pre', 'term-out');
    entry.append(cmdLine, activeBlock);
    output.append(entry);
    output.scrollTop = output.scrollHeight;

    try {
      const result = await ask('runShell', { id, command: cmd, cwd: st.cwd }, 180_000);
      if (result.cwd && String(result.cwd).startsWith('/workspace')) st.cwd = result.cwd;
      // Re-render final canonical output so ANSI sequences split across live chunks parse cleanly.
      const visible = String(result.output ?? '');
      if (visible) activeBlock.replaceChildren(parseAnsiToFragment(visible));
      const code = result.code ?? (result.success ? 0 : 1);
      if (code !== 0 || result.changed) {
        const meta = el('div', `term-meta${code !== 0 ? ' err' : ''}`);
        const parts = [];
        if (code !== 0) parts.push(`exit ${code}`);
        if (result.changed) parts.push('workspace updated');
        meta.textContent = parts.join(' · ');
        entry.append(meta);
      }
      if (result.changed) onWorkspaceChanged?.(id);
    } catch (error) {
      entry.append(el('div', 'term-meta err', error.message));
      toast(error.message);
    } finally {
      st.running = false;
      activeBlock = null;
      activeThread = null;
      syncPrompt();
      output.scrollTop = output.scrollHeight;
      input.focus();
    }
  }

  async function stop() {
    const id = activeThread ?? getThreadId();
    if (!id) return;
    stopBtn.disabled = true;
    try {
      await ask('stopShell', { id });
    } catch {}
    stopBtn.disabled = false;
  }

  form.onsubmit = (event) => {
    event.preventDefault();
    run(input.value);
  };
  stopBtn.onclick = stop;
  clearBtn.onclick = () => output.replaceChildren();

  root.addEventListener('keydown', (event) => {
    const id = activeThread ?? getThreadId();
    const st = id ? stateOf(id) : null;
    if (event.ctrlKey && event.key.toLowerCase() === 'c' && st?.running) {
      event.preventDefault();
      stop();
    }
  });

  input.addEventListener('keydown', (event) => {
    const id = getThreadId();
    const st = id ? stateOf(id) : null;
    if (!st) return;
    if (event.key === 'ArrowUp' && st.history.length) {
      event.preventDefault();
      st.cursor = Math.max(0, st.cursor - 1);
      input.value = st.history[st.cursor] ?? '';
    } else if (event.key === 'ArrowDown' && st.history.length) {
      event.preventDefault();
      st.cursor = Math.min(st.history.length, st.cursor + 1);
      input.value = st.history[st.cursor] ?? '';
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') {
      event.preventDefault();
      output.replaceChildren();
    }
  });

  return {
    focus: () => { syncPrompt(); input.focus(); },
    sync: syncPrompt,
    run,
    onShellOutput: (data) => {
      if (data?.thread && data.thread === activeThread && typeof data.text === 'string') {
        appendStream(data.text);
      }
    },
  };
}
