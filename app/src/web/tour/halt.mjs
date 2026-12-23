/** The small box that stops something and lets it go on. What moves by itself has to have one. */
export function halt(el, run) {
  let held = false; const b = el('button', { type: 'button', className: 'halt', onclick: () => run(!held) });
  return Object.assign(b, { show(yes) { held = yes; b.classList.toggle('held', yes); b.title = b.ariaLabel = yes ? 'Go on' : 'Pause'; } });
}
