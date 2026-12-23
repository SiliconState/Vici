// An instrument for several people: each of them has a ring of it, and the wheel turns at the same place for all.
import ROUNDS from '../tools/rounds.html'; import { tool } from '../tools.mjs';
const ring = (at, name, sound, who, lanes) => ({ at, name, sound, who, ...(lanes && { lanes }) }), note = (r, step, lane = 0) => [`note:${r}-${step}-${lane}`, { ring: `ring:${r}`, step, lane }], some = (r, ...steps) => steps.map((s) => (Array.isArray(s) ? note(r, ...s) : note(r, s))), all = (...l) => Object.fromEntries(l.flat());
const drums = { 'ring:kick': ring(1, 'Kick', 'kick', 'Sol'), 'ring:snare': ring(2, 'Snare', 'snare', 'Rui'), 'ring:hat': ring(3, 'Hat', 'hat', 'Ada') }, beat = { kick: some('kick', 0, 4, 8, 12, 14), snare: some('snare', 4, 12, 15), hat: some('hat', 2, 6, 10, 14, 11) };
const bass = { 'ring:bass': ring(0, 'Bass', 'bass', 'Mio', 4) }, keys = { 'ring:keys': ring(4, 'Keys', 'keys', 'Mio', 5) }, line = some('bass', [0, 0], [3, 0], [6, 2], [8, 1], [11, 3], [14, 2]), tune = some('keys', [0, 4], [2, 2], [5, 3], [7, 1], [8, 4], [10, 0], [13, 2], [15, 3]);
const LATE = { scheme: 'dark', desk: '#1b1210', card: '#241815', wash: '#33231e', ink: '#f7ebe0', muted: '#c0a593', line: '#473028', accent: '#f2b26b', 'on-accent': '#241815' }, wheel = tool(ROUNDS, 0, 0, { phone: 400 });
/** Notes come one after another, by whoever's ring it is. */
const lay = async (s, who, notes, ms = 330) => { for (const [id, n] of notes) { s.set(who, { [id]: n }, 'Put a note down'); await s.rest(ms); } };

export const rounds = {
  id: 'rounds', canvas: 'Kitchen band', shape: 'beside turned', head: 'An instrument with room for everyone.', people: [{ name: 'Ada', color: '#c84a12' }, { name: 'Rui', color: '#0a66d0' }, { name: 'Sol', color: '#8a43d3' }, { name: 'Mio', color: '#0b7a75' }],
  text: 'Each ring belongs to somebody, and the wheel turns at the same place for all of them, on every computer. Nobody has to press start.',
  yours: 'Press Listen, then put down a few notes of your own.',
  steps: [
    { say: 'A drum machine as a wheel, one ring for each of us', says: 'Three rings, three people. Press a place on the wheel to put a note there.', makes: [wheel], secs: 14, leaves: { ...drums, ...all(beat.kick, beat.snare, beat.hat) }, before: (s) => s.set('Ada', drums), async then(s) { await s.rest(300); await Promise.all([lay(s, 'Sol', beat.kick, 420), lay(s, 'Rui', beat.snare, 700), lay(s, 'Ada', beat.hat, 480)]); await s.rest(1500); } },
    { say: 'Add a bass and a melody that can’t be out of tune', about: 'Rounds', says: 'Two new rings, for Mio. Whatever is played on them is in key.', makes: [wheel], secs: 14, leaves: { ...bass, ...keys, ...all(line, tune) }, async then(s) { await s.set('Mio', { ...bass, ...keys }); await s.rest(400); await Promise.all([lay(s, 'Mio', line, 420), lay(s, 'Mio', tune, 330)]); await s.rest(1800); } },
    { say: 'Slower, and warmer, like late at night', says: 'Slower now, and in the colours of a lamp.', look: LATE, leaves: { 'pace:main': { bpm: 78 } }, secs: 8, rest: 400, then: async (s) => { await s.pull('Rui', 'pace:main', 'bpm', 78, 1600); await s.rest(1500); } },
  ],
  records: { 'pace:main': { bpm: 108 } },
};
