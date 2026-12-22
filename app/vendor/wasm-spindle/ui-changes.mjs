// Workspace Changes / Diff drawer: inspects store-level file diffs since the previous
// turn, renders Myers unified diffs, and supports one-click per-file Revert.
import { renderDiffNode, unifiedDiff } from './diff.mjs';

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** Renders the Changes view for `threadId` inside `container`. */
export async function renderChangesView({
  container,
  threadId,
  ask,
  onOpenFile,
  onWorkspaceChanged,
  toast,
  confirmed,
}) {
  if (!threadId) {
    container.replaceChildren(el('p', 'note', 'Open a thread to inspect workspace changes.'));
    return { count: 0 };
  }
  const gen = (container._changesGen ?? 0) + 1;
  container._changesGen = gen;
  container.replaceChildren(el('p', 'note', 'Computing diffs…'));
  let data;
  try {
    data = await ask('diffFiles', { id: threadId });
  } catch (error) {
    if (container._changesGen !== gen) return { count: 0 };
    container.replaceChildren(el('p', 'notice state warning', error.message));
    return { count: 0 };
  }
  if (container._changesGen !== gen) return { count: 0 };

  const rawChanges = data.changes ?? [];
  const changes = rawChanges.map((item) => {
    const kind = item.kind ?? item.status ?? 'modified';
    const oldText = item.oldText ?? item.before ?? '';
    const newText = item.newText ?? item.after ?? '';
    const stats = item.binary ? { added: 0, removed: 0 } : unifiedDiff(oldText, newText);
    return {
      path: item.path,
      kind,
      size: item.size ?? 0,
      binary: Boolean(item.binary),
      oldText,
      newText,
      added: stats.added,
      removed: stats.removed,
    };
  });
  const head = el('div', 'changes-head');
  const totalAdd = changes.reduce((sum, c) => sum + c.added, 0);
  const totalDel = changes.reduce((sum, c) => sum + c.removed, 0);
  const summary = el(
    'span',
    'changes-summary',
    changes.length
      ? `${changes.length} file${changes.length === 1 ? '' : 's'} changed`
      : 'No changes since the last turn',
  );
  const stats = el('span', 'changes-stats mono');
  if (changes.length) {
    if (totalAdd) stats.append(el('span', 'stat-add', `+${totalAdd}`));
    if (totalDel) stats.append(el('span', 'stat-del', `-${totalDel}`));
  }
  const refreshBtn = el('button', 'editor-btn', 'Refresh');
  refreshBtn.type = 'button';
  refreshBtn.onclick = () => renderChangesView({ container, threadId, ask, onOpenFile, onWorkspaceChanged, toast, confirmed });
  head.append(summary, stats, el('span', 'grow'), refreshBtn);

  if (!changes.length) {
    container.replaceChildren(head, el('p', 'note', 'All files match the previous workspace revision.'));
    return { count: 0 };
  }

  const list = el('div', 'changes-list');
  for (const item of changes) {
    const card = el('details', 'change-card');
    card.open = changes.length <= 6;
    const sum = el('summary', 'change-summary');
    const badge = el('span', `badge ${item.kind === 'added' ? 'new' : item.kind === 'deleted' ? 'deleted' : 'edited'}`, item.kind);
    const name = el('span', 'change-path mono', item.path);
    const counts = el('span', 'change-counts mono');
    if (item.added) counts.append(el('span', 'stat-add', `+${item.added}`));
    if (item.removed) counts.append(el('span', 'stat-del', `-${item.removed}`));

    const actions = el('span', 'change-actions');
    if (item.kind !== 'deleted') {
      const openBtn = el('button', 'editor-btn', 'Open');
      openBtn.type = 'button';
      openBtn.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        onOpenFile(item.path);
      };
      actions.append(openBtn);
    }
    const revertBtn = el('button', 'editor-btn danger', 'Revert');
    revertBtn.type = 'button';
    revertBtn.onclick = async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const ok = await confirmed(
        `Revert ${item.path}?`,
        item.kind === 'added'
          ? `This deletes ${item.path} from the workspace (it was added after the previous revision).`
          : `This restores ${item.path} to its state before the last turn.`,
        'Revert',
      );
      if (!ok) return;
      revertBtn.disabled = true;
      try {
        await ask('revertFile', { id: threadId, path: item.path, baseRevision: data.baseRevision ?? null });
        toast(`Reverted ${item.path}.`);
        onWorkspaceChanged?.(threadId);
        renderChangesView({ container, threadId, ask, onOpenFile, onWorkspaceChanged, toast, confirmed });
      } catch (error) {
        revertBtn.disabled = false;
        toast(`Could not revert ${item.path}: ${error.message}`);
      }
    };
    actions.append(revertBtn);
    sum.append(badge, name, counts, actions);

    const body = el('div', 'change-body');
    if (item.binary) {
      body.append(el('p', 'note', `Binary file (${item.kind})`));
    } else {
      body.append(renderDiffNode(item.path, item.oldText, item.newText, { showPath: false, cls: 'input diff diff-view' }));
    }
    card.append(sum, body);
    list.append(card);
  }
  container.replaceChildren(head, list);
  return { count: changes.length };
}
