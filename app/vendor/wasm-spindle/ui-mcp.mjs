// Settings -> MCP Servers UI: add/test/toggle/remove Streamable HTTP MCP servers and
// inspect discovered tools offered to Wasm Spindle threads.

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

export function createMcpSettingsUI({ ask, toast, getServers, setServers }) {
  const summaryEl = document.getElementById('mcp-summary');
  const listEl = document.getElementById('mcp-list');
  const form = document.getElementById('mcp-form');
  const nameIn = document.getElementById('mcp-name');
  const urlIn = document.getElementById('mcp-url');
  const tokenIn = document.getElementById('mcp-token');

  function render() {
    if (!listEl) return;
    const servers = getServers() ?? [];
    const enabledCount = servers.filter((s) => s.enabled).length;
    const toolCount = servers.filter((s) => s.enabled).reduce((n, s) => n + (s.tools?.length ?? 0), 0);
    if (summaryEl) {
      summaryEl.textContent = servers.length
        ? `${enabledCount} active · ${toolCount} tool${toolCount === 1 ? '' : 's'}`
        : 'None';
    }
    listEl.replaceChildren();
    if (!servers.length) {
      listEl.append(el('li', 'note mcp-empty', 'No MCP servers configured yet. Add any Streamable HTTP MCP server below.'));
      return;
    }
    for (const s of servers) {
      const li = el('li', 'mcp-item');
      const head = el('div', 'mcp-item-head');
      const info = el('div', 'mcp-item-info');
      info.append(
        el('strong', '', s.name),
        el('small', 'mono', `${s.url}${s.hasToken ? ' · token sealed' : ''}`),
      );
      if (s.error) info.append(el('small', 'mcp-error', s.error));
      else if (s.tools?.length) info.append(el('small', '', `${s.tools.length} tool${s.tools.length === 1 ? '' : 's'}: ${s.tools.slice(0, 4).map((t) => t.name).join(', ')}${s.tools.length > 4 ? '…' : ''}`));

      const acts = el('div', 'mcp-item-actions');
      const toggle = el('button', `editor-btn${s.enabled ? ' active' : ''}`, s.enabled ? 'On' : 'Off');
      toggle.type = 'button';
      toggle.onclick = async () => {
        toggle.disabled = true;
        try {
          const res = await ask('mcpSave', { id: s.id, name: s.name, url: s.url, enabled: !s.enabled });
          setServers(res.servers);
          render();
        } catch (error) {
          toast(error.message);
        } finally {
          toggle.disabled = false;
        }
      };

      const refreshBtn = el('button', 'editor-btn', 'Refresh');
      refreshBtn.type = 'button';
      refreshBtn.onclick = async () => {
        refreshBtn.disabled = true;
        try {
          const res = await ask('mcpRefresh', { id: s.id });
          setServers(res.servers);
          render();
          toast(`Connected to ${s.name}.`);
        } catch (error) {
          const cur = await ask('mcpList').catch(() => null);
          if (cur?.servers) setServers(cur.servers);
          render();
          toast(`MCP refresh failed: ${error.message}`);
        } finally {
          refreshBtn.disabled = false;
        }
      };

      const delBtn = el('button', 'editor-btn danger', 'Remove');
      delBtn.type = 'button';
      delBtn.onclick = async () => {
        delBtn.disabled = true;
        try {
          const res = await ask('mcpRemove', { id: s.id });
          setServers(res.servers);
          render();
          toast(`Removed MCP server ${s.name}.`);
        } catch (error) {
          delBtn.disabled = false;
          toast(error.message);
        }
      };

      acts.append(toggle, refreshBtn, delBtn);
      head.append(info, acts);
      li.append(head);
      listEl.append(li);
    }
  }

  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = nameIn.value.trim();
    const url = urlIn.value.trim();
    const token = tokenIn.value.trim();
    if (!url) return;
    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    try {
      const saved = await ask('mcpSave', { name, url, token: token || undefined, enabled: true });
      setServers(saved.servers);
      try {
        const discovered = await ask('mcpRefresh', { id: saved.id });
        setServers(discovered.servers);
        const found = discovered.servers.find((s) => s.id === saved.id);
        toast(`Added ${found?.name ?? name} (${found?.tools?.length ?? 0} tools discovered).`);
      } catch (err) {
        const cur = await ask('mcpList').catch(() => null);
        if (cur?.servers) setServers(cur.servers);
        toast(`Saved ${name}, but tool discovery failed: ${err.message}`);
      }
      nameIn.value = '';
      urlIn.value = '';
      tokenIn.value = '';
      render();
    } catch (error) {
      toast(error.message);
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  return { render };
}
