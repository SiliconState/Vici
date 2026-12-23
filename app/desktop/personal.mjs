// Looks for what must not go out with a release or onto the web: whoever builds it, and anything that looks like a key.
import { execFileSync } from 'node:child_process'; import os from 'node:os';
import { SOURCE } from '../src/name.mjs';
const quiet = (...a) => { try { return execFileSync(a[0], a.slice(1), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } }, plain = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const KEYS = [['a key', /\bsk-[A-Za-z0-9_-]{20,}/], ['a private key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----\s*[A-Za-z0-9+/=]{16}/], ['a key of GitHub', /\bgh[pousr]_[A-Za-z0-9]{30,}/], ['a key of Amazon', /\bAKIA[A-Z0-9]{16}\b/]], MAIL = ['somebody’s address', /[\w.+-]+@(?:gmail|outlook|hotmail|proton|icloud|yahoo)\.\w+/i];

/** Who builds this, as this computer knows them. */
export const builder = () => [['user name', os.userInfo().username], ['home folder', os.homedir()], ['computer', os.hostname()], ['git name', quiet('git', 'config', 'user.name')], ['git address', quiet('git', 'config', 'user.email')]].filter(([, w]) => w.length > 2 && !SOURCE.toLowerCase().includes(w.toLowerCase())); // what stands in the address of the source is no secret

/** What of that is in a file, in words. In one that is no text, short names turn up by chance, so only what is long enough to mean something counts there. `others`: addresses in there belong to
 * somebody else’s work, who put them there. The address of the source may stand anywhere: it is meant to be seen. */
export function personal(bytes, { who = builder(), others = false } = {}) {
  const bare = bytes.subarray(0, 8192).includes(0) || bytes.length > 20_000_000, text = Buffer.from(bytes).toString(bare ? 'latin1' : 'utf8').replaceAll(SOURCE, ''), out = [];
  for (const [what, w] of who) if (bare ? w.length > 7 && what !== 'git name' && text.includes(w) : new RegExp(`(?<![\\w])${plain(w)}(?![\\w])`, 'i').test(text)) out.push(what);
  for (const [what, re] of [...KEYS, ...(others || bare ? [] : [MAIL])]) if (re.test(text)) out.push(what); return out;
}
