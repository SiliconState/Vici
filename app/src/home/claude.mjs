// Run the owner's own Claude Code, not an API proxy or a lent command.
// Only the local owner POST can reach this. Never return CLI diagnostics,
// account details or partial answers to the window.
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { desktopInput } from './desktop.mjs';
import { CLAUDE_MODELS, CLAUDE_EXACT, CLAUDE_EFFORTS, claudeVersion } from '../models/claude-code.mjs';

const fail = (status) => { throw Object.assign(Error('Claude Code stopped'), { status }); };
function executable() {
  // Desktop launchers often don't have the user's interactive PATH. Never
  // resolve relative to the canvas folder or run a shell/batch wrapper.
  const dirs = [...(process.env.PATH ?? '').split(path.delimiter), path.join(os.homedir(), '.local', 'bin')];
  if (process.platform === 'darwin') dirs.push('/opt/homebrew/bin', '/usr/local/bin');
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'));
  for (const dir of dirs.filter(d => path.isAbsolute(d))) {
    const file = path.join(dir, process.platform === 'win32' ? 'claude.exe' : 'claude');
    try { fs.accessSync(file, fs.constants.X_OK); if (fs.statSync(file).isFile()) return file; } catch { /* next */ }
  }
  fail(404);
}

// Print mode can return subtype "success" for a failed API call. Send only
// fixed categories, never the CLI's text, which may quote the prompt.
function failure(reply) {
  const status = reply?.api_error_status, text = typeof reply?.result === 'string' ? reply.result : '';
  if (status === 401) return 'login';
  if (status === 429 || /hit your (?:usage )?limit|rate limit exceeded/i.test(text)) return 'limit';
  if (status === 403 || status === 404 || /issue with the selected model/i.test(text)) return 'access';
  if (status === 413 || /prompt is too long|context window|too many tokens/i.test(text)) return 'size';
  if (status === 400 || status === 422) return 'request';
  if (status >= 500) return 'service';
  if (/connection error|unable to connect|timed out|fetch failed/i.test(text)) return 'connection';
  return 'failed';
}

function run(file, cwd, signal, args, { input = '', parse = JSON.parse, timeout = 12_000 } = {}) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, { cwd, signal, windowsHide: true, timeout,
      killSignal: 'SIGKILL', maxBuffer: 4_000_000 }, (error, stdout) => {
      if (error?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return reject(Object.assign(Error('Too large'), { status: 502, reason: 'format' }));
      if (error?.killed) return reject(Object.assign(Error('Stopped'), { status: 504 }));
      // An unsuccessful auth status also prints JSON and exits nonzero.
      let data;
      try { data = parse(stdout); } catch { return reject(Object.assign(Error('Update Claude Code'), { status: 502, reason: 'format' })); }
      resolve({ data, exit: error ? error.code : 0 });
    });
    child.stdin?.on('error', () => {}).end(input);
  });
}

// Only a definite signed-out status may start sign-in. Never replace a key,
// a different provider or a failed status check with a browser login.
async function signedIn(file, cwd, signal) {
  // A named profile can look signed out even though it takes precedence over
  // the user's browser login. Don't start a login it cannot use.
  if (process.env.ANTHROPIC_PROFILE || process.env.ANTHROPIC_BASE_URL ||
      process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) fail(409);
  const { data: auth, exit } = await run(file, cwd, signal, ['--safe-mode', 'auth', 'status', '--json']);
  if (typeof auth?.loggedIn !== 'boolean' || typeof auth.authMethod !== 'string' ||
      typeof auth.apiProvider !== 'string' || (exit !== 0 && !(exit === 1 && !auth.loggedIn))) fail(502);
  if (auth.apiProvider !== 'firstParty' || (auth.apiKeySource && auth.apiKeySource !== 'none')) fail(409);
  if (!auth.loggedIn && auth.authMethod === 'none') return false;
  if (!auth.loggedIn || auth.authMethod !== 'claude.ai') fail(409);
  return true;
}

// The installed CLI opens the browser, receives the callback and keeps the
// credentials. Even its console output can contain a private URL; discard it.
function signIn(file, cwd, signal, waiting) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(file, ['--safe-mode', 'auth', 'login', '--claudeai'], {
      cwd, signal, windowsHide: true, stdio: 'ignore', timeout: 240_000, killSignal: 'SIGKILL',
    });
    child.once('spawn', waiting);
    child.once('error', reject);
    child.once('close', code => resolve(code === 0));
  });
}

