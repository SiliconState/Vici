// Browser-native MCP (Model Context Protocol) Streamable HTTP + SSE client.
// Zero dependencies; supports JSON-RPC 2.0 `initialize`, `tools/list`, and `tools/call`
// against remote HTTPS or localhost MCP servers, sealing Bearer tokens in Spindle's vault.

export function slugifyMcpName(name) {
  return String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24) || 'server';
}

export function mcpToolName(serverId, toolName) {
  const s = slugifyMcpName(serverId);
  const t = String(toolName ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'tool';
  return `mcp__${s}__${t}`;
}

/** Parses an SSE (`text/event-stream`) body and returns all parsed JSON-RPC message objects. */
export function parseSseJsonRpc(text) {
  const messages = [];
  let dataLines = [];
  const flush = () => {
    if (!dataLines.length) return;
    const raw = dataLines.join('\n').trim();
    dataLines = [];
    if (!raw || raw === '[DONE]') return;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') messages.push(parsed);
    } catch {}
  };
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) {
      flush();
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart());
    }
  }
  flush();
  return messages;
}

/** Formats MCP `tools/call` result content blocks into plain text for the model. */
export function formatMcpResult(result) {
  if (result == null) return '(empty MCP result)';
  if (typeof result === 'string') return result;
  if (Array.isArray(result.content)) {
    const parts = result.content.map((block) => {
      if (!block || typeof block !== 'object') return String(block ?? '');
      if (block.type === 'text') return String(block.text ?? '');
      if (block.type === 'resource') {
        const uri = block.resource?.uri ? `[resource ${block.resource.uri}]\n` : '';
        return `${uri}${block.resource?.text ?? '(binary resource)'}`;
      }
      if (block.type === 'image') return `[image: ${block.mimeType ?? 'image/*'}, ${block.data?.length ?? 0} b64 chars]`;
      return JSON.stringify(block);
    });
    const text = parts.join('\n').trim();
    return text || JSON.stringify(result);
  }
  return JSON.stringify(result, null, 2);
}

/** Streamable HTTP + SSE MCP client for a single server endpoint. */
export class McpClient {
  constructor({ url, token = null, headers = {}, fetchImpl = globalThis.fetch } = {}) {
    this.url = String(url ?? '').trim();
    this.token = token || null;
    this.extraHeaders = headers ?? {};
    this.fetchImpl = fetchImpl;
    this.sessionId = null;
    this.seq = 0;
    this.initialized = false;
    this.initPromise = null;
  }

