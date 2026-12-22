// What a new canvas begins with. All of it is ordinary pieces: ask for something else and they become it.
import backdrop from '../pieces/backdrop.html'; import bar from '../pieces/bar.html'; import board from '../pieces/board.html'; import cursors from '../pieces/cursors.html'; import people from '../pieces/people.html';
export const STARTERS = [backdrop, bar, board, cursors, people];
export const SHELL = {
  '_piece:backdrop': { name: 'Backdrop', code: backdrop, dock: 'back' }, '_piece:cursors': { name: 'Cursors', code: cursors, dock: 'over' },
  '_piece:people': { name: 'People', code: people, dock: 'top', w: 380, h: 38 }, '_piece:bar': { name: 'Bar', code: bar, dock: 'bottom', w: 660, h: 58 },
};
/** The first tool of somebody who has just come across this on the web: it says what one can do here, and is a tool itself. */
const HELLO = [['idea', 'Press this board, then say below what it should do differently', 'Such as: give every card a due date'], ['idea', 'Ask for a tool of your own', 'A list for dinner, a timer you all see, a small game'], ['idea', 'Invite somebody with the + at the top', 'They open a link, and you are both here'],
  ['next', 'Put a ready-made tool beside this one', 'Round button, Ready-made'], ['next', 'Open this canvas on another device too', 'The + at the top, “Another device of mine”'],
  ['doing', 'Drag this card to Done', 'It is kept in your browser as you do it'], ['done', 'Open a canvas of your own']];
/** And of whoever builds this: the board for building it. */
const TASKS = [['done', 'Canvas that can change itself'], ['done', 'Pieces run sealed: nothing gets out unless you say so'], ['done', 'Works with nobody else online'], ['done', 'Jobs that carry on after you leave'], ['done', 'Heavy work shared out between computers'], ['done', 'Pick the name'],
  ['doing', 'Use this board every day, and change it when it annoys us', 'Click it, then say what it should do differently'],
  ['next', 'Invite two people and build something together'], ['next', 'Leave a machine at home holding this canvas', 'Round button, Machines'], ['next', 'Try it between two different home networks', 'Copy a link with “It works in other places too” ticked'], ['next', 'Send a friend a link and see what they do with it', 'The + at the top'], ['next', 'Let a Raspberry Pi hold it'],
  ['idea', 'Send a whole canvas as one file'], ['idea', 'A name to sell it under']];
export const firstBoard = (guest = false) => ({ '_piece:board': { name: 'Board', code: board, x: 0, y: 0, w: 1020, h: 560 }, ...Object.fromEntries((guest ? HELLO : TASKS).map(([state, title, note], i) => [`task:first-${i}`, { title, state, rank: i * 1000, ...(note && { note }) }])) });
