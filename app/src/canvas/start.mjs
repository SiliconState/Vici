// What a new canvas begins with. All of it is ordinary pieces: ask for something else and they become it.
import backdrop from '../pieces/backdrop.html'; import bar from '../pieces/bar.html'; import board from '../pieces/board.html'; import cursors from '../pieces/cursors.html'; import people from '../pieces/people.html';
export { board };
export const STARTERS = [backdrop, bar, board, cursors, people];
export const SHELL = {
  '_piece:backdrop': { name: 'Backdrop', code: backdrop, dock: 'back' }, '_piece:cursors': { name: 'Cursors', code: cursors, dock: 'over' },
  '_piece:people': { name: 'People', code: people, dock: 'top', align: 'end', w: 120, h: 44 }, '_piece:bar': { name: 'Bar', code: bar, dock: 'bottom', w: 660, h: 48 },
};
/** The first tool on somebody's very first canvas: it shows them around, and is a tool itself. `guide`: these cards are examples. They don't count as work, and one press clears them away. */
const HELLO = [['idea', 'Ask for a tool of your own', 'A list for dinner, a timer you all see, a small game'], ['idea', 'Press this board, then say below what it should do differently', 'Such as: give every card a due date'],
  ['next', 'Put a ready-made tool beside this one', 'Press the name at the top left'], ['next', 'Invite somebody, at the top right', 'They open a link, and you are both here'], ['next', 'Open this canvas on another device too', 'Invite, then “Another device of mine”'],
  ['doing', 'Drag this card to Done', 'It is kept as you do it'], ['done', 'Open a canvas of your own']];
export const firstBoard = () => ({ '_piece:board': { name: 'Board', code: board, x: 0, y: 0, w: 1020, h: 560 }, ...Object.fromEntries(HELLO.map(([state, title, note], i) => [`task:first-${i}`, { title, state, rank: i * 1000, guide: true, ...(note && { note }) }])) });