// Claude Code expands @file references on stdin even with --tools "".
// A JSON escape keeps every literal @ out of the input and round trips
// without changing code, email addresses or the original roles.
function question({ system, messages, model, effort }) {
  if (typeof system !== 'string' || !Array.isArray(messages) || !messages.length || messages.length > 100 ||
      messages.some(m => !['user', 'assistant'].includes(m?.role) || typeof m.content !== 'string') ||
      (model !== undefined && !CLAUDE_MODELS.includes(model) && !CLAUDE_EXACT.includes(model)) ||
      (effort !== undefined && !CLAUDE_EFFORTS.includes(effort))) fail(400);
  return JSON.stringify({ system, messages: messages.map(({ role, content }) => ({ role, content })) }).replaceAll('@', '\\u0040');
}
const safe = ['-p', '--safe-mode', '--no-session-persistence', '--disable-slash-commands', '--strict-mcp-config',
  '--tools', '', '--permission-mode', 'dontAsk'];
const flags = [...safe, '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--system-prompt',
  'Answer the last user message in the supplied JSON conversation. Follow its system instructions. Decode JSON escapes, including \\u0040. Reply with the answer itself, not a JSON wrapper.'];

// A long answer is not a hung process. Only model activity renews the wait,
// not diagnostics, keepalives or retries. Never pass through untrusted events,
// partial code or thinking. Even a result is provisional until a clean exit.
function answer(file, cwd, signal, args, input, progress) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd, signal, windowsHide: true, killSignal: 'SIGKILL', stdio: ['pipe', 'pipe', 'ignore'] });
    let held = '', reply, failed, idle, count = 0, last, sent = -Infinity;
    const stop = reason => {
      if (failed) return;
      failed = reason;
      child.kill('SIGKILL');
    };
    const limit = setTimeout(() => stop('elapsed'), 60 * 60_000);
    const wait = () => {
      clearTimeout(idle);
      idle = setTimeout(() => stop('idle'), 15 * 60_000);
    };
    wait();
    const report = phase => {
      const now = performance.now();
      if (phase === last && now - sent < 750) return;
      sent = now; last = phase;
      progress(phase, count);
    };
    const read = line => {
      if (!line.trim()) return;
      const item = JSON.parse(line);
      if (item.type === 'result') {
        if (reply) return stop('format');
        reply = item;
        clearTimeout(idle);
        idle = setTimeout(() => stop('exit'), 30_000);
        return;
      }
      if (reply) return;
      if (item.type === 'system' && item.subtype === 'api_retry') return report('retry');
      if (item.type !== 'stream_event') return;
      const { type, delta } = item.event ?? {};
      if (type === 'message_start') { wait(); report('started'); }
      if (type !== 'content_block_delta') return;
      if (delta?.type === 'text_delta' && typeof delta.text === 'string' && delta.text.length) {
        count += delta.text.length;
        wait(); report('writing');
      } else if (delta?.type === 'thinking_delta') { wait(); report('thinking'); }
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      if (failed || signal.aborted) return;
      const lines = (held + chunk).split('\n');
      held = lines.pop();
      if (held.length > 4_000_000) return stop('large');
      try {
        for (const line of lines) {
          if (line.length > 4_000_000) return stop('large');
          read(line);
        }
      } catch { stop('format'); }
    });
    child.once('error', () => { failed = 'failed'; });
    child.stdout.once('error', () => stop('failed'));
    child.once('close', code => {
      clearTimeout(idle); clearTimeout(limit);
      if (signal.aborted) return reject(signal.reason);
      if (!failed && held) try { read(held); } catch { failed = 'format'; }
      clearTimeout(idle);
      if (failed || !reply) return reject(Object.assign(Error('Claude stopped'), { status: 502, reason: failed ?? 'format' }));
      resolve({ data: reply, exit: code });
    });
    child.stdin.on('error', () => {}).end(input);
  });
}

// Ask for the CLI's own picker, not a completion. No user message, ticket or
// canvas data. The rest of initialize (including account information) is private.
const initialize = JSON.stringify({ type: 'control_request', request_id: 'versions', request: { subtype: 'initialize' } }) + '\n';
function versions(stdout) {
  const result = {};
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue;
    const { type, response } = JSON.parse(line);
    if (type !== 'control_response' || response?.request_id !== 'versions' || response.subtype !== 'success') continue;
    const list = response.response?.models;
    if (Array.isArray(list)) for (const alias of ['default', ...CLAUDE_MODELS]) {
      const matches = list.filter(m => m?.value === alias);
      const name = matches.length === 1 && claudeVersion(matches[0].resolvedModel);
      if (name) result[alias] = name;
    }
    break;
  }
  return result;
}

