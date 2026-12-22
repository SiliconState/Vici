/** Has a line that could not be opened end like any other. By the rules, its end follows the error. Node on Windows leaves that out: the line stays "about to open" for
 * ever, and whoever waits for its end to try again would wait for ever too. */
export function minded(ws) { ws.onerror = () => setTimeout(() => { const end = ws.onclose; if (ws.readyState !== 0 || !end) return; ws.onclose = null; end.call(ws); }, 50); return ws; }
