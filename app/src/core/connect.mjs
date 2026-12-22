// Finds the other copies of a workspace: tabs of this browser, machines that hold it, and members' computers directly.
import { direct, holder, tabs } from './links.mjs'; import { MEET, meeting, onDuty, placesOf, stunAt } from './meet.mjs';
export const wsOf = (url) => url.replace(/^http/, 'ws').replace(/\/+$/, '') + '/';
/** Machines that were taken out, by the name of the record that says where they are. */
const former = (space) => new Set([...space.people.values()].filter((p) => p.role === 'out' && p.machine).map((p) => '_canvas:home-' + p.pub.slice(0, 10)));
/** The machines that hold this canvas: written down in it, so everyone knows them. Not those of somebody who is no longer in it. */
/** Whether the machine that answers at an address may be used as the one we look for there. In another home a different one may have the
 * same address: one that we know as another is not taken for it. One that nobody knows is: it may stand in the place of the old one, and is
 * filled again. */
export const theOne = (space, id, is, others) => id === is || id === 'link' || (!others.has(is) && ![...space.people.values()].some((p) => p.machine && '_canvas:home-' + p.pub.slice(0, 10) === is));
export const homesOf = (space, gone = former(space)) => space.state.list('_canvas').filter((r) => r.id.startsWith('_canvas:home-') && Array.isArray(r.urls) && !gone.has(r.id) && space.inside(space.state.records.get(r.id).fields.get('urls')[0].e.by)).map((r) => ({ id: r.id, name: String(r.name ?? 'Machine').slice(0, 60), urls: r.urls.filter((u) => typeof u === 'string' && /^https?:\/\/[^\s/]+$/.test(u)).slice(0, 6) }));

/** Addresses that came with the link. Only a few: a stranger's link must not send this browser knocking at every door in the house. */
export const hinted = ({ homes }, shut = new Set()) => (Array.isArray(homes) ? homes.filter((u) => typeof u === 'string' && /^https?:\/\/[^\s/]+$/.test(u) && !shut.has(u)).slice(0, 6) : []);

/** In the extension a hidden page holds the connections, so they outlive the tab. The tab hears from it how they are. */
function mirror(space, near) {
  const line = new BroadcastChannel('space-keeper'), net = { homes: new Map(), count: 0, near, tell: (m) => line.postMessage(m), close() { line.close(); near.close(); } };
  line.onmessage = ({ data: d }) => { if (d?.ready) return line.postMessage({ open: space.address }); if (d?.address !== space.address) return; net.homes = new Map(d.homes.map((h) => [h.id, h])); net.count = d.direct; space.tell('links'); };
  line.postMessage({ open: space.address }); return net;
}

/** Whoever has gone, or only has a copy, calls nobody and listens to nobody. */
const apart = (space) => ['left', 'copy'].includes(space.outside);

/** What reaches further than machines whose address one knows: a line of one's own to everybody who is there, and the places to find them.
 * `urls`: machines known at the moment, which can tell the address one is seen from. */
export function outside(space, { Peer, urls = () => [] } = {}) {
  const places = new Map(), stun = () => [...urls().filter((u) => !/\/\/(localhost|127\.|\[::1\])/.test(u)).slice(0, 4).map(stunAt), ...placesOf(space).stun] /* this computer itself knows nothing of how it looks from outside */, lines = direct(space, { stun, ...(Peer && { Peer }) }); let over = false, clock = null; const born = Date.now(), near = space.link.hints.homes?.length > 0;
  const look = () => {
    if (over) return; if (near && !space.member && Date.now() - born < 1200) return soon(1300); // a machine at home answers sooner, if one is at home
    const off = !onDuty(space); if (off && places.size && lines.busy()) return soon(1000); // a call that began there is finished there
    const at = apart(space) || off ? [] : placesOf(space).at, was = !!space.waits; for (const [u, l] of places) if (!at.includes(u)) { places.delete(u); l.close(); }
    space.waits = at.length > 0; for (const u of at) if (!places.has(u)) places.set(u, meeting(space, u)); if (space.waits !== was) space.here();
  };
  const soon = (ms = 300) => { clock ??= setTimeout(() => { clock = null; look(); }, ms); clock.unref?.(); }, offs = [space.on('met', () => soon()), space.on('left', () => soon()), space.on('people', () => soon()), space.on('change', (ids) => { if (ids.has(MEET)) soon(); })];
  look(); return { lines, places, look, close() { over = true; clearTimeout(clock); offs.forEach((off) => off()); for (const l of places.values()) l.close(); places.clear(); lines.close(); } };
}

/** `here` is a machine this browser knows to be near: { id, url }. Machines are known by who they are, not by their address, so one that can be
 * reached in several ways is still reached once. */
export function connect(space, { here = null, network = true, secure = false, local = !secure } = {}) {
  const near = tabs(space), homes = new Map(); let far = null;
  if (!network) return mirror(space, near);
  const fine = (u) => !secure || u.startsWith('https:') || (local && /^http:\/\/(localhost|127\.)/.test(u)); // a page that came over https may not call a plain address, nor this computer unless somebody said so (`local`)
  const look = () => {
    if (apart(space)) { far?.close(); far = null; for (const l of homes.values()) l.close(); homes.clear(); return; }
    const want = new Map(), gone = former(space), shut = new Set([...gone].flatMap((id) => space.state.records.get(id)?.fields.get('urls')?.[0].v ?? [])); if (here && !gone.has('_canvas:home-' + here.id)) want.set('_canvas:home-' + here.id, [here.url]);
    for (const h of [...homesOf(space, gone), { id: 'link', urls: hinted(space.link.hints, shut) }]) { const urls = h.urls.filter(fine), now = want.get(h.id) ?? []; if (h.id === 'link' && [...want.values()].flat().some((u) => urls.includes(u))) continue; if (urls.length) want.set(h.id, [...new Set([...now, ...urls])]); }
    for (const [id, link] of homes) if (!want.has(id) || String(want.get(id)) !== String(link.urls)) { if (gone.has(id)) link.last(); else link.close(); homes.delete(id); }
    for (const [id, urls] of want) if (!homes.has(id) && homes.size < 6) homes.set(id, Object.assign(holder(space, urls.map(wsOf), { meant: (is) => theOne(space, id, '_canvas:home-' + is, homes) }), { urls }));
    far ??= outside(space, { urls: () => [...homes.values()].flatMap((l) => l.urls) });
  };
  look(); const offs = [space.on('change', (ids) => { if ([...ids].some((id) => id.startsWith('_canvas:home-'))) look(); }), space.on('people', look)];
  return { homes, near, get direct() { return far?.lines ?? null; }, get places() { return far?.places ?? new Map(); }, get count() { return far?.lines.count() ?? 0; }, tell() {}, /** Somebody has just added the machine on this very computer: it is called at once. */ beside(m) { here = m; local = true; look(); }, close() { offs.forEach((off) => off()); near.close(); far?.close(); for (const l of homes.values()) l.close(); homes.clear(); } };
}
