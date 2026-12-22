// Runs before anything is drawn, so that nobody sees the wrong look flash by. Whoever has not been here before is about to come in: the name then stands where
// stackhaus.xyz has its own (see front.mjs), and not yet in the corner of a canvas.
import { settle } from './look.mjs'; settle();
let been = null; try { been = localStorage.getItem('been'); } catch { /* then it looks like the first time, every time */ }
document.documentElement.classList.toggle('entering', !been);
