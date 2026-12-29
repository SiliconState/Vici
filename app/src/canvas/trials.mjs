// One request owns both hidden copies from allocation through the queued
// write. Only a successfully installed frame passes to the running canvas.
import { Frame } from './frame.mjs';

export function trials(host) {
  const owned = new Set();
  function start(p) {
    const t = { ...p, problems: [], broken: false };
    owned.add(t); // even if starting the second frame or laying it out throws
    const frame = t.frame = new Frame(host, p, { trial: true, later: true });
    const poke = t.poke = new Frame(host, p, { trial: true, poke: true, later: true });
    frame.at = p.was ? null : { x: p.x, y: p.y, w: p.w, h: p.h };
    for (const f of [frame, poke]) {
      f.go(); host.stage.append(f.el); f.el.classList.add('trying'); host.lay(p, f);
    }
    host.instead(p.id); host.coming.set(p.id, frame);
    return t;
  }
  function ready(t) {
    t.poke.close();
    if (host.coming.get(t.id) !== t.frame) {
      // Another trial took its place; it missed changes while unregistered.
      t.frame.whole(); t.frame.behind = true; host.coming.set(t.id, t.frame);
    }
  }
  function release(t) {
    if (!owned.delete(t)) return;
    if (t.frame && host.coming.get(t.id) === t.frame) host.coming.delete(t.id);
    if (t.poke && !t.poke.dead) t.poke.close();
    if (t.frame && !t.frame.dead && host.frames.get(t.id) !== t.frame) t.frame.close();
  }
  function drop() {
    // A refresh can itself fail during layout. Release the entire batch first.
    const ids = [...owned].map((t) => t.id);
    for (const t of owned) release(t);
    for (const id of ids) host.due(id);
  }
  return { start, ready, release, drop };
}