export function claudeCode() {
  // A CLI status check can take seconds. Give the owner window one short
  // chance to recheck permissions *after* it, before sending any prompt.
  const ready = new Map();
  let active = 0, connecting = false, listing;
  return async (req, res, send, waiting, stream) => {
    if (connecting || active >= 3) return send(429, '{}');
    active++;
    const cancel = new AbortController();
    res.once('close', () => cancel.abort());
    let cwd, login, lookup = false;
    try {
      const data = await desktopInput(req);
      if (Object.hasOwn(data, 'login')) {
        if (!['continue', 'again'].includes(data.login) || Object.keys(data).length !== 1) fail(400);
        // Exclusive across owner tabs: never change accounts under a running
        // prompt or an in-flight check, including requests still being read.
        if (active !== 1) return send(429, '{}');
        login = data.login; connecting = true; listing?.abort();
      }
      if (Object.hasOwn(data, 'versions')) {
        if (data.versions !== true || Object.keys(data).length !== 1) fail(400);
        if (listing) fail(429);
        // A cosmetic lookup must not take a turn slot or prevent sign-in.
        lookup = true; active--; listing = cancel;
        const file = executable();
        cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'vici-claude-'));
        if (!await signedIn(file, cwd, cancel.signal)) fail(401);
        const args = [...safe, '--verbose', '--input-format', 'stream-json', '--output-format', 'stream-json'];
        const { data: names, exit } = await run(file, cwd, cancel.signal, args, { input: initialize, parse: versions });
        cancel.signal.throwIfAborted();
        return send(200, JSON.stringify({ versions: exit === 0 ? names : {} }));
      }
      if (login || data.check === true) {
        const file = executable();
        cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'vici-claude-'));
        // Only the owner's explicit action can open the browser. Checking a
        // turn never starts a login, and signing in never authorizes a turn.
        const readyNow = await signedIn(file, cwd, cancel.signal);
        if (login) {
          if (!readyNow || login === 'again') {
            // A ticket belongs to the sign-in checked before the prompt. Even
            // an interrupted login may have replaced that account on disk.
            for (const turn of ready.values()) clearTimeout(turn.expiry);
            ready.clear();
            if (!await signIn(file, cwd, cancel.signal, waiting) || !await signedIn(file, cwd, cancel.signal)) fail(401);
            return res.end('{"connected":true}');
          }
          return send(200, '{"connected":true}');
        }
        if (!readyNow) fail(401);
        if (data.turn !== true) return send(200, '{}');
        const ticket = randomUUID(), expiry = setTimeout(() => ready.delete(ticket), 5000);
        expiry.unref();
        ready.set(ticket, { file, expiry, until: performance.now() + 5000 });
        return send(200, JSON.stringify({ ticket }));
      }
      const input = question(data), turn = ready.get(data.ticket);
      if (!turn || turn.until < performance.now()) fail(412);
      ready.delete(data.ticket); clearTimeout(turn.expiry);
      cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'vici-claude-'));
      const args = [...flags];
      if (data.model) args.push('--model', data.model);
      if (data.effort) args.push('--effort', data.effort);
      // Older windows still expect one JSON document and HTTP status codes.
      const progress = data.progress === true ? stream() : () => {};
      const { data: reply, exit } = await answer(turn.file, cwd, cancel.signal, args, input, progress);
      if (res.destroyed) return;
      if (exit !== 0 || reply?.is_error === true || reply?.api_error_status >= 400) return send(502, JSON.stringify({ reason: failure(reply) }));
      if (reply?.type !== 'result' || reply.subtype !== 'success' || reply.is_error !== false) return send(502, '{"reason":"format"}');
      if (typeof reply.result !== 'string' || !reply.result.trim() || !['end_turn', 'stop_sequence', 'max_tokens'].includes(reply.stop_reason))
        return send(502, '{"reason":"incomplete"}');
      // Usage may include several models. Never guess which one wrote the answer.
      const used = Object.keys(reply.modelUsage ?? {});
      const version = used.length === 1 ? claudeVersion(used[0]) : undefined;
      send(200, JSON.stringify({ text: reply.result, more: reply.stop_reason === 'max_tokens', version }));
    } catch (e) {
      if (res.destroyed) return;
      if (res.headersSent && login) return res.end(JSON.stringify({ status: e.status ?? 502 }));
      send(e.status ?? 502, JSON.stringify({ reason: e.reason }));
    } finally {
      if (login) connecting = false;
      if (lookup) listing = null; else active--;
      if (cwd) await fs.promises.rm(cwd, { force: true, recursive: true, maxRetries: 2 }).catch(() => {});
    }
  };
}
