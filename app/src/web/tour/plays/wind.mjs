// A wind tunnel that people draw in. In the end somebody opens the code of it, in the real window for that, and changes a number.
import WIND from '../tools/wind.html'; import { tool } from '../tools.mjs';
const tunnel = (...with_) => tool(WIND, 0, 0, { phone: 280, with_ }), WAS = 'const WIND = 0.1; ', NOW = 'const WIND = 0.17;';
/** A line with so many points in it, each as far from the next as the others. */
const even = (corners, n = 90) => { const all = [...corners, corners[0]], long = all.slice(1).map(([x, y], i) => Math.hypot(x - all[i][0], y - all[i][1])), sum = long.reduce((a, b) => a + b); return Array.from({ length: n }, (_, k) => { let d = (k / (n - 1)) * sum, i = 0; while (i < long.length - 1 && d > long[i]) d -= long[i++]; const t = Math.min(1, d / long[i]); return [0, 1].map((c) => Math.round((all[i][c] + (all[i + 1][c] - all[i][c]) * t) * 1000) / 1000); }); };
const VAN = even([[0, 0.96], [0, 0.52], [0.09, 0.42], [0.2, 0.06], [0.28, 0], [0.97, 0], [1, 0.05], [1, 1], [0.03, 1]].map(([x, y]) => [0.2 + x * 0.15, 0.115 + y * 0.085]));
const half = (side) => Array.from({ length: 24 }, (_, i) => { const x = (i / 23) ** 1.6; return [0.17 + x * 0.3, 0.41 + side * 0.0425 * (2.969 * Math.sqrt(x) - 1.26 * x - 3.516 * x ** 2 + 2.843 * x ** 3 - 1.036 * x ** 4)]; }), DROP = even([...half(-1), ...half(1).reverse()], 110);
const draw = async (s, who, id, line, ms) => { await s.trace(who, 'Wind', line, ms, (part) => s.hear(who, 'Wind', 'line', part)); await s.set(who, { [`shape:${id}`]: { points: line } }, 'Drew a shape'); };

export const wind = {
  id: 'wind', canvas: 'Wind tunnel', shape: 'wide', head: 'Look inside. Change a line.', people: [{ name: 'Juno', color: '#0a66d0' }, { name: 'Pau', color: '#c84a12' }],
  text: 'Air, reckoned cell by cell in your browser. And no tool is a closed box: each opens with one press, and what you change in its code runs while you type. Save it, and the others have it too.',
  yours: 'Draw something of your own into the wind, or change another number in the code.',
  steps: [
    { say: 'A wind tunnel we can draw in', says: 'Draw a shape, and the air goes around it. Where it whirls, it turns blue or orange.', makes: [tunnel()], secs: 17, leaves: { 'shape:van': { points: VAN }, 'shape:drop': { points: DROP } }, async then(s) { await s.rest(700); await draw(s, 'Juno', 'van', VAN, 1900); s.to('Juno', 0.1, 0.9).then(() => s.gone('Juno'), () => {}); await draw(s, 'Pau', 'drop', DROP, 2100); s.to('Pau', 0.9, 1.1).then(() => s.gone('Pau'), () => {}); await s.rest(4200); } },
    { say: 'Show how hard it pulls at each of them', about: 'Wind', says: 'The number is the drag. The drop is as tall as the van, and the wind has less hold on it.', makes: [tunnel('pull')], secs: 9, then: (s) => s.rest(4200) },
    { say: 'Open the code, and turn up the wind', secs: 15, leaves: { '_piece:wind': { code: tunnel('pull').code.replace(WAS, NOW) } }, async then(s) {
      await s.code('Wind'); await s.rest(900); await s.rewrite(WAS, NOW); await s.rest(2600); const at = s.whereIs('.code footer .primary'); if (at) { await s.to('Juno', ...at); await s.press('Juno'); } await s.save(); await s.rest(2200); s.gone('Juno'); } },
  ],
};
