// Stands in the page itself, because everything it has to fetch can get lost in the same way: when a phone leaves the Wi-Fi, or a laptop has just woken up, what is on its way at that moment never arrives.
// Without its script a page is an empty one for ever, and without its styles an ugly one. So it begins again as soon as the network answers, and if that takes a while, it says so.
// build.mjs puts it into the pages, and sealed.mjs lets this very text run there and no other.
(() => {
  const n = history.state?.again ?? 0; let over = false, box = null;
  const say = () => {
    if (box || !document.body) return; box = document.createElement('div'); const p = document.createElement('p'), b = document.createElement('button'), root = document.documentElement; root.style.colorScheme = root.dataset.look ?? 'light dark'; // it has to look right without the styles too: they may be what is missing
    box.style.cssText = 'position:fixed;inset:0;display:grid;place-content:center;justify-items:center;gap:18px;padding:24px;text-align:center;font:15px/1.5 Geist,system-ui,sans-serif'; p.style.cssText = 'margin:0;text-wrap:balance'; b.style.cssText = 'font:inherit;color:inherit;background:none;height:auto;padding:7px 15px;border:1px solid color-mix(in srgb,currentColor 24%,transparent);border-radius:8px;cursor:pointer';
    p.textContent = `${document.title} did not load completely. It tries again by itself.`; b.textContent = 'Try now'; b.onclick = () => { history.replaceState(null, ''); location.reload(); }; box.append(p, b); document.body.replaceChildren(box);
  };
  const again = (wait, late = false) => setTimeout(() => fetch(location.pathname, { cache: 'no-store' }).then(() => { history.replaceState({ again: n + 1 }, ''); location.reload(); }, () => { if (late) say(); again(late ? 2000 : 700, true); }), wait);
  addEventListener('error', ({ target: t }) => { if (over || (t.localName !== 'script' && t.rel !== 'stylesheet')) return; over = true; if (n > 2) say(); again([300, 1000, 3000][n] ?? 30_000); }, true); // if it is not the network, it does not go round and round
  addEventListener('load', () => { if (!over && n) history.replaceState(null, ''); over = true; });
})();
