// Tools made already, to use as they are or to start from. Each file begins with its name and size.
import board from '../pieces/board.html'; import decide from '../pieces/ready/decide.html'; import timer from '../pieces/ready/timer.html'; import duel from '../pieces/ready/duel.html'; import files from '../pieces/ready/files.html'; import jam from '../pieces/ready/jam.html'; import notes from '../pieces/ready/notes.html'; import studio from '../pieces/ready/studio.html'; import whiteboard from '../pieces/ready/whiteboard.html'; import zoom from '../pieces/ready/zoom.html';
const read = (text) => { const [all, name, w, h] = /^<!-- piece: ([^|]+) \| (\d+)x(\d+) -->\n/.exec(text); return { name, w: +w, h: +h, code: text.slice(all.length) }; };
export const READY = [{ name: 'Board', w: 1020, h: 560, code: board }, ...[whiteboard, notes, files, decide, timer, jam, duel, zoom, studio].map(read)];
export const FILES = read(files);