  #headers() {
    const out = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...this.extraHeaders,
    };
    if (this.token) out.authorization = `Bearer ${this.token}`;
    if (this.sessionId) out['mcp-session-id'] = this.sessionId;
    return out;
  }

  async #rpc(method, params = {}, { notify = false, signal = null, timeoutMs = 25_000 } = {}) {
    const id = notify ? undefined : ++this.seq;
    const payload = notify
      ? { jsonrpc: '2.0', method, params }
      : { jsonrpc: '2.0', id, method, params };
    const timer = AbortSignal.timeout(timeoutMs);
    const mergedSignal = signal ? AbortSignal.any([signal, timer]) : timer;
    const response = await this.fetchImpl(this.url, {
      method: 'POST',
      headers: this.#headers(),
      body: JSON.stringify(payload),
      credentials: 'omit',
      cache: 'no-store',
      signal: mergedSignal,
    });
    const sid = response.headers?.get?.('mcp-session-id');
    if (sid) this.sessionId = sid;
    if (notify) return null;
    const ctype = (response.headers?.get?.('content-type') ?? '').toLowerCase();
    const raw = await response.text();
    if (!response.ok) {
      throw new Error(`MCP HTTP ${response.status}: ${raw.slice(0, 240) || response.statusText}`);
    }
    if (!raw.trim()) return null;
    let msg = null;
    if (ctype.includes('text/event-stream')) {
      const list = parseSseJsonRpc(raw);
      msg = list.find((m) => m.id === id) ?? list.at(-1) ?? null;
    } else {
      try {
        msg = JSON.parse(raw);
      } catch {
        throw new Error(`MCP server returned non-JSON response: ${raw.slice(0, 120)}`);
      }
    }
    if (!msg) throw new Error('MCP server returned no JSON-RPC response');
    if (msg.error) {
      throw new Error(msg.error.message || `MCP error ${msg.error.code ?? ''}`.trim());
    }
    return msg.result ?? null;
  }

  async initialize({ signal = null } = {}) {
    if (this.initialized) return null;
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      const info = await this.#rpc('initialize', {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'wasm-spindle', version: '0.2.0' },
      }, { signal, timeoutMs: 15_000 });
      this.initialized = true;
      await this.#rpc('notifications/initialized', {}, { notify: true, signal, timeoutMs: 5_000 }).catch(() => {});
      return info;
    })();
    try {
      return await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  async listTools({ signal = null } = {}) {
    if (!this.initialized) await this.initialize({ signal });
    const res = await this.#rpc('tools/list', {}, { signal, timeoutMs: 15_000 });
    const tools = Array.isArray(res?.tools) ? res.tools : [];
    return tools.map((t) => ({
      name: String(t.name ?? ''),
      description: String(t.description ?? `MCP tool ${t.name ?? ''}`).slice(0, 1024),
      inputSchema: t.inputSchema && typeof t.inputSchema === 'object'
        ? t.inputSchema
        : { type: 'object', properties: {} },
      readOnly: Boolean(t.annotations?.readOnlyHint),
    })).filter((t) => t.name);
  }

  async callTool(name, args = {}, { signal = null } = {}) {
    if (!this.initialized) await this.initialize({ signal });
    const res = await this.#rpc('tools/call', { name, arguments: args ?? {} }, { signal, timeoutMs: 45_000 });
    const text = formatMcpResult(res);
    if (res?.isError) return { error: text };
    return { content: text };
  }
}

const KV_KEY = 'mcp-servers';
const tokenKey = (id) => `:mcp:${id}`;

