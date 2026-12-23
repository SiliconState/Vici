// A racing game, seen from two of its four seats at once. The road is changed under the wheels while the race goes on.
import RACE from '../tools/race.html'; import { tool } from '../tools.mjs';
const people = [{ name: 'Ida', color: '#d9541e' }, { name: 'Zoe', color: '#0a66d0' }, { name: 'Kai', color: '#8a43d3' }, { name: 'Noor', color: '#2f7d3b' }], game = (...with_) => tool(RACE, 0, 0, { phone: 380, with_ });

export const race = {
  id: 'race', canvas: 'Friday night', shape: 'pair', head: 'Change the rules while you play.', people, frames: [{ who: 'Ida' }, { who: 'Zoe' }], records: Object.fromEntries(people.map(({ name, color }, i) => [`driver:${i + 1}`, { name, color, ...(name === 'Zoe' && { best: 36.4 }) }])),
  text: 'A racing game out of one sentence, seen from two of its four seats. Want the sea and a sunset? Want rain? Say so, and the road changes under your wheels while the race goes on. Whoever isn’t steering is driven by the computer.',
  yours: 'Click into either picture and steer with the arrow keys. On a phone, hold the left or the right side.',
  steps: [
    { say: 'Build us a little racing game in pixel art', says: 'Four cars and one road. Take the wheel with the arrow keys. Until then your car drives itself.', makes: [game('day')], secs: 13, then: (s) => s.rest(6500) },
    { say: 'Take it to the sea, with hills and a sunset', about: 'Race', says: 'The road runs along the sea now, up and down, and the sun is setting.', makes: [game('dusk', 'hills')], secs: 15, then: (s) => s.rest(8500) },
    { on: 1, say: 'Now by night, in the rain. And make it slippery', about: 'Race', says: 'It is dark and wet. Go easy in the bends.', makes: [game('night', 'hills', 'rain')], secs: 15, rest: 0, then: (s) => s.rest(9000) },
  ],
};
