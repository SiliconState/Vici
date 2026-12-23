// Three friends plan a weekend: one at a computer, one on the way with a phone, and both look at the same canvas.
import DAYS from '../tools/days.html'; import MINE from '../tools/mine.html'; import MONEY from '../tools/money.html'; import { tool } from '../tools.mjs';
const stop = (day, time, title, note) => ({ day, time, title, ...(note && { note }) }), days = tool(DAYS, 0, 0, { w: 570 }), money = tool(MONEY, 590, 0, { w: 330, h: 390 }), mine = tool(MINE, 590, 0, { w: 330, h: 390 });
const plan = { 'stop:1': stop('fri', '18:20', 'Land in Lisbon', 'Metro to the flat'), 'stop:2': stop('fri', '20:30', 'Dinner in Alfama', 'Table for three'), 'stop:3': stop('sat', '10:00', 'Tram 28', 'Before the queue'), 'stop:4': stop('sat', '13:00', 'Tile museum'), 'stop:5': stop('sat', '17:30', 'Sunset at Graça'), 'stop:6': stop('sun', '11:00', 'Pastéis de Belém'), 'stop:7': stop('sun', '15:40', 'Flight home') };

export const trip = {
  id: 'trip', canvas: 'Lisbon, three days', shape: 'pair', head: 'Two screens. One canvas.', people: [{ name: 'Ana', color: '#c22a68' }, { name: 'Ben', color: '#0a66d0' }, { name: 'Cem', color: '#2f7d3b' }], frames: [{ who: 'Ana' }, { who: 'Ben', kind: 'phone' }],
  text: 'Ana sits at her computer, Ben is out with his phone. Whatever one of them does is there for the other at once. And what Ben asks for himself alone stays with him.',
  yours: 'Drag something to another day, or write down what you paid, on either screen.',
  steps: [
    { say: 'Plan three days in Lisbon for the three of us', says: 'Three days, with room to breathe. Drag things to another day, or add your own.', makes: [days], secs: 10, leaves: { ...plan, 'stop:4': { ...plan['stop:4'], day: 'sun', time: '12:30' } },
      before: (s) => s.set('Ana', plan), async then(a, b) { b.look(['Days']); await a.rest(900); await a.to('Cem', 'Days', '[data-record="stop:4"]'); await a.press('Cem'); a.to('Cem', 'Days', '[data-day="sun"]', { ms: 900 }).catch(() => {}); await a.rest(820); await a.set('Cem', { 'stop:4': { day: 'sun', time: '12:30' } }); await a.rest(900); a.gone('Cem'); } },
    { on: 1, say: 'Keep track of who paid what', says: 'Write down what you paid. It works out who gives how much to whom.', makes: [money], secs: 15, leaves: { 'paid:1': { what: 'The flat', amount: 246, who: 'Ana' }, 'paid:2': { what: 'Dinner', amount: 74.4, who: 'Cem' }, 'paid:3': { what: 'Tram tickets', amount: 19.8, who: 'Ben' } },
      before: (a) => { if (!a.canvas.narrow) a.look(['Days', money]); }, async then(a, b) { await a.until(() => a.pieceOf('Money')); a.look(['Days', 'Money']); await a.rest(900); await a.set('Ana', { 'paid:1': { what: 'The flat', amount: 246, who: 'Ana' } }); await a.rest(900); await a.set('Cem', { 'paid:2': { what: 'Dinner', amount: 74.4, who: 'Cem' } }); await a.rest(900); await b.write('Money', '#what', 'Tram tickets'); await b.write('Money', '#much', '19.80'); await b.rest(350); b.say('Money', { at: 'form', send: true }); await a.rest(900); } },
    { on: 1, say: 'Just show me what I owe', about: 'Money', mine: true, says: 'Only on your screen: one number, and whom it goes to.', makes: [mine], secs: 12, leaves: { 'paid:4': { what: 'Pastéis', amount: 12.6, who: 'Ana' } }, own: true,
      async then(a) { await a.rest(1500); await a.write('Money', '#what', 'Pastéis'); await a.write('Money', '#much', '12.60'); await a.rest(350); a.say('Money', { at: 'form', send: true }); await a.rest(1300); } },
  ],
};