/** Manages persisted MCP server configs, vault-sealed tokens, discovery, and AppTool wiring. */
export function createMcpRegistry({ readKv, writeKv, vault, fetchImpl = globalThis.fetch, requestApproval = null }) {
  let servers = [];
  const clients = new Map();

  async function load() {
    const kept = await readKv(KV_KEY).catch(() => null);
    servers = Array.isArray(kept) ? kept : [];
    return snapshot();
  }

  async function persist() {
    await writeKv(KV_KEY, servers);
  }

  function snapshot() {
    return servers.map((s) => ({
      id: s.id,
      name: s.name,
      url: s.url,
      enabled: Boolean(s.enabled),
      hasToken: Boolean(s.hasToken),
      tools: (s.tools ?? []).map((t) => ({ name: t.name, exposedName: mcpToolName(s.id, t.name), description: t.description, readOnly: Boolean(t.readOnly) })),
      lastChecked: s.lastChecked ?? null,
      error: s.error ?? null,
    }));
  }

  async function getClient(server) {
    let client = clients.get(server.id);
    const token = server.hasToken && vault ? await vault.get(tokenKey(server.id)).catch(() => null) : null;
    if (!client || client.url !== server.url || client.token !== token) {
      client = new McpClient({ url: server.url, token, fetchImpl });
      clients.set(server.id, client);
    }
    return client;
  }

  async function refresh(id) {
    const server = servers.find((s) => s.id === id);
    if (!server) throw new Error(`unknown MCP server ${id}`);
    clients.delete(id);
    try {
      const client = await getClient(server);
      const tools = await client.listTools();
      server.tools = tools;
      server.lastChecked = Date.now();
      server.error = null;
    } catch (error) {
      server.lastChecked = Date.now();
      server.error = String(error?.message ?? error);
      throw error;
    } finally {
      await persist();
    }
    return snapshot();
  }

  async function save({ id = null, name, url, token = undefined, enabled = true }) {
    const cleanUrl = String(url ?? '').trim();
    let parsed;
    try {
      parsed = new URL(cleanUrl);
    } catch {
      throw new Error('Enter a valid http(s) MCP endpoint URL.');
    }
    if (!['https:', 'http:'].includes(parsed.protocol)) {
      throw new Error('MCP endpoint URL must start with https:// or http://.');
    }
    const cleanName = String(name ?? '').trim() || parsed.hostname;
    let serverId = id;
    if (!serverId) {
      const base = slugifyMcpName(cleanName);
      serverId = base;
      let suffix = 2;
      while (servers.some((s) => s.id === serverId)) {
        serverId = `${base.slice(0, 20)}_${suffix++}`;
      }
    }
    let existing = servers.find((s) => s.id === serverId);
    if (!existing) {
      existing = { id: serverId, name: cleanName, url: cleanUrl, enabled: Boolean(enabled), hasToken: false, tools: [], lastChecked: null, error: null };
      servers.push(existing);
    } else {
      existing.name = cleanName;
      existing.url = cleanUrl;
      existing.enabled = Boolean(enabled);
    }
    if (token !== undefined) {
      const cleanTok = String(token ?? '').trim();
      if (cleanTok && vault) {
        await vault.set(tokenKey(serverId), cleanTok);
        existing.hasToken = true;
      } else if (!cleanTok && vault) {
        await vault.remove(tokenKey(serverId)).catch(() => {});
        existing.hasToken = false;
      }
    }
    clients.delete(serverId);
    await persist();
    return { id: serverId, servers: snapshot() };
  }

  async function remove(id) {
    servers = servers.filter((s) => s.id !== id);
    clients.delete(id);
    if (vault) await vault.remove(tokenKey(id)).catch(() => {});
    await persist();
    return snapshot();
  }

  /** Builds AppTool definitions for all tools discovered on currently enabled MCP servers. */
  function buildAppTools() {
    const out = [];
    for (const server of servers) {
      if (!server.enabled) continue;
      for (const t of server.tools ?? []) {
        const exposed = mcpToolName(server.id, t.name);
        out.push({
          name: exposed,
          description: `[MCP: ${server.name}] ${t.description}`,
          inputSchema: t.inputSchema,
          rerun: t.readOnly ? 'safe' : 'no',
          timeoutS: 60,
          maxOutput: 256 * 1024,
          run: async (input, call) => {
            if (!t.readOnly && requestApproval) {
              const summary = `MCP ${server.name} -> ${t.name}(${JSON.stringify(input ?? {}).slice(0, 140)})`;
              const denied = await requestApproval(call?.session, summary, call?.signal);
              if (denied) return { error: denied };
            }
            let hadSession = false;
            try {
              const client = await getClient(server);
              hadSession = Boolean(client.sessionId);
              return await client.callTool(t.name, input ?? {}, { signal: call?.signal });
            } catch (error) {
              // Never retry if aborted. Only retry with a fresh session if a prior session id
              // was rejected (HTTP 404/400 session expired) or the tool is explicitly read-only.
              const msg = String(error?.message ?? error);
              const sessionExpired = hadSession && /HTTP (404|400)\b|session/i.test(msg);
              if (call?.signal?.aborted || (!sessionExpired && !t.readOnly)) {
                return { error: `MCP ${server.name}/${t.name} failed: ${msg}` };
              }
              clients.delete(server.id);
              try {
                const fresh = await getClient(server);
                return await fresh.callTool(t.name, input ?? {}, { signal: call?.signal });
              } catch (retryErr) {
                return { error: `MCP ${server.name}/${t.name} failed: ${retryErr?.message ?? msg}` };
              }
            }
          },
        });
      }
    }
    return out;
  }

  return { load, snapshot, save, refresh, remove, buildAppTools };
}
