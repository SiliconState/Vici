// Playbooks / Skills manager: built-in multi-step Wasm Spindle workflows + user-saved
// playbooks integrated alongside Saved Messages.

const STORAGE_KEY = 'spindle-playbooks-v1';

export const BUILTIN_PLAYBOOKS = [
  {
    id: 'builtin-data-analyst',
    title: 'Data Analyst (Python + Report)',
    summary: 'Inspect CSV/JSON files, analyze with Python, build interactive HTML report',
    prompt: 'Inspect the data files in this workspace using `list_files`, write a Python analysis script to compute summary statistics and detect anomalies, generate SVG/HTML charts, and save a clean self-contained `report.html` summarizing the findings.',
    builtin: true,
  },
  {
    id: 'builtin-webapp-devserver',
    title: 'Web App + Live Preview Server',
    summary: 'Scaffold an app and launch a live localhost dev server in Preview DevTools',
    prompt: 'Create a responsive single-page web application in `/workspace/app/` (HTML, CSS, JS), start a live dev server using `bg_start` with `python3 -u -m http.server 8000 --directory /workspace/app --bind 127.0.0.1` on port 8000, verify it responds cleanly, and tell me how to explore it in the Preview tab.',
    builtin: true,
  },
  {
    id: 'builtin-tab-digest',
    title: 'Tab Capture & Structured Digest',
    summary: 'Analyze captured browser tab text/tables into clean JSON + summary',
    prompt: 'Read the files in `/workspace/captured/` (or read my active tab if none are captured yet), extract all key facts and tabular data into `digest.json` using Python, and present a concise 5-bullet executive summary with clickable links.',
    builtin: true,
  },
  {
    id: 'builtin-code-audit',
    title: 'Codebase Audit & Test Runner',
    summary: 'Fast store-native map with list_files/grep, run tests, report file:line findings',
    prompt: 'Map this workspace using `list_files` and `grep` (without booting Linux until needed), identify the entrypoints and test suite, run the tests in Linux, and report every issue with clickable `file:line` references.',
    builtin: true,
  },
];

export function loadPlaybooks() {
  let custom = [];
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (Array.isArray(raw)) custom = raw.filter((p) => p && typeof p.title === 'string' && typeof p.prompt === 'string');
  } catch {}
  return [...BUILTIN_PLAYBOOKS, ...custom];
}

export function saveCustomPlaybook({ title, summary = '', prompt }) {
  const cleanTitle = String(title ?? '').trim().slice(0, 64);
  const cleanPrompt = String(prompt ?? '').trim();
  if (!cleanTitle || !cleanPrompt) throw new Error('Playbook title and prompt are required.');
  let custom = [];
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (Array.isArray(raw)) custom = raw;
  } catch {}
  const item = {
    id: `pb-${Date.now().toString(36)}`,
    title: cleanTitle,
    summary: String(summary ?? '').trim().slice(0, 120) || cleanPrompt.slice(0, 80),
    prompt: cleanPrompt,
    builtin: false,
  };
  custom = [item, ...custom].slice(0, 40);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(custom));
  return item;
}

export function removeCustomPlaybook(id) {
  let custom = [];
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (Array.isArray(raw)) custom = raw;
  } catch {}
  custom = custom.filter((p) => p.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(custom));
}

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** Renders Playbooks into `#playbooks-list` inside `#saved-dialog`. */
export function renderPlaybooksSection({ container, onPick, getDraft, toast }) {
  if (!container) return;
  const items = loadPlaybooks();
  container.replaceChildren();

  const draft = getDraft?.()?.trim() ?? '';
  if (draft) {
    const addBtn = el('button', 'link-like playbook-save-draft', 'Save current box text as a Playbook…');
    addBtn.type = 'button';
    addBtn.onclick = () => {
      const title = globalThis.prompt?.('Playbook name:', draft.slice(0, 40))?.trim();
      if (!title) return;
      try {
        saveCustomPlaybook({ title, prompt: draft });
        toast(`Saved playbook “${title}”.`);
        renderPlaybooksSection({ container, onPick, getDraft, toast });
      } catch (error) {
        toast(error.message);
      }
    };
    container.append(addBtn);
  }

  for (const pb of items) {
    const row = el('div', 'playbook-row');
    const btn = el('button', '');
    btn.type = 'button';
    btn.append(el('span', '', pb.title), el('small', '', pb.summary));
    btn.onclick = () => onPick(pb);
    row.append(btn);
    if (!pb.builtin) {
      const del = el('button', 'line-icon', '×');
      del.type = 'button';
      del.title = `Remove ${pb.title}`;
      del.setAttribute('aria-label', `Remove ${pb.title}`);
      del.onclick = () => {
        removeCustomPlaybook(pb.id);
        renderPlaybooksSection({ container, onPick, getDraft, toast });
      };
      row.append(del);
    }
    container.append(row);
  }
}
