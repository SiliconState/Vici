// Read/write syntax-highlighted code editor for workspace files.
// Supports View mode (highlighted code + line numbers) and Edit mode (gutter, Tab indent,
// Ctrl/Cmd+S save via store-native workspace_patch, dirty state, and Ctrl/Cmd+F search).
import { langFromPath, renderCodeBlock } from './syntax.mjs';

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** Whether `path` can be edited as UTF-8 text (everything except known binary formats). */
const BINARY_EXT = /\.(?:png|jpe?g|gif|webp|avif|ico|bmp|pdf|zip|gz|zst|tar|wasm|woff2?|ttf|otf|eot|mp3|wav|ogg|m4a|mp4|webm|mov|avi|docx|xlsx|pptx|sqlite|db|bin|exe|so|a|o|pyc)$/i;
export function isEditablePath(path, text = '') {
  if (BINARY_EXT.test(path)) return false;
  return !text.includes('\u0000');
}

/** Builds a View/Edit code surface inside `container` for a text file.
 * Returns `{ setEditMode, isDirty, save, destroy }`. */
export function mountCodeEditor({
  container,
  path,
  initialText,
  textId = null,
  highlightLine = 0,
  canEdit = true,
  renderViewNode = null,
  onSave,
  onConfirmDiscard = null,
  onDirtyChange = null,
  startEditing = false,
}) {
  let savedText = initialText;
  let currentText = initialText;
  let editing = false;
  let saving = false;
  let dirty = false;
  const lang = langFromPath(path);

  const root = el('div', 'code-editor');
  const toolbar = el('div', 'editor-bar');
  const langTag = el('span', 'editor-lang mono', lang || 'text');
  const statusTag = el('span', 'editor-status');
  const spacer = el('span', 'grow');
  const findBtn = el('button', 'editor-btn', 'Find');
  findBtn.type = 'button';
  findBtn.title = 'Find in file (Ctrl/Cmd+F)';
  const editToggle = el('button', 'editor-btn', 'Edit');
  editToggle.type = 'button';
  editToggle.hidden = !canEdit;
  const saveBtn = el('button', 'editor-btn primary', 'Save');
  saveBtn.type = 'button';
  saveBtn.hidden = true;
  saveBtn.title = 'Save to workspace (Ctrl/Cmd+S)';
  toolbar.append(langTag, statusTag, spacer, findBtn, editToggle, saveBtn);

  // Inline Ctrl+F search strip.
  const findBar = el('div', 'editor-find');
  findBar.hidden = true;
  const findInput = el('input', 'editor-find-input');
  findInput.type = 'search';
  findInput.placeholder = 'Find in file…';
  findInput.autocomplete = 'off';
  findInput.spellcheck = false;
  const findCount = el('span', 'editor-find-count mono');
  const findPrev = el('button', 'editor-btn', '↑');
  findPrev.type = 'button';
  findPrev.title = 'Previous match';
  const findNext = el('button', 'editor-btn', '↓');
  findNext.type = 'button';
  findNext.title = 'Next match';
  const findClose = el('button', 'editor-btn', '×');
  findClose.type = 'button';
  findClose.title = 'Close search';
  findBar.append(findInput, findCount, findPrev, findNext, findClose);

  const body = el('div', 'editor-body');
  root.append(toolbar, findBar, body);
  container.replaceChildren(root);

  let textarea = null;
  let gutter = null;
  let matches = [];
  let matchIndex = -1;

  function setDirty(next) {
    dirty = next;
    statusTag.textContent = saving ? 'Saving…' : dirty ? '● Unsaved' : '';
    statusTag.classList.toggle('dirty', dirty && !saving);
    saveBtn.disabled = saving || !dirty;
    onDirtyChange?.(dirty);
  }

  function updateGutter() {
    if (!gutter || !textarea) return;
    const count = textarea.value.split('\n').length;
    const width = Math.max(3, String(count).length);
    gutter.style.minWidth = `${width + 1.5}ch`;
    let out = '';
    for (let i = 1; i <= count; i++) out += `${i}\n`;
    gutter.textContent = out;
  }

  function renderView() {
    textarea = null;
    gutter = null;
    if (renderViewNode) {
      const custom = renderViewNode(currentText);
      if (textId && !custom.id) custom.id = textId;
      body.replaceChildren(custom);
      return;
    }
    const pre = renderCodeBlock(currentText, lang, { lineNumbers: true, highlightLine });
    pre.classList.add('file-text-body');
    if (textId) {
      pre.id = textId;
      pre.tabIndex = 0;
    }
    body.replaceChildren(pre);
    if (highlightLine > 0) {
      requestAnimationFrame(() => pre.querySelector(`.code-line[data-line="${highlightLine}"]`)?.scrollIntoView({ block: 'center' }));
    }
  }

  function renderEdit() {
    const wrap = el('div', 'editor-surface');
    gutter = el('pre', 'editor-gutter mono');
    gutter.setAttribute('aria-hidden', 'true');
    textarea = el('textarea', 'editor-input mono');
    textarea.value = currentText;
    textarea.spellcheck = false;
    textarea.autocomplete = 'off';
    textarea.autocapitalize = 'off';
    textarea.setAttribute('aria-label', `Edit ${path}`);
    if (textId) textarea.id = textId;
    textarea.addEventListener('input', () => {
      currentText = textarea.value;
      updateGutter();
      setDirty(currentText !== savedText);
      if (!findBar.hidden) runFind(false);
    });
    textarea.addEventListener('scroll', () => {
      if (gutter) gutter.scrollTop = textarea.scrollTop;
    });
    textarea.addEventListener('keydown', (event) => {
      if (event.key === 'Tab') {
        event.preventDefault();
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const val = textarea.value;
        if (event.shiftKey) {
          const lineStart = val.lastIndexOf('\n', start - 1) + 1;
          if (val.slice(lineStart, lineStart + 2) === '  ') {
            textarea.value = val.slice(0, lineStart) + val.slice(lineStart + 2);
            textarea.selectionStart = Math.max(lineStart, start - 2);
            textarea.selectionEnd = Math.max(lineStart, end - 2);
            textarea.dispatchEvent(new Event('input'));
          }
        } else {
          textarea.value = `${val.slice(0, start)}  ${val.slice(end)}`;
          textarea.selectionStart = textarea.selectionEnd = start + 2;
          textarea.dispatchEvent(new Event('input'));
        }
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        save();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        openFind();
      }
    });
    wrap.append(gutter, textarea);
    body.replaceChildren(wrap);
    updateGutter();
    textarea.focus();
  }

  async function save() {
    if (!editing || saving || !dirty) return true;
    saving = true;
    setDirty(true);
    try {
      await onSave(currentText);
      savedText = currentText;
      saving = false;
      setDirty(false);
      statusTag.textContent = 'Saved';
      setTimeout(() => { if (!dirty && !saving) statusTag.textContent = ''; }, 1800);
      return true;
    } catch (error) {
      saving = false;
      setDirty(true);
      statusTag.textContent = `Save failed: ${error.message}`;
      return false;
    }
  }

  async function setEditMode(next) {
    if (next === editing) return;
    if (!next && dirty) {
      if (onConfirmDiscard) {
        const ok = await onConfirmDiscard(path);
        if (!ok) return;
      }
      currentText = savedText;
      setDirty(false);
    }
    editing = next;
    editToggle.textContent = editing ? 'View' : 'Edit';
    saveBtn.hidden = !editing;
    if (editing) renderEdit();
    else renderView();
    if (!findBar.hidden) runFind(false);
  }

  function openFind() {
    findBar.hidden = false;
    findInput.focus();
    findInput.select();
    runFind(false);
  }

  function closeFind() {
    findBar.hidden = true;
    matches = [];
    matchIndex = -1;
    findCount.textContent = '';
    for (const node of body.querySelectorAll('.code-line.find-hit')) node.classList.remove('find-hit');
    textarea?.focus();
  }

  function runFind(jump = true, dir = 1) {
    const query = findInput.value;
    matches = [];
    if (query) {
      const hay = currentText.toLowerCase();
      const needle = query.toLowerCase();
      let idx = 0;
      while ((idx = hay.indexOf(needle, idx)) !== -1 && matches.length < 2000) {
        matches.push(idx);
        idx += needle.length;
      }
    }
    if (!matches.length) {
      matchIndex = -1;
      findCount.textContent = query ? '0/0' : '';
      return;
    }
    if (jump) matchIndex = (matchIndex + dir + matches.length) % matches.length;
    else if (matchIndex < 0 || matchIndex >= matches.length) matchIndex = 0;
    findCount.textContent = `${matchIndex + 1}/${matches.length}`;
    const pos = matches[matchIndex];
    if (editing && textarea) {
      textarea.focus();
      textarea.setSelectionRange(pos, pos + query.length);
      const lineNo = currentText.slice(0, pos).split('\n').length;
      const lineHeight = parseFloat(getComputedStyle(textarea).lineHeight) || 18;
      textarea.scrollTop = Math.max(0, (lineNo - 4) * lineHeight);
      if (gutter) gutter.scrollTop = textarea.scrollTop;
    } else {
      const lineNo = currentText.slice(0, pos).split('\n').length;
      for (const node of body.querySelectorAll('.code-line.find-hit')) node.classList.remove('find-hit');
      const target = body.querySelector(`.code-line[data-line="${lineNo}"]`);
      if (target) {
        target.classList.add('find-hit');
        target.scrollIntoView({ block: 'center' });
      }
    }
  }

  findBtn.onclick = () => (findBar.hidden ? openFind() : closeFind());
  findClose.onclick = closeFind;
  findInput.addEventListener('input', () => runFind(false));
  findInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      runFind(true, event.shiftKey ? -1 : 1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeFind();
    }
  });
  findNext.onclick = () => runFind(true, 1);
  findPrev.onclick = () => runFind(true, -1);

  editToggle.onclick = () => setEditMode(!editing);
  saveBtn.onclick = save;

  const onKey = (event) => {
    if (!root.isConnected) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && root.contains(document.activeElement)) {
      event.preventDefault();
      openFind();
    }
  };
  document.addEventListener('keydown', onKey);

  if (startEditing && canEdit) setEditMode(true);
  else renderView();

  return {
    setEditMode,
    isDirty: () => dirty,
    save,
    destroy: () => document.removeEventListener('keydown', onKey),
  };
}
