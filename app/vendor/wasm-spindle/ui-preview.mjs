// Dedicated Preview tab with DevTools strip: viewport presets (Full/1280/768/390),
// auto-reload on workspace changes/turn end, live Console/Errors drawer, and support
// for both workspace HTML/SVG/Markdown files and live dev-server preview URLs.
import { kindOf, livePreviewFrame } from './page.mjs';

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

const PREVIEW_KINDS = new Set(['page', 'markdown', 'picture']);

/** Mounts the Workbench Preview + DevTools controller inside `container`. */
export function createPreviewController({
  container,
  getThreadId,
  getFiles,
  previewInto,
  viewUrl,
  liveHttp = null,
}) {
  const root = el('div', 'ws-preview-pane');
  const bar = el('div', 'preview-devtools');
  const select = el('select', 'preview-select');
  select.setAttribute('aria-label', 'Preview target');

  const vpGroup = el('div', 'preview-vp');
  const widths = [
    ['full', 'Full'],
    ['1280', '1280'],
    ['768', '768'],
    ['390', '390'],
  ];
  let viewport = 'full';
  const vpButtons = new Map();
  for (const [val, label] of widths) {
    const btn = el('button', `editor-btn${val === viewport ? ' active' : ''}`, label);
    btn.type = 'button';
    btn.title = val === 'full' ? 'Full width' : `${val}px viewport width`;
    btn.onclick = () => setViewport(val);
    vpButtons.set(val, btn);
    vpGroup.append(btn);
  }

  let autoReload = true;
  const autoBtn = el('button', 'editor-btn active', 'Auto');
  autoBtn.type = 'button';
  autoBtn.title = 'Automatically reload preview when workspace files change';
  autoBtn.onclick = () => {
    autoReload = !autoReload;
    autoBtn.classList.toggle('active', autoReload);
    autoBtn.setAttribute('aria-pressed', String(autoReload));
  };
  autoBtn.setAttribute('aria-pressed', 'true');

  const reloadBtn = el('button', 'editor-btn', 'Reload');
  reloadBtn.type = 'button';
  reloadBtn.title = 'Reload preview now';

  const tabBtn = el('button', 'editor-btn', 'Tab ↗');
  tabBtn.type = 'button';
  tabBtn.title = 'Open preview in a dedicated browser tab';

  let consoleOpen = false;
  const logs = [];
  let errorCount = 0;
  const consoleBtn = el('button', 'editor-btn', 'Console');
  consoleBtn.type = 'button';
  consoleBtn.title = 'Toggle preview console and errors drawer';

  bar.append(select, vpGroup, autoBtn, reloadBtn, tabBtn, consoleBtn);

  const stageWrap = el('div', 'preview-stage-wrap');
  const stage = el('div', 'preview-stage');
  stageWrap.append(stage);

  const drawer = el('div', 'preview-console');
  drawer.hidden = true;
  const drawerHead = el('div', 'preview-console-head');
  const drawerTitle = el('span', 'eyebrow', 'Console');
  const clearBtn = el('button', 'editor-btn', 'Clear');
  clearBtn.type = 'button';
  drawerHead.append(drawerTitle, el('span', 'grow'), clearBtn);
  const logList = el('div', 'preview-console-logs mono');
  drawer.append(drawerHead, logList);

  root.append(bar, stageWrap, drawer);
  container.replaceChildren(root);

  /** Live dev-server preview targets registered by background jobs (Wave 3.3). */
  const liveTargets = new Map();
  let selectedTarget = null;
  let livePath = '/';
  let renderGen = 0;

  function setViewport(val) {
    viewport = val;
    for (const [k, btn] of vpButtons) btn.classList.toggle('active', k === val);
    if (val === 'full') {
      stage.style.width = '100%';
      stage.classList.remove('constrained');
    } else {
      stage.style.width = `${val}px`;
      stage.classList.add('constrained');
    }
  }

  function updateConsoleBadge() {
    consoleBtn.textContent = logs.length ? `Console (${logs.length})` : 'Console';
    consoleBtn.classList.toggle('has-errors', errorCount > 0);
    consoleBtn.classList.toggle('active', consoleOpen);
  }

  function clearLogs() {
    logs.length = 0;
    errorCount = 0;
    logList.replaceChildren(el('div', 'console-empty', 'No console messages yet.'));
    updateConsoleBadge();
  }

  const MAX_CONSOLE_LOGS = 500;
  function appendLog(entry) {
    if (!logs.length) logList.replaceChildren();
    const level = ['log', 'info', 'warn', 'error'].includes(entry?.level) ? entry.level : 'log';
    const text = String(entry?.text ?? '');
    if (logs.length >= MAX_CONSOLE_LOGS) {
      const dropped = logs.shift();
      if (dropped?.level === 'error') errorCount = Math.max(0, errorCount - 1);
      logList.firstChild?.remove();
    }
    logs.push({ level, text, at: entry?.at ?? Date.now() });
    if (level === 'error') errorCount += 1;
    const row = el('div', `console-row level-${level}`);
    const tag = el('span', 'console-level', level.toUpperCase());
    const msg = el('span', 'console-text', text);
    row.append(tag, msg);
    logList.append(row);
    logList.scrollTop = logList.scrollHeight;
    updateConsoleBadge();
  }

  consoleBtn.onclick = () => {
    consoleOpen = !consoleOpen;
    drawer.hidden = !consoleOpen;
    updateConsoleBadge();
  };
  clearBtn.onclick = clearLogs;
  clearLogs();

  function previewableFiles() {
    const files = getFiles() ?? [];
    const candidates = files.filter((f) => PREVIEW_KINDS.has(kindOf(f.path)));
    // Prefer index.html / HTML pages first, then SVG/pictures, then Markdown.
    return candidates.sort((a, b) => {
      const rank = (p) => {
        if (/(?:^|\/)index\.html?$/i.test(p)) return 0;
        if (kindOf(p) === 'page') return 1;
        if (kindOf(p) === 'picture') return 2;
        return 3;
      };
      return rank(a.path) - rank(b.path) || a.path.localeCompare(b.path);
    });
  }

  function syncOptions(preferred = null) {
    const id = getThreadId();
    const files = previewableFiles();
    const live = [...liveTargets.values()].filter((t) => t.thread === id);
    select.replaceChildren();
    for (const t of live) {
      const opt = el('option', '', `Live :${t.port} — ${t.label || 'dev server'}`);
      opt.value = `live:${t.url}`;
      select.append(opt);
    }
    for (const f of files) {
      const opt = el('option', '', f.path);
      opt.value = `file:${f.path}`;
      select.append(opt);
    }
    const available = [...select.options].map((o) => o.value);
    if (preferred && available.includes(preferred)) selectedTarget = preferred;
    else if (!selectedTarget || !available.includes(selectedTarget)) selectedTarget = available[0] ?? null;
    if (selectedTarget) select.value = selectedTarget;
    select.disabled = !available.length;
    reloadBtn.disabled = !selectedTarget;
    tabBtn.disabled = !selectedTarget;
  }

  function render(targetOverride = null) {
    const id = getThreadId();
    syncOptions(targetOverride);
    clearLogs();
    if (!id || !selectedTarget) {
      stage.replaceChildren(el('p', 'note preview-empty', 'No HTML, SVG, or Markdown files in this workspace yet.'));
      return;
    }
    if (selectedTarget.startsWith('live:')) {
      const targetUrl = selectedTarget.slice(5);
      const liveEntry = [...liveTargets.values()].find((t) => t.url === targetUrl && t.thread === id);
      stage.className = `preview-stage${viewport === 'full' ? '' : ' constrained'}`;
      if (liveEntry && liveHttp) {
        const myGen = ++renderGen;
        stage.replaceChildren(el('p', 'note preview-empty', `Connecting to live server :${liveEntry.port}${livePath}…`));
        livePreviewFrame({
          thread: id,
          port: liveEntry.port,
          path: livePath,
          liveHttp,
          onConsole: appendLog,
          onNavigate: (nextPath) => {
            livePath = nextPath;
            render(selectedTarget);
          },
        }).then((frame) => {
          if (myGen !== renderGen) return;
          frame.className = 'file-frame live-frame';
          stage.replaceChildren(frame);
        }).catch((error) => {
          if (myGen !== renderGen) return;
          stage.replaceChildren(el('p', 'notice state warning', `Live server :${liveEntry.port}: ${error.message}`));
        });
        return;
      }
      const frame = document.createElement('iframe');
      frame.className = 'file-frame live-frame';
      // Defense-in-depth: omit allow-same-origin so the live dev server never gains extension origin privileges.
      frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals');
      frame.src = targetUrl;
      frame.title = `Live preview ${targetUrl}`;
      stage.replaceChildren(frame);
      return;
    }
    const path = selectedTarget.slice(5);
    const file = (getFiles() ?? []).find((f) => f.path === path);
    stage.className = `preview-stage kind-${kindOf(path) ?? 'bytes'}${viewport === 'full' ? '' : ' constrained'}`;
    previewInto(stage, id, path, {
      any: true,
      size: file?.size ?? 0,
      onConsole: appendLog,
    });
  }

  select.onchange = () => {
    selectedTarget = select.value || null;
    render(selectedTarget);
  };
  reloadBtn.onclick = () => render(selectedTarget);
  tabBtn.onclick = () => {
    const id = getThreadId();
    if (!id || !selectedTarget) return;
    if (selectedTarget.startsWith('live:')) {
      const targetUrl = selectedTarget.slice(5);
      const liveEntry = [...liveTargets.values()].find((t) => t.url === targetUrl && t.thread === id);
      if (liveEntry) {
        const q = new URLSearchParams({ thread: id, live: String(liveEntry.port), path: livePath });
        chrome.tabs.create({ url: chrome.runtime.getURL(`view.html?${q}`) });
      } else {
        chrome.tabs.create({ url: targetUrl });
      }
    } else {
      chrome.tabs.create({ url: viewUrl(id, selectedTarget.slice(5)) });
    }
  };

  return {
    render,
    syncOptions,
    onWorkspaceUpdated: () => {
      syncOptions();
      if (autoReload && root.isConnected && !root.closest('[hidden]')) render(selectedTarget);
    },
    registerLiveTarget: ({ thread, jobId, port, url, label }) => {
      liveTargets.set(`${thread}:${port}`, { thread, jobId, port, url, label });
      syncOptions(`live:${url}`);
    },
    removeLiveTarget: (thread, port) => {
      liveTargets.delete(`${thread}:${port}`);
      syncOptions();
    },
    openFile: (path) => render(`file:${path}`),
  };
}
