// A file is let fall onto a canvas, and becomes a world. Falls that were seen, from the Meteoritical Society's list, by way of NASA's open data.
import CSV from '../data/meteorites.csv'; import GLOBE from '../tools/globe.html'; import HEAVIEST from '../tools/heaviest.html'; import { tool } from '../tools.mjs';
const NIGHT = { scheme: 'dark', desk: '#07080c', card: '#0c0e14', wash: '#1a1e29', ink: '#eef1f7', muted: '#8f97a8', line: '#232836', accent: '#eef1f7', 'on-accent': '#0c0e14' }, file = () => new File([CSV], 'meteorites.csv', { type: 'text/csv' });
const earth = (...with_) => tool(GLOBE, 0, 0, { phone: 400, with_ }), list = tool(HEAVIEST, 724, 0), SPOT = { x: -344, y: 0, w: 320, h: 300 };

export const globe = {
  id: 'globe', canvas: 'Falling stars', shape: 'wide', head: 'Drop a file. Get a world.', people: [{ name: 'Vera', color: '#0a66d0' }, { name: 'Emil', color: '#c84a12' }], records: { '_theme:main': NIGHT },
  text: 'A spreadsheet with a thousand rows, dropped onto the canvas. One sentence makes a globe of it, the next lets three centuries go by. The rows are real: each is a stone that fell while somebody was watching.',
  yours: 'Turn the globe, drag through the years, or press one of the ten. A spreadsheet of your own works as well.',
  ready: (from, s) => (from ? s.file(file(), SPOT) : null),
  steps: [
    { say: 'Show these on a globe', says: 'Every dot is a stone that somebody saw falling. Drag the globe to turn it.', makes: [earth()], view: [['Files', 'Globe']], secs: 12, before: (s) => s.drop('Vera', file(), SPOT), then: (s) => s.rest(3500) },
    { say: 'Let them fall, year by year', about: 'Globe', says: 'Press Play, or drag through the years.', makes: [earth('years')], view: [['Files', 'Globe']], secs: 17, async then(s) { await s.rest(500); await s.click('Vera', 'Globe', '#years button'); s.to('Vera', 0.9, 0.9).then(() => s.gone('Vera'), () => {}); await s.rest(9600); } },
    { say: 'List the ten heaviest beside it', says: 'Press one, and the globe turns to where it fell.', makes: [list], view: [['Files', 'Heaviest', 'Globe']], secs: 15, leaves: { 'globe:main': { look: 'Allende' } }, async then(s) {
      const { narrow } = s.canvas; await s.rest(700); for (const [who, nth] of narrow ? [['Emil', 2]] : [['Emil', 0], ['Vera', 7], ['Emil', 2]]) { await s.click(who, 'Heaviest', 'li button', { nth, dx: -40 }); await s.rest(narrow ? 500 : 2100); } s.gone('Emil'); s.gone('Vera'); if (narrow) { s.look(['Globe']); await s.rest(4000); } } }, // there one sees either the list or the globe
  ],
};
