// Finds the other copies of a workspace: tabs of this browser, machines that hold it, and members' computers directly.
import { direct, holder, tabs } from './links.mjs'; import { meeting, MIRRORS, placesOf } from './meet.mjs';
export const wsOf = (url) => url.replace(/^http/, 'ws').replace(/\/+$/, '') + '/';
/** Machines that were taken out, by the name of the record that says where they are. */
const former = (space) => new Set([...space.people.values()].filter((p) => p.role === 'out' && p.machine).map((p) => '_canvas:home-' + p.pub.slice(0, 10)));
/** The machines that hold this canvas: written down in it, so everyone knows them. Not those of somebody who is no longer in it. */
export const homesOf = (space, gone = former(space)) => space.state.list('_canvas').filter((r) => r.id.startsWith('_canvas:home-') && Array.isArray(r.urls) && !gone.has(r.id) && space.inside(space.state.records.get(r.id).fields.get('urls')[0].e.by)).map((r) => ({ id: r.id, name: String(r.name ?? 'Machine').slice(0, 60), urls: r.urls.filter((u) => typeof u === 'string' && /^https?:\/\/[^\s/]+$/.test(u)).slice(0, 6) }));

/** In the extension a hidden page holds the connections, so they outlive the tab. The tab hears from it how they are. */
function mirror(space, near) {
  const line = new BroadcastChannel('space-keeper'), net = { homes: new Map(), count: 0, near, tell: (m) => line.postMessage(m), close() { line.close(); near.close(); } };
  line.onmessage = ({ data: d }) => { if (d?.ready) return line.postMessage({ open: space.address }); if (d?.address !== space.address) return; net.homes = new Map(d.homes.map((h) => [h.id, h])); net.count = d.direct; space.tell('links'); };
  line.postMessage({ open: space.address }); return net;
}

/** `here` is a machine this browser knows to be near: { id, url }. Machines are known by who they are, not by their address, so one that can be
 * reached in several ways is still reached once. */
export function connect(space, { here = null, network = true, secure = false, mirrors = MIRRORS } = {}) {
  const near = tabs(space), homes = new Map(), places = new Map(); let straight = null, stun = [];
  if (!network) return mirror(space, near);
  const fine = (u) => !secure || u.startsWith('https:') || /^http:\/\/(localhost|127\.)/.test(u); // a page that came over https may not call a plain address
  const look = () => {
    if (space.outside === 'left') { straight?.close(); straight = null; for (const l of [...homes.values(), ...places.values()]) l.close(); homes.clear(); places.clear(); return; } // whoever has gone listens no more
    const want = new Map(), gone = former(space), shut = new Set([...gone].flatMap((id) => space.state.records.get(id)?.fields.get('urls')?.[0].v ?? [])); if (here && !gone.has('_canvas:home-' + here.id)) want.set('_canvas:home-' + here.id, [here.url]);
    for (const h of [...homesOf(space, gone), ...(Array.isArray(space.link.hints.homes) ? [{ id: 'link', urls: space.link.hints.homes.filter((u) => typeof u === 'string' && /^https?:\/\/[^\s/]+$/.test(u) && !shut.has(u)) }] : [])]) { const urls = h.urls.filter(fine), now = want.get(h.id) ?? []; if (h.id === 'link' && [...want.values()].flat().some((u) => urls.includes(u))) continue; if (urls.length) want.set(h.id, [...new Set([...now, ...urls])]); }
    for (const [id, link] of homes) if (!want.has(id) || String(want.get(id)) !== String(link.urls)) { if (gone.has(id)) link.last(); else link.close(); homes.delete(id); }
    for (const [id, urls] of want) if (!homes.has(id) && homes.size < 6) homes.set(id, Object.assign(holder(space, urls.map(wsOf)), { urls }));
    const at = placesOf(space); for (const [u, l] of places) if (!at.includes(u)) { l.close(); places.delete(u); }
    stun = [...[...want.values()].flat().slice(0, 4).map((u) => { const x = new URL(u); return `stun:${x.hostname}:${x.port || (x.protocol === 'https:' ? 443 : 80)}`; }), ...(at.length ? mirrors : [])]; straight ??= direct(space, { stun: () => stun }); for (const u of at) if (!places.has(u)) places.set(u, meeting(space, u)); // first somebody who can call, then the places where one is called
  };
  look(); const offs = [space.on('change', (ids) => { if ([...ids].some((id) => id.startsWith('_canvas:home-') || id === '_canvas:meet')) look(); }), space.on('people', look)];
  return { homes, places, near, get direct() { return straight; }, get count() { return straight?.count() ?? 0; }, tell() {}, close() { offs.forEach((off) => off()); near.close(); straight?.close(); for (const l of [...homes.values(), ...places.values()]) l.close(); homes.clear(); places.clear(); } };
}
