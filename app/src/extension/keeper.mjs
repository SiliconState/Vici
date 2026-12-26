// Keeps canvases up to date while no tab shows them, in the one hidden page an extension may have (beside Wasm Spindle's engine).
// Tabs talk to this page; this page talks to the machines and to other people's computers.
import { connect } from '../core/connect.mjs';
import { relays } from '../core/relay.mjs';
import { Space } from '../core/space.mjs';
import { kv, spaces, storeFor } from '../core/store-web.mjs';
const relay = await relays(kv);
const held = new Map(), line = new BroadcastChannel('space-keeper'), MOST = 12;
async function hold(address) {
  const old = held.get(address); if (old) return old; const p = (async () => {
    const [me, r] = await Promise.all([kv.get('me'), spaces.get(address)]); if (!me || !r?.link) { held.delete(address); return null; }
    const space = await Space.open({ link: [r.link, ...(r.older ?? [])], me: r.me ? { ...me, ...r.me } : me, store: storeFor(address), offers: { keeper: true } }), net = connect(space, { relay: relay.server, here: (await kv.get('near')) ?? null }), h = { space, net, tell: () => line.postMessage({ address, homes: [...net.homes].map(([id, l]) => ({ id, urls: l.urls, url: l.url, state: l.state, saved: l.saved, left: l.left ?? 0, full: l.full ?? false, name: l.name, machine: l.machine ?? null, no: l.no ?? null })), direct: net.direct?.count() ?? 0 }) };
    space.on('links', h.tell); return h;
  })(); held.set(address, p); return p;
}
async function drop(address) { const h = await held.get(address); held.delete(address); if (h) { h.net.close(); await h.space.close(); } }
line.onmessage = async ({ data: d }) => {
  if (typeof d?.open === 'string') (await hold(d.open))?.tell();
  if (typeof d?.again === 'string') { await drop(d.again); (await hold(d.again))?.tell(); } // it learned of a machine nearer than before
  if (typeof d?.forget === 'string') await drop(d.forget);
};
line.postMessage({ ready: true });
for (const r of (await spaces.all().catch(() => [])).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, MOST)) hold(r.address).then((h) => h?.tell()).catch((e) => console.warn(e));
