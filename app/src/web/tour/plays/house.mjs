// An architect draws a house together with the two people who will live in it. Plan, model and costs are three tools over the same walls.
import COSTS from '../tools/costs.html'; import MODEL from '../tools/model.html'; import PLAN from '../tools/plan.html'; import { tool } from '../tools.mjs';
const v = (at, from, to, outer) => ({ dir: 'v', at, from: `wall:${from}`, to: `wall:${to}`, ...(outer && { outer }) }), h = (...a) => ({ ...v(...a), dir: 'h' }), o = (wall, by, at, w, kind) => ({ wall: `wall:${wall}`, by: `wall:${by}`, at, w, kind }), r = (name, kind, w, e, n, s) => ({ name, kind, w: `wall:${w}`, e: `wall:${e}`, n: `wall:${n}`, s: `wall:${s}` });
const records = {
  'wall:west': v(0, 'north', 'south', true), 'wall:east': v(14, 'north', 'south', true), 'wall:north': h(0, 'west', 'east', true), 'wall:south': h(9, 'west', 'east', true), 'wall:hall': h(3.9, 'west', 'east'), 'wall:bed': v(4.7, 'north', 'hall'), 'wall:bath': v(7.3, 'north', 'hall'), 'wall:kitchen': v(9.2, 'hall', 'south'),
  'opening:1': o('north', 'west', 1.2, 2.2, 'window'), 'opening:2': o('north', 'bed', 0.7, 1.1, 'high'), 'opening:3': o('north', 'bath', 1.6, 3, 'window'), 'opening:4': o('east', 'north', 1.1, 1.8, 'window'), 'opening:5': o('west', 'hall', 1.5, 2, 'window'), 'opening:6': o('south', 'west', 0.9, 3.6, 'glass'), 'opening:7': o('south', 'west', 5.1, 3.4, 'glass'), 'opening:8': o('south', 'kitchen', 0.9, 3, 'glass'),
  'opening:9': o('hall', 'bed', -0.5, 0.9, 'door'), 'opening:a': o('hall', 'bath', -0.5, 0.85, 'door'), 'opening:b': o('hall', 'bath', 0.5, 0.9, 'door'), 'opening:c': o('kitchen', 'hall', 1.1, 2.9, 'gap'), 'opening:d': o('east', 'south', -2.9, 1, 'door'),
  'room:bed': r('Bedroom', 'sleep', 'west', 'bed', 'north', 'hall'), 'room:bath': r('Bath', 'bath', 'bed', 'bath', 'north', 'hall'), 'room:study': r('Study', 'work', 'bath', 'east', 'north', 'hall'), 'room:living': r('Living', 'live', 'west', 'kitchen', 'hall', 'south'), 'room:kitchen': r('Kitchen', 'cook', 'kitchen', 'east', 'hall', 'south'), 'sun:main': { month: 6, hour: 15.5 },
};
const DAY = [4, 22], wall = (id) => `[data-wall="${id}"] .grab`, plan = tool(PLAN, 0, 0), costs = tool(COSTS, 0, 422), model = (...with_) => tool(MODEL, 554, 0, { w: 780, h: 620, phone: 390, with_ });
const BLUE = { scheme: 'dark', desk: '#0b3a6f', card: '#0d4482', wash: '#14539a', ink: '#eef6ff', muted: '#a8cbee', line: '#3a74b3', accent: '#ffffff', 'on-accent': '#0b3a6f' };
/** Somebody takes a wall by the plan and moves it, and the others see it. */
const move = async (s, who, id, to, ms) => { await s.hold(who, 'Plan', wall(id)); await s.pull(who, `wall:${id}`, 'at', to, ms); await s.let(who); };

export const house = {
  id: 'house', canvas: 'House by the lake', shape: 'wide', head: 'Pull a wall, and the light moves.', records, people: [{ name: 'Mara', color: '#c84a12' }, { name: 'Tom', color: '#0a66d0' }, { name: 'Lin', color: '#8a43d3' }],
  text: 'An architect draws a house with the two people who will live in it. Plan, model and costs are three tools that share the same walls. Move one anywhere, and it moves everywhere, for everyone.',
  yours: 'Pull a wall in the plan or in the model. Drag the model to walk around it, and send the sun round.',
  steps: [
    { say: 'Draw a house for two, with a study', says: 'Here is a plan for two, with a study in the quiet corner. Pull a wall to move it.', makes: [plan], secs: 12, leaves: { 'wall:bed': { at: 4.35 } },
      async then(s) { await s.rest(500); await move(s, 'Tom', 'bed', 5.4, 1100); await s.rest(250); await s.hold('Tom', 'Plan', wall('bed')); await s.pull('Tom', 'wall:bed', 'at', 4.35, 700); await s.let('Tom'); s.to('Tom', 'Plan', 'text', { nth: -2, dx: 40, dy: 30 }).catch(() => {}); } },
    { say: 'Show it in 3D', says: 'This is the same house as a model. Walls can be pulled in both.', makes: [model()], view: [['Plan', 'Model']], secs: 11, leaves: { 'wall:kitchen': { at: 10.1 } },
      async then(s) { await s.rest(700); await move(s, 'Lin', 'kitchen', 7.6, 1200); await s.rest(500); await s.hold('Lin', 'Plan', wall('kitchen')); await s.pull('Lin', 'wall:kitchen', 'at', 10.1, 1100); await s.let('Lin'); s.to('Lin', 0.5, 1.1).then(() => s.gone('Lin'), () => {}); } },
    { say: 'Let the sun move through it', about: 'Model', says: 'The light is that of the day and the hour you choose. Slide it along.', makes: [model('sun')], view: [['Plan', 'Model']], secs: 14, leaves: { 'sun:main': { month: 9, hour: 17.2 } },
      async then(s) { await s.rest(400); const part = (hour) => (hour - DAY[0]) / (DAY[1] - DAY[0]), ride = await s.knob('Mara', 'Model', '#hour input', part(15.5)), slide = (from, to, ms) => s.glide(ms, (k) => { const hour = from + (to - from) * k; ride(part(hour)); s.set('Mara', { 'sun:main': { hour: Math.round(hour * 20) / 20 } }, 'Moved the sun'); }); await slide(15.5, 6.5, 2200); await slide(6.5, 19.6, 3600); await s.set('Mara', { 'sun:main': { month: 9 } }); await s.rest(500); await slide(19.6, 17.2, 900); await s.let('Mara'); s.gone('Mara'); } },
    { say: 'What would it cost to build?', says: 'The costs are counted from the walls themselves, so they are right while you move them.', makes: [costs], view: [['Plan', 'Model', 'Costs']], secs: 13, leaves: { 'wall:south': { at: 9.6 } },
      async then(s) { const { narrow } = s.canvas; await s.rest(500); await move(s, 'Tom', 'south', 11.4, 1500); s.to('Tom', 'Costs', '#sum b', { dx: narrow ? 20 : 34, dy: narrow ? 14 : 44 }).catch(() => {}); /* to see what that would cost, and out of the way of the next hand */ await s.rest(700); await s.hold('Lin', 'Plan', wall('south')); await s.pull('Lin', 'wall:south', 'at', 9.6, 1400); await s.let('Lin'); s.gone('Lin'); s.gone('Tom'); } },
    { say: 'Make it all look like a blueprint', says: 'Everything on the canvas is a blueprint now.', look: BLUE, view: [['Plan', 'Model', 'Costs']], secs: 5 },
  ],
};
