// The page inside the browser without a window (power.mjs): it has the sealed frames in which this machine works for others, and its ends
// of the lines to people in other places.
import { Engine } from '../canvas/crew.mjs'; import { End } from './lines.mjs'; import { pack, unpack } from '../core/crew.mjs';
const all = new Map(), line = new WebSocket(`ws://${location.host}/${location.hash.slice(1)}`), say = (x) => line.send(pack(x));
line.onclose = () => close(); // the program that started this browser is gone, however that happened
line.onmessage = ({ data }) => {
  const { e, what, x } = unpack(data), it = all.get(e);
  if (what === 'work') { if (it) it.load(x); else all.set(e, new Engine({ frameUrl: 'frame.html', boxed: true }, x)); }
  if (what === 'share') it?.share(x);
  if (what === 'line') all.set(e, new End(x, (m) => say({ e, ...m }))); if (what === 'step') it?.run(x);
  if (what === 'do') it?.run(x.tasks).then((r) => say({ e, ...r, b: x.b }), (w) => say({ e, b: x.b, wrong: w.message }));
  if (what === 'idle') it?.idle(); if (what === 'stop') { it?.stop(); all.delete(e); }
};
