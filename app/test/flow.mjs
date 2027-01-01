// The way in, and the look: from the main site to a canvas as if the two were one, and nothing on the way that flashes, is lost, or lies on top of something else.
import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { check, done } from './check.mjs'; import { chrome, sleep, until } from './chrome.mjs'; import { NAME, flagsFor, host, house } from './web-host.mjs'; import { visit } from './visit.mjs';
const only = process.argv.slice(2), sections = {}, web = await host({ kind: 'vercel' }), flags = flagsFor([`MAP vici.${NAME} 127.0.0.1`]), size = { size: [1280, 800], width: 1280, height: 800 };
/** Somebody who comes from the web, with whatever stands behind the address. */
const from = (name, more, o = {}) => visit(name, { url: web.url + more, quick: false, flags, ...size, ...o });
const asked = (p) => until('asked for a name', () => p.run(() => !!document.querySelector('#welcome input'))), enter = async (p, name, n = 5) => { await p.run((v) => { document.querySelector('#welcome input').value = v; document.querySelector('#welcome form').requestSubmit(); }, name); await until('the canvas runs', () => p.run((n) => globalThis.app?.canvas.frames.size >= n, n), 20_000); await until('the way in is gone', () => p.run(() => !document.querySelector('#welcome'))); };
const again = async (p, more) => { await p.send('Page.navigate', { url: 'about:blank' }); await sleep(100); await p.send('Page.navigate', { url: web.url + more }); await until('back on the canvas', () => p.run(() => globalThis.app?.canvas.frames.size >= 4 && !document.querySelector('#welcome')), 20_000); }, bar = (p) => p.inside('Bar', () => document.querySelector('textarea').value);
/** Every colour the page was ever painted in, from its first moment on. */
const colours = () => { globalThis.painted = []; const look = () => { const d = document.documentElement, v = getComputedStyle(d).getPropertyValue('--desk').trim(); if (v && painted.at(-1) !== v) painted.push(v); requestAnimationFrame(look); }; requestAnimationFrame(look); };

sections.front = async () => {
  const x = await from('front', '', { width: 390, height: 844 }), { p } = x, drawn = () => p.run(() => { const f = document.querySelector('.scene .floor'), r = f.getBoundingClientRect(); return { things: [...f.querySelectorAll('.thing')].filter((t) => getComputedStyle(t).opacity > .9).map((t) => t.querySelector('b').textContent), ticked: f.querySelectorAll('.done').length, top: r.top, typed: f.querySelector('q').textContent }; });
  await check('on a phone the drawing shows something from the first moment, and is played once the line somebody types in is in sight', async () => {
    await asked(p); const at = await drawn(); assert(at.top < 700, `${at.top}`); assert.deepEqual([at.things, at.ticked, at.typed], [['Tonight’s dinner', 'Oven'], 1, '']); await sleep(3600); assert.deepEqual((await drawn()).things, ['Tonight’s dinner', 'Oven'], 'nobody is shown an empty sheet');
    await p.run(() => document.querySelector('.scene .ask').scrollIntoView({ block: 'end' })); await until('somebody types', async () => (await drawn()).typed.length > 3); assert.deepEqual((await drawn()).things, []); await until('and it appears', async () => (await drawn()).things[0] === 'Tonight’s dinner');
  });
  await check('the program for a computer is not what a phone is offered first', async () => { const link = () => p.run(() => { const e = document.querySelector('#welcome nav .get'); return [!!e, !!e?.getClientRects().length]; }); assert.deepEqual(await link(), [true, false]); await p.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 844, deviceScaleFactor: 1, mobile: false }); await until('it is on a computer', async () => (await link())[1]); });
  await x.end();
};
/** Addresses that lead nowhere: a link that lost a piece on its way, and what stands in the address bar while a canvas is open, which many take for a link. */
sections.lost = async () => {
  const cut = '#' + 'Ab3_-xYz'.repeat(12), only_ = '#Ab3_-xYz9Kk2', head = (x) => x.p.run(() => document.querySelector('#welcome h1').textContent), lede = (x) => x.p.run(() => document.querySelector('#welcome .lede').textContent), notes = (x) => x.p.run(() => document.querySelector('#cards').innerText), mine = (x) => x.p.run(() => app.sheet.spaces.all().then((l) => l.length));
  await check('whoever comes with a part of a link, or with an address that was copied from the address bar, reads what is wrong before they begin', async () => {
    const [a, b, c] = await Promise.all([from('lost-part', cut + '~eyJuYW1'), from('lost-bar', only_), from('lost-half', cut + '%7')]); for (const x of [a, b, c]) await asked(x.p); assert.equal(await head(a), 'This link is not whole.'); assert.equal(await head(c), 'This link is not whole.'); assert.match(await lede(a), /Ask whoever sent it to send it once more\. Or begin a canvas of your own/); assert.equal(await head(b), 'This is not an invitation yet.'); assert.match(await lede(b), /presses “Invite someone”/); await a.shot('lost-part'); await b.shot('lost-bar');
    await enter(a.p, 'Ana'); await sleep(300); assert(!/not whole/.test(await notes(a)), 'and not once more on the canvas they begin'); assert.equal(await mine(a), 1); await Promise.all([a, b, c].map((x) => x.end()));
  }, 40_000);
  await check('a link of which only what comes after the key is missing still leads in', async () => { const x = await from('lost-hints', '#' + 'A'.repeat(128)); await asked(x.p); assert.equal(await head(x), 'You are invited to a canvas.'); await x.end(); });
  const x = await from('lost-known', ''), { p } = x; await asked(p); await enter(p, 'Ana'); const at = await p.run(() => location.hash);
  await check('whoever has canvases already gets the one they had open last, and not a new one each time', async () => { for (const [h, says] of [[cut + '~eyJ', /That link is not whole.+you had open last/s], [only_, /That canvas is not in this browser.+you had open last/s]]) { await again(p, h); assert.equal(await p.run(() => location.hash), at); assert.match(await notes(x), says); assert.equal(await mine(x), 1); } await x.shot('lost-known'); });
  await check('in a page that is open already, such an address changes nothing: the canvas stays as it is', async () => { await p.run((h) => { document.querySelector('#cards').replaceChildren(); globalThis.same = true; location.hash = h; }, cut); await until('it is said', async () => /not whole/.test(await notes(x))); await sleep(300); assert.deepEqual(await p.run(() => [globalThis.same, location.hash]), [true, at]); assert(!/open last/.test(await notes(x))); });
  await check('what other sites and programs hang behind an address is no link, and nothing is said of it', async () => { for (const h of ['#_=_', '#examples', '#tool=no-such-tool', '#access_token=abcdefghijklmnop&state=1']) { await again(p, h); assert.equal(await notes(x), '', h); assert.equal(await p.run(() => location.hash), at); } });
  await x.end();
};
sections.look = async () => {
  const x = await from('look', '?theme=dark', { before: colours }), { p } = x;
  await check('the look of the page that led here comes along, from the first moment on, and leaves no trace in the address', async () => {
    await asked(p); await sleep(200); assert.deepEqual(await p.run(() => painted), ['#111113']); await enter(p, 'Ana'); assert.deepEqual(await p.run(() => painted), ['#111113']); assert.equal(await p.inside('Board', () => getComputedStyle(document.documentElement).backgroundColor), 'rgb(25, 25, 29)'); assert.equal(await p.run(() => location.search), '');
  });
  const press = (text) => p.run((t) => { app.sheet.toggle(true); [...document.querySelectorAll('#sheet [data-part=look] button')].find((b) => b.textContent === t).click(); app.sheet.toggle(false); }, text), now = () => p.run(() => document.documentElement.dataset.look);
  await check('what somebody chooses here counts for more, holds at once in every tool, and is there when they come back', async () => {
    await press('Light'); assert.equal(await now(), 'light'); await until('the tools too', () => p.inside('Board', () => getComputedStyle(document.documentElement).backgroundColor === 'rgb(255, 255, 255)')); await again(p, '?theme=dark'); assert.equal(await now(), 'light');
    await press('As this device'); await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }); await until('as the device', async () => (await now()) === 'dark'); await until('the tools too', () => p.inside('Board', () => getComputedStyle(document.documentElement).backgroundColor === 'rgb(25, 25, 29)'));
  });
  await check('two tabs of one browser never look different', async () => {
    const q = await x.c.open(web.url, size), other = () => q.run(() => document.documentElement.dataset.look); await until('the second tab', () => q.run(() => globalThis.app?.canvas.frames.size >= 4), 20_000); const was = await other(), next = was === 'dark' ? 'Light' : 'Dark';
    await press(next); await until('the other one too', async () => (await other()) === next.toLowerCase()); await until('and its tools', () => q.run((dark) => app.canvas.theme.scheme === dark, next.toLowerCase())); await q.close();
  });
  await x.end();
};
sections.wish = async () => {
  const wish = 'A packing list we can all tick off', x = await from('wish', '#make=' + encodeURIComponent(wish)), { p } = x;
  await check('what somebody asked for on the way here stands in the bar: nothing is made before they press, and nobody else is told', async () => {
    await asked(p); assert((await p.run(() => document.querySelector('#welcome .lede').textContent)).startsWith(`“${wish}” is waiting for you`)); await enter(p, 'Ana'); await until('it stands there', async () => (await bar(p)) === wish); await until('ready to go on typing', () => p.inside('Bar', () => document.activeElement?.tagName === 'TEXTAREA'));
    assert.equal(await p.run(() => app.canvas.works.length), 0); assert(!web.asked.some((u) => /packing|make=/.test(u)), 'the web host heard of it'); assert(!/make=/.test(await p.run(() => location.href)));
  });
  await check('it does not push away what stood there unsent, and does not come twice', async () => {
    const second = 'A timer ' + 'x'.repeat(1386) + '🎯';
    for (let i = 0; i < 2; i++) {
      await again(p, '#make=' + encodeURIComponent(second));
      assert.equal(await until('separate request', () => p.run(() => document.querySelector('.card.ask textarea')?.value)), second);
      assert.equal(await bar(p), wish); assert.equal(await p.run(() => app.canvas.works.length), 0);
    }
    await again(p, ''); assert.equal(await bar(p), wish);
  });
  await check('where there is no bar to put it in, it stands in a box of its own', async () => {
    await p.run(() => app.space.set({ '_piece:bar': { $gone: true } })); await again(p, '#make=' + encodeURIComponent(wish)); assert.equal(await until('the box', () => p.run(() => document.querySelector('.card.ask textarea')?.value)), wish); assert.equal(await p.run(() => app.canvas.works.length), 0); await p.run(() => { app.canvas.box.close(); return app.space.set({ '_piece:bar': { $gone: false } }); }); await until('the bar is back', () => p.run(() => !!app.canvas.bar));
  });
  await check('nonsense behind the address does no harm', async () => {
    for (const more of ['#make=%', '#make=', '#tool=nothing', '#tool=%E0%A4%A']) {
      await again(p, more); assert.equal(await bar(p), wish);
      // The bar can be ready before the last tool. Notices come after that.
      await p.run(() => app.canvas.settled().then(() => true));
      assert.equal(await p.run(() => document.querySelector('#cards').innerText), more === '#make=%' ? 'That request link is incomplete. Paste the full request instead.' : '');
    }
  });
  await x.end();
};
sections.tool = async () => {
  const x = await from('tool', '#tool=whiteboard'), { p } = x, tools = () => p.run(() => app.canvas.pieces().filter((q) => !q.dock).map((q) => q.name).sort());
  await check('whoever comes for one tool finds that one, and nothing they have to clear away', async () => { await asked(p); await enter(p, 'Ana'); assert.deepEqual(await tools(), ['Whiteboard']); });
  await check('in a canvas that is there already it is offered, and only a press puts it there', async () => {
    for (const link of ['#tool=deep-zoom', '#tool=Deep%20zoom']) {
      await again(p, link); await until('offered', () => p.run(() => document.querySelector('#cards').innerText.includes('Deep zoom: put one on this canvas?')));
      assert.deepEqual(await tools(), ['Whiteboard']);
    }
    await p.run(() => [...document.querySelectorAll('#cards button')].find((b) => b.textContent === 'Put it here').click()); await until('it is there', async () => (await tools()).join() === 'Deep zoom,Whiteboard');
  });
  await x.end();
};
sections.house = async () => {
  const to = `https://vici.${NAME}:${new URL(web.url).port}/?theme=light#tool=notes`, main = await house(`<!doctype html><title>House</title><a id="go" href="${to}">Vici</a><script type="speculationrules">${JSON.stringify({ prerender: [{ urls: [to], eagerness: 'immediate' }] })}</script><script>onmessage = null; setTimeout(() => document.querySelector('#go').click(), 1800)</script>`), c = await chrome({ ...size, flags });
  const go = async (meanwhile = () => {}) => { const from = web.asked.length; await c.send('Target.createTarget', { url: main.url }); await sleep(1100); await meanwhile(); const id = await until('the canvas page', async () => (await c.targets()).find((t) => t.type === 'page' && t.url.startsWith(to.split('?')[0]) && !seen.has(t.targetId))?.targetId); seen.add(id); const p = await c.attach(id); await until('they have pressed', async () => (await started(p)) > 0, 5000).catch(() => {}); const pressed = await p.run(() => performance.timeOrigin + performance.getEntriesByType('navigation')[0].activationStart); return { before: web.asked.slice(from).filter((_, i) => web.times[from + i] < pressed && web.hosts[from + i] === new URL(to).host), p }; /* the other sections have their pages from the same place */ }, seen = new Set(), started = (p) => p.run(() => Math.round(performance.getEntriesByType('navigation')[0].activationStart));
  await check('the main site can have the page made ready: it is there the moment the link is pressed', async () => { const { before, p } = await go(); assert(before.includes('/canvas.js'), before.join(' ')); assert((await started(p)) > 500, 'it was not made ready'); await asked(p); await until('the cursor is in the name', () => p.run(() => document.activeElement?.tagName === 'INPUT')); await enter(p, 'Ana'); assert.deepEqual(await p.run(() => app.canvas.pieces().filter((q) => !q.dock).map((q) => q.name)), ['Notes']); await until('all of it runs, so that nothing it still asks for is taken for the next page’s', () => p.run(() => app.canvas.frames.size >= 5 && !app.canvas.coming.size && [...app.canvas.frames.values()].every((f) => f.seen))); await p.run(() => navigator.serviceWorker.ready.then(() => null)); /* that fetches all there is, for the day without a network */ });
  await check('and for somebody who has a canvas, that canvas is not opened before they press', async () => { const { before, p } = await go(); assert(before.includes('/canvas.js') || before.length < 3, before.join(' ')); assert(!before.some((u) => u.startsWith('/frame')), `the canvas was opened for nobody: ${before.join(' ')}`); assert((await started(p)) > 500, 'it was not made ready'); await until('it runs', () => p.run(() => globalThis.app?.canvas.frames.size >= 5)); });
  await check('nor does one come back that was deleted while the page was being made ready', async () => {
    const id = (await c.targets()).find((t) => t.type === 'page' && t.url.startsWith(to.split('?')[0]))?.targetId, other = await c.attach(id), gone = await other.run(() => app.address), { p } = await go(() => other.run(() => app.sheet.spaces.remove(app.address)));
    assert((await started(p)) > 500, 'it was not made ready'); await until('it runs', () => p.run(() => globalThis.app?.canvas.frames.size >= 4)); assert.notEqual(await p.run(() => app.address), gone); assert(!(await p.run(async () => (await app.sheet.spaces.all()).map((s) => s.address))).includes(gone), 'it is on the list again');
  }, 20_000);
  await c.kill(); await main.stop();
};
sections.former = async () => {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), old = (file) => { try { const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 5e7, stdio: ['ignore', 'pipe', 'ignore'] }), first = git('log', '--reverse', '--format=%h', '--', file).split('\n')[0]; return first && git('show', `${first}:./${file}`); } catch { return null; } }, bar = old('src/pieces/bar.html'), board = old('src/pieces/board.html');
  if (!bar) return console.log('  left out: there is no history here to take an old tool from');
  const x = await visit('former', size), { p } = x;
  await check('a canvas from before shows our own tools as they are today, and a tool that somebody changed as they changed it', async () => {
    await until('the machine at home is in', () => p.run(() => [...app.space.people.values()].some((q) => q.machine))); const n = await p.run(() => app.space.history.log.size); await p.run((bar, board) => app.space.set({ '_piece:bar': { code: bar }, '_piece:board': { code: board.replace('</style>', '/* ours */</style>') } }), bar, board);
    await until('the plain one, as it is today', () => p.inside('Bar', () => !!document.querySelector('#who'))); assert.deepEqual(await p.run((bar) => [app.space.state.get('_piece:bar').code === bar, app.canvas.pieces().find((q) => q.name === 'Bar').code === bar], bar), [true, false], 'it is kept as it was'); await until('the changed one', () => p.run(() => app.canvas.pieces().find((q) => q.name === 'Board').code.includes('/* ours */'))); assert.equal(await p.run(() => app.space.history.log.size), n + 1, 'nothing is written for it');
  });
  await x.end();
};
sections.phone = async () => {
  const x = await visit('phone', { size: [390, 780], width: 390, height: 780 }), { p } = x, turn = async (width, height) => { await p.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 1000 }); await until('it is laid out', () => p.run((w) => innerWidth === w && app.canvas.clear[1] <= innerHeight, width)); await sleep(150); };
  const where = (sel) => p.run((sel) => { const e = document.querySelector(sel), r = e?.getBoundingClientRect(); return r && r.width ? { x: r.left, y: r.top, r: r.right, b: r.bottom } : null; }, sel), whole = (r, w, h) => !!r && r.x >= 0 && r.y >= 0 && r.r <= w && r.b <= h, over = (a, b) => a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b, scroll = (y) => p.run(async (y) => { document.querySelector('#stage').scrollTop = y; await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); }, y), tool = (id) => p.run((id) => { const r = app.canvas.frames.get(id)?.el.getBoundingClientRect(); return r && { x: r.left, y: r.top, r: r.right, b: r.bottom }; }, id);
  const hand = (text) => p.run((t) => [...document.querySelectorAll('.tab button')].find((b) => b.textContent === t).click(), text);
  await p.run(() => app.space.set(Object.fromEntries([1, 2, 3].map((i) => [`_piece:t${i}`, { name: `Tool ${i}`, code: `<h2>Tool ${i}</h2><button>Go</button>`, x: 0, y: i * 700, w: 300, h: 420 }])))); await until('they run', () => p.run(() => [1, 2, 3].every((i) => app.canvas.frames.get(`_piece:t${i}`)?.seen)));
  await check('the handle over a tool goes along when one scrolls, and lies on nothing else', async () => {
    await p.run(() => app.canvas.focus('_piece:board')); await scroll(0); const seen = []; assert(await where('.tab'), 'there is none');
    for (let y = 0; y <= 700; y += 35) { await scroll(y); const [tab, at, home] = [await where('.tab'), await tool('_piece:board'), await where('#home')]; seen.push(!!tab); if (tab) { assert(Math.abs(at.y - tab.b) < 9, `it stands ${Math.round(at.y - tab.b)} away from its tool, scrolled by ${y}`); assert(!over(tab, home), `it lies under the name, scrolled by ${y}`); } }
    assert(seen.includes(false), 'it never went'); await scroll(0); assert(await where('.tab'), 'it did not come back');
  });
  await check('its menu, and the box to write in, are whole on the smallest screen', async () => {
    await turn(320, 568); await p.run(() => app.canvas.focus('_piece:t2')); for (const at of ['start', 'center', 'end']) { await p.run((at) => app.canvas.frames.get('_piece:t2').el.scrollIntoView({ block: at }), at); await sleep(80); if (!(await where('.tab'))) continue; await hand('⋯'); const m = await where('.menu'); assert(whole(m, 320, 568), JSON.stringify([at, m])); await p.run(() => app.canvas.shut()); await hand('Change'); const b = await where('.card.ask'); assert(whole(b, 320, 568), JSON.stringify([at, b])); await p.run(() => app.canvas.box.close()); }
    await turn(390, 780);
  });
  await check('a long tool name leaves the audience and Change beside it on a small phone', async () => {
    await turn(320, 568);
    try {
      const name = 'Planning board for the rest of the year';
      await p.run((name) => app.space.set({ '_piece:t2': { name } }), name); await x.aim(name);
      assert(await p.inside('Bar', () => {
        const bottom = (s) => document.querySelector(s).getBoundingClientRect().bottom;
        return bottom('#about') === bottom('#who') && bottom('form .primary') <= bottom('#about');
      }));
      await turn(550, 740);
      assert(await p.inside('Bar', () => document.querySelector('textarea').offsetWidth >= 160));
      await turn(320, 568);
      await p.inside('Bar', () => {
        const text = document.querySelector('textarea'); text.value = 'Only mine'; text.dispatchEvent(new Event('input'));
        document.querySelector('#who input').click();
      });
      await p.inside('Bar', () => document.querySelector('#about button').click());
      await until('× clears the target', () => p.run(() => app.canvas.aim === null));
      assert(await p.inside('Bar', () => document.querySelector('#about').hidden && !document.querySelector('#who').hidden && document.querySelector('#who input').checked && document.querySelector('textarea').offsetWidth >= 240), '× keeps an explicit Only for me tick and the full typing row');
      await until('the saved draft is still personal', () => p.run(() => {
        const { draft, about } = app.canvas.keptFor('_piece:bar');
        return draft === 'Only mine' && about?.mine && !about.piece;
      }));
    } finally {
      await p.inside('Bar', () => { const text = document.querySelector('textarea'); text.value = ''; text.dispatchEvent(new Event('input')); });
      await p.run(() => app.space.set({ '_piece:t2': { name: 'Tool 2' } })); await turn(390, 780);
    }
  });
  await check('file downloads have separate rows and reviewing a long list leaves export in sight', async () => {
    await turn(320, 568);
    try {
      const files = await p.run(async () => {
        for (const name of ['One.pdf', 'Two.txt', 'Verylongname'.repeat(10) + '.csv']) await app.space.files.add(new File([name], name));
        app.sheet.handoff();
        const d = document.querySelector('.dialog'), buttons = [...d.querySelectorAll('button')].filter((b) => b.textContent === 'Download');
        const rects = buttons.map((b) => b.getBoundingClientRect());
        return [buttons.length, d.scrollWidth <= d.clientWidth, rects.every((r, i) => r.right === rects[0].right && (!i || r.top - rects[i - 1].bottom >= 12))];
      });
      assert.deepEqual(files, [3, true, true]);
      assert.deepEqual(await p.run(async () => {
        const buttons = document.querySelectorAll('.dialog .item button[aria-label^="Download "]'), calls = [];
        app.canvas.saveFile = async (id) => { calls.push(id); };
        try {
          buttons[1].click(); buttons[1].click(); await Promise.resolve();
          return [calls.length, calls[0] === app.space.files.list[1].id, buttons[1].disabled];
        } finally { delete app.canvas.saveFile; }
      }), [1, true, false]);
      await p.run(() => {
        document.querySelector('.dialog').remove(); app.sheet.toggle(true);
        [...document.querySelectorAll('#sheet button')].find((b) => b.textContent === 'Review records').click();
        [...document.querySelectorAll('.dialog .kinds b')].find((b) => b.textContent === 'task')?.click();
      });
      await sleep(200);
      assert(whole(await where('.dialog footer button'), 320, 568));
      assert(await p.run(() => {
        const d = document.querySelector('.dialog'), list = d.querySelector('.records');
        return d.scrollHeight <= d.clientHeight && d.scrollWidth <= d.clientWidth && list.scrollHeight > list.clientHeight;
      }));
    } finally { await p.run(() => { document.querySelector('.dialog')?.remove(); app.sheet.toggle(false); }); await turn(390, 780); }
  });
  await check('a ready-made tool is what one sees next, wherever it lies', async () => {
    await scroll(1e6); await p.run(() => { app.sheet.toggle(true); [...document.querySelectorAll('#sheet [data-part=ready] button')].find((b) => b.textContent === 'Decide').click(); }); const id = await until('it is there', () => p.run(() => { const q = app.canvas.pieces().find((q) => q.name === 'Decide'); return app.canvas.frames.get(q?.id)?.seen ? q.id : null; }));
    await until('it stands between the name and the bar', async () => { const r = await tool(id), [top, low] = await p.run(() => app.canvas.clear), mid = (r.y + r.b) / 2; return mid > top + 100 && mid < low - 100; });
  });
  await check('a tool that is slow to start has one place, as large as it will be', async () => {
    const high = () => p.run(() => document.querySelector('#stage').scrollHeight), before = await high(); await p.run(() => { app.canvas.slow = app.space.set({ '_piece:slow': { name: 'Slow', code: '<h2>Slow</h2>', x: 0, y: 9000, w: 300, h: 420 } }); const f = app.canvas.coming.get('_piece:slow'); if (f) f.made -= 2000; }); const f = await p.run(async () => { await app.canvas.slow; const f = app.canvas.coming.get('_piece:slow'); if (!f) return null; f.made -= 2000; app.canvas.drawHands(); const c = document.querySelector('.making.in')?.getBoundingClientRect(); return { card: c?.height, all: document.querySelector('#stage').scrollHeight }; });
    if (f) assert.deepEqual(f, { card: 420, all: before + 420 + 34 }); await until('it is there', () => p.run(() => !!app.canvas.frames.get('_piece:slow')?.seen)); assert.equal(await high(), before + 420 + 34); assert.equal(await p.run(() => document.querySelectorAll('.making.in').length), 0); return f ? '' : 'it was too quick to be caught';
  });
  await check('a swipe scrolls wherever it begins, also on a card and on a picture; a finger that holds a card first takes it along, to columns one does not see yet', async () => {
    await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); const touch = (type, x, y) => p.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }), at = () => p.run(() => document.querySelector('#stage').scrollTop), to = (id) => p.run(async (id) => { app.canvas.frames.get(id).el.scrollIntoView(); await new Promise((ok) => setTimeout(ok, 120)); }, id);
    const swipe = async (x, y) => { const was = await at(); await touch('touchStart', x, y); for (let i = 1; i <= 8; i++) { await touch('touchMove', x, y - i * 20); await sleep(16); } await touch('touchEnd'); await sleep(350); return (await at()) - was; };
    await p.run(() => app.space.set({ '_piece:shot': { name: 'Shot', code: '<style>body{padding:0}div{height:400px;background:var(--wash)}</style><div data-grab></div>', x: 0, y: 9500, w: 300, h: 400 }, '_piece:last': { name: 'Last', code: '<h2>Last</h2>', x: 0, y: 9990, w: 300, h: 700 } })); await until('they run', () => p.run(() => ['_piece:shot', '_piece:last'].every((id) => app.canvas.frames.get(id)?.seen)));
    await p.run(() => { app.canvas.went = Date.now(); app.canvas.focus(null); }); await sleep(400); await to('_piece:shot'); await p.run(() => { app.canvas.went = 0; }); const far = [], aim = () => p.run(() => app.canvas.aim ?? null); far.push(await swipe(200, 420)); assert.equal(await aim(), null, 'whoever only scrolls past a tool does not mean it'); assert(await p.run(() => Date.now() - app.canvas.went < 2000), 'but they have gone there, and are not taken back'); await to('_piece:last'); await touch('touchStart', 200, 400); await sleep(40); await touch('touchEnd'); await until('and whoever taps it does', async () => (await aim()) === '_piece:last'); await to('_piece:board'); const spot = await p.find('Board', '.task', 'Ask for a tool'), n = await p.run(() => app.space.history.log.size); far.push(await swipe(...spot)); assert(far.every((d) => d > 100), `it scrolled by ${far}`);
    await to('_piece:board'); const [x, y] = await p.find('Board', '.task', 'Ask for a tool'); await touch('touchStart', x, y); await sleep(380); await touch('touchEnd'); await sleep(100); assert.equal(await p.run(() => app.space.history.log.size), n, 'something was written though nothing was moved');
    await touch('touchStart', x, y); await sleep(380); for (let i = 1; i <= 5; i++) { await touch('touchMove', x + ((376 - x) * i) / 5, y + 8); await sleep(20); } await until('the last column has come', () => p.inside('Board', () => { const c = document.querySelector('#cols'); return c.scrollLeft + c.clientWidth >= c.scrollWidth - 1; })); await touch('touchMove', 300, y + 20); await sleep(60); await touch('touchEnd'); await until('it is done', () => p.inside('Board', () => space.list('task').find((t) => t.title.startsWith('Ask for a tool')).state === 'done')); await p.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  });
  await check('looking back is said where one can read it, and nothing offers to change what is over', async () => {
    const board = () => p.run(async () => { app.canvas.frames.get('_piece:board').el.scrollIntoView(); await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); }); await p.run(() => app.canvas.focus('_piece:board')); await board(); assert(await where('.tab')); await p.run(() => app.canvas.look(2)); await board(); const [top, home] = [await p.run(() => parseFloat(getComputedStyle(document.body, '::after').top)), await where('#home')]; assert(top >= home.b, `${top} under ${home.b}`); assert.equal(await where('.tab'), null); await p.run(() => app.canvas.look(null)); await board(); assert(await where('.tab'));
  });
  await check('and what stands at the top and at the bottom stays there, however far one scrolls in what was', async () => {
    const edges = () => p.run(() => [...app.canvas.frames.values()].filter((f) => ['bottom', 'top'].includes(f.dock)).map((f) => { const r = f.el.getBoundingClientRect(); return [f.name, Math.round(r.left), Math.round(r.bottom), Math.round(r.top)]; })); await p.run(() => app.canvas.focus(null)); await scroll(0); await p.run(() => app.canvas.look(app.space.history.order().length - 1)); await x.still(); const was = await edges(); assert(was.length >= 2, JSON.stringify(was));
    for (const y of [200, 700, 1500]) { await scroll(y); assert((await p.run(() => document.querySelector('#stage').scrollTop)) > 100); assert.deepEqual(await edges(), was, `scrolled by ${y}`); } await p.run(() => app.canvas.look(null)); await scroll(0); await x.still();
  });
  await check('there one sees what one looks back at: when the finger lets go of the slider, the panel makes room, and afterwards it is whole again, where it was', async () => {
    const box = async (s) => { const r = await where(s); return r && { ...r, h: r.b - r.y }; }, part = '#sheet [data-part=back]', slider = '#settings-back input[type=range]', button = (t) => p.run((t) => [...document.querySelectorAll('#sheet button')].find((b) => b.textContent === t).click(), t), looks = () => p.run(() => app.canvas.looking?.n ?? null);
    await p.run((s) => { app.canvas.panel('back'); document.querySelector(s).scrollIntoView({ block: 'center' }); }, part); await until('it has opened', () => p.run(() => !document.querySelector('#sheet').getAnimations().length)); const full = await box('#sheet'), r = await box(slider), y = r.y + r.h / 2; assert(full.h > 500, JSON.stringify(full));
    await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.r - 4, y, button: 'left', buttons: 1, clickCount: 1 }); await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x + 200, y, button: 'left', buttons: 1 }); await until('it looks back', looks); assert.deepEqual(await box(slider), r, 'nothing moves under the finger'); await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x + 200, y, button: 'left', clickCount: 1 });
    await until('it makes room', async () => { const s = await box('#sheet'); return s.h < 330 && s.b > 760; }); await x.still(); const s = await box('#sheet'); for (const t of [slider, '#settings-back .primary']) assert(whole(await where(t), 390, 780), t); await p.run(() => { document.querySelector('#stage').scrollTop = 1e6; }); await sleep(120); assert((await p.run(() => Math.max(...[...app.canvas.frames.values()].filter((f) => !f.dock).map((f) => f.el.getBoundingClientRect().bottom)))) < s.y, 'the last tool can be seen whole');
    await button('Back to now'); await until('whole again', async () => (await box('#sheet')).h > 500); assert.equal(await looks(), null); assert(whole(await where(slider), 390, 780), 'where it was');
    await p.run((s) => { const i = document.querySelector(s); i.value = 3; i.dispatchEvent(new Event('input', { bubbles: true })); }, slider); await until('small', async () => (await box('#sheet')).h < 330); await p.run(() => app.canvas.onPanel('people')); await until('whoever goes on to something else is back in the canvas of now', async () => (await looks()) === null && (await box('#sheet')).h > 500); assert(await where('#sheet [data-part=people]')); await p.run(() => app.sheet.toggle(false)); await scroll(0); await x.still();
  });
  await check('lying on its side it is a phone still; on a large screen the tools are in sight', async () => {
    await turn(844, 390); await p.run(() => app.canvas.lookAt('_piece:board', true)); await until('the board is in sight', async () => { const r = await tool('_piece:board'), [top, low] = await p.run(() => app.canvas.clear); return Math.min(r.b, low) - Math.max(r.y, top) > 200 && r.x >= 0 && r.r <= 844; }); await turn(390, 780);
    await turn(1280, 800); const r = await tool('_piece:board'); assert(whole(r, 1280, 800), JSON.stringify(r)); const cam = await p.run(() => { app.canvas.turned = Date.now(); document.querySelector('#stage').scrollTop = 200; return app.canvas.cam; }); await sleep(100); assert.deepEqual(await p.run(() => [document.querySelector('#stage').scrollTop, app.canvas.cam]), [0, cam], 'what is left of scrolling in the column moves nothing here'); await turn(390, 780);
  });
  await check('whoever is out is told so in a row of its own', async () => { await turn(390, 780); await p.run(() => app.space.leave()); await until('it is said', () => where('#gone')); await scroll(0); await sleep(100); const [gone, home, people, board] = [await where('#gone'), await where('#home'), await p.run(() => { const r = [...app.canvas.frames.values()].find((f) => f.name === 'People').el.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom }; }), await tool('_piece:board')]; for (const [n, r] of Object.entries({ home, people, board })) assert(!over(gone, r), `it lies on the ${n}`); });
  await x.end();
};
/** What a person sees as a pill: something with an edge or a ground of its own that is clearly wider than high and rounded all the way. */
const pills = () => [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e), px = (v) => (v.endsWith('%') ? (parseFloat(v) / 100) * r.height : parseFloat(v)); return e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && r.height >= 5 && r.width > r.height * 1.25 && Math.min(px(s.borderTopLeftRadius), px(s.borderBottomRightRadius)) >= r.height / 2 - 0.5 && (parseFloat(s.borderTopWidth) > 0 || !/, 0\)$|transparent/.test(s.backgroundColor) || s.backgroundImage !== 'none'); }).map((e) => `${e.tagName}#${e.id}.${e.className} ${e.textContent.trim().slice(0, 20)}`);
sections.still = async () => {
  const { p, end } = await visit('flow-still', { width: 390, height: 844, size: [410, 964], flags: ['--force-prefers-reduced-motion'] });
  await check('for whoever wants little motion, what measures itself right after a change measures the new state, and what a tool moves still ends', async () => {
    const code = `<style>#a{width:100px}#a.wide{width:300px}#b{transition:opacity .4s}#b.off{opacity:0}</style><div id="a">a</div><div id="b">b</div><p></p><script>let ended = 0; const [a, b] = ['a', 'b'].map((id) => document.getElementById(id)); b.addEventListener('transitionend', () => { ended++; }); requestAnimationFrame(() => requestAnimationFrame(() => { a.className = 'wide'; const w = a.offsetWidth; b.className = 'off'; setTimeout(() => { document.querySelector('p').textContent = w + ' ' + ended; }, 200); }));</script>`;
    await p.run((code) => app.space.set({ '_piece:m': { name: 'Measure', code, x: 0, y: 0, w: 300, h: 200 } }), code); await until('it has measured', async () => (await p.inside('Measure', () => document.querySelector('p')?.textContent).catch(() => '')) === '300 1', 4000).catch(async () => assert.equal(await p.inside('Measure', () => document.querySelector('p').textContent), '300 1'));
  });
  await check('and the bar grows with what one writes, and is small again when it is gone', async () => { const high = async (value) => { await p.inside('Bar', (value) => { const t = document.querySelector('textarea'); t.value = value; t.dispatchEvent(new Event('input')); }, value); await sleep(200); return p.inside('Bar', () => document.querySelector('textarea').clientHeight); }; assert.deepEqual([await high('one\ntwo\nthree'), await high('')], [90, 46]); });
  await end();
};
sections.keys = async () => {
  const x = await from('keys', ''), { p } = x; await asked(p); await enter(p, 'Ana'); const at = () => p.run(() => { const e = document.activeElement; return e.closest('.dialog') ? 'dialog' : e.closest('#sheet') ? 'panel' : e.id ? '#' + e.id : e.tagName; }), open = () => p.run(() => [!document.querySelector('#sheet').hidden, document.querySelectorAll('.dialog').length]), press = (t) => p.run((t) => [...document.querySelectorAll('#sheet button')].find((b) => b.textContent === t).click(), t);
  await check('with the keyboard alone: into the panel, through a question, and back to where one was', async () => {
    await p.run(() => document.querySelector('#home').focus()); assert.deepEqual(await p.run(() => { const h = document.querySelector('#home'); return [h.ariaExpanded, h.ariaLabel, h.innerText.includes('Ana’s canvas')]; }), ['false', null, true], 'it is called what is written on it'); await p.key('Enter'); await until('the panel', async () => (await open())[0]); assert.equal(await p.run(() => document.querySelector('#home').ariaExpanded), 'true'); await p.key('Tab'); assert.equal(await at(), 'panel');
    await p.run(() => [...document.querySelectorAll('#sheet button')].find((b) => b.textContent === 'Switch').focus()); await p.key('Enter'); await until('the list', async () => (await open())[1] === 1); assert.equal(await at(), 'dialog'); await p.run(() => app.sheet.draw()); await p.key('Escape'); assert.deepEqual([await open(), await at()], [[true, 0], 'panel'], 'only the list has closed, though the panel was drawn anew behind it'); await p.key('Escape'); assert.deepEqual([await open(), await at()], [[false, 0], '#home']);
  });
  await check('what is half typed is not thrown away by one Escape', async () => {
    await p.run(() => app.sheet.toggle(true)); await press('Open one'); await p.run(() => document.querySelector('#sheet input[placeholder="Paste an invite"]').focus()); await p.type('https://'); await p.key('Escape'); assert.deepEqual([await open(), await at(), await p.run(() => document.querySelector('#sheet input[placeholder="Paste an invite"]').value)], [[true, 0], 'panel', 'https://']); await p.key('Escape'); assert.deepEqual(await open(), [false, 0]);
  });
  await check('a question that comes by itself does not take the keyboard from somebody who types in a tool; Escape there answers it with no', async () => {
    await p.click(...(await p.find('Bar', 'textarea'))); await sleep(150); await p.type('half a wi'); await p.run(() => { app.canvas.onLost({ name: 'Board', count: 2, of: 3, names: '“Milk”' }).then((v) => { globalThis.answer = v; }); }); await sleep(100); await p.type('sh'); assert.equal(await p.inside('Bar', () => document.querySelector('textarea').value), 'half a wish'); await p.key('Escape'); await until('answered', () => p.run(() => globalThis.answer === 'keep')); assert.deepEqual(await open(), [false, 0]);
  });
  await check('a tool’s question can be answered with the keyboard: it is said, waits while somebody types, Escape leads to it, and no key says yes by accident', async () => {
    const ask = (title) => p.run((title) => { globalThis.answer = null; app.canvas.ask({ title, text: 'api.example', yes: 'Allow' }).then((v) => { globalThis.answer = v; }); }, title), where = () => p.run(() => { const e = document.activeElement, q = e.closest('.asks'); return q ? (e === q ? 'the question' : e.textContent) : e.tagName; }), answer = () => p.run(() => globalThis.answer), open = () => p.run(() => document.querySelectorAll('.asks').length);
    await p.inside('Bar', () => { document.querySelector('textarea').value = ''; }); await p.click(...(await p.find('Bar', 'textarea'))); await sleep(150); await p.type('to'); await ask('Let “Weather” use the web?'); assert.match(await p.run(() => document.querySelector('.voice[role=status]').textContent), /^Let “Weather” use the web\? api\.example Press Escape to answer\.$/); await sleep(100); await p.type('mato'); assert.deepEqual([await where(), await p.inside('Bar', () => document.querySelector('textarea').value)], ['IFRAME', 'tomato']);
    await p.key('Escape'); await until('at the question', async () => (await where()) === 'the question'); assert.deepEqual([await answer(), await open()], [null, 1]); await p.key('Enter'); await p.key(' '); await sleep(100); assert.deepEqual([await answer(), await open()], [null, 1], 'nothing is decided by accident'); await x.shot('question');
    await p.key('Escape'); await until('no', async () => (await answer()) === false); assert.equal(await where(), 'IFRAME', 'back where they were'); await sleep(150); await p.type('es'); assert.equal(await p.inside('Bar', () => document.querySelector('textarea').value), 'tomatoes');
    await p.run(() => document.querySelector('#home').focus()); await ask('And now?'); assert.equal(await where(), 'the question'); await p.key('Tab'); assert.equal(await where(), 'Not now'); await p.key('Tab'); assert.equal(await where(), 'Allow'); await p.key('Enter'); await until('yes', async () => (await answer()) === true); assert.deepEqual([await open(), await p.run(() => document.activeElement.id)], [0, 'home']);
  });
  await check('whoever goes about with the keyboard sees where they are, and nothing is off afterwards', async () => {
    await p.run(() => app.space.set({ '_piece:form': { name: 'Form', code: '<style>body{padding:0}</style><input id=a><div style="height:560px"></div><input id=b><div style="height:40px"></div>', x: 200, y: 3000, w: 400, h: 640 } })); await until('it runs', () => p.run(() => app.canvas.frames.get('_piece:form')?.seen));
    const go = (x, y) => p.run((x, y) => { app.canvas.focus('_piece:form'); app.canvas.move({ x, y, k: 1 }); }, x, y), at = async (id) => { await until(`at ${id}`, () => p.inside('Form', (id) => document.activeElement.id === id, id)); let was = ''; await until('it stands still', async () => { const now = JSON.stringify(await p.run(() => app.canvas.cam)), same = now === was; was = now; if (!same) await sleep(80); return same; }); const [x, y] = await p.find('Form', `#${id}`), own = await p.inside('Form', (id) => { const r = document.getElementById(id).getBoundingClientRect(); return [200 + r.x + r.width / 2, 3000 + r.y + r.height / 2]; }, id); return { x, y, own, ...(await p.run(([x, y]) => { const s = document.querySelector('#stage'), [wx, wy] = app.canvas.world(x, y); return { off: s.scrollLeft + s.scrollTop, on: document.elementFromPoint(x, y)?.title, wx, wy }; }, [x, y])) }; };
    const clear = (s) => { assert(s.x > 24 && s.x < 1256 && s.y > 90 && s.y < 800 - 94, JSON.stringify(s)); assert.deepEqual([s.off, s.on], [0, 'Form'], JSON.stringify(s)); assert(Math.abs(s.wx - s.own[0]) < 1 && Math.abs(s.wy - s.own[1]) < 1, `the canvas knows where that is: ${JSON.stringify(s)}`); };
    await go(400, 500 - 3000); await sleep(200); await p.click(...(await p.find('Form', '#a'))); await sleep(800); await p.key('Tab'); clear(await at('b')); await go(-420, -400 - 3000); await sleep(800); await p.key('Tab', 8); clear(await at('a'));
    await go(400, 500 - 3000); await sleep(200); const [x, y] = await p.find('Form', '#a'); await p.click(x, y); await sleep(300); assert.deepEqual(await p.run(() => app.canvas.cam), { x: 400, y: -2500, k: 1 }, 'with the pointer nothing moves under one');
    await p.run(() => document.querySelector('#zoom button').focus()); await go(-2500, 3000); await sleep(100); await p.key('Tab', 8); await until('its handles are in sight', () => p.run(() => { const e = document.activeElement, r = e.getBoundingClientRect(); return !!e.closest('.tab') && r.left > 0 && r.right < innerWidth && r.top > 0 && r.bottom < innerHeight && app.canvas.inView('_piece:form'); }));
    await p.run(() => { app.canvas.remove('_piece:form'); app.canvas.fit(false); });
  }, 30_000);
  await check('notices are said, too', async () => { assert.equal(await p.run(() => { app.canvas.note('Removed Notes.'); return document.querySelector('.voice[role=status]').textContent; }), 'Removed Notes.'); });
  await x.end();
};
sections.back = async () => {
  const main = await house('<!doctype html><title>House</title><p>House</p>'), a = await visit('back', { flags: flagsFor([]), ...size }), joined = () => a.p.run(() => [...app.space.links].some((l) => l.kind === 'holder' && l.state === 'open')).catch(() => false);
  await check('whoever goes to another page and presses Back is with the others again, and finds what they had begun to write', async () => {
    await until('with the machine', joined); await a.p.click(...(await a.p.find('Bar', 'textarea'))); await sleep(150); await a.p.type('a list for'); await a.p.run((u) => { location.href = u; }, main.url); await until('away', () => a.p.run(() => document.title === 'House').catch(() => false)); await sleep(300);
    await a.p.run(() => history.back()).catch(() => {}); await until('here again', () => a.p.run(() => globalThis.app?.canvas.frames.size >= 5 && performance.getEntriesByType('navigation')[0].type).catch(() => false), 15_000); await until('with the machine again', joined);
    assert.equal(await a.p.run(() => performance.getEntriesByType('navigation')[0].type), 'reload', 'the browser had kept the page, or this proves nothing'); await until('the words', async () => (await bar(a.p)) === 'a list for'); await a.p.run(() => app.space.set({ 'task:back': { title: 'after Back', state: 'next' } })); const address = await a.p.run(() => app.address); await until('the machine has it', () => a.home.spaces.get(address)?.state.get('task:back')?.title === 'after Back');
  }); await a.end(); await main.stop();
};
sections.boxes = async () => {
  const x = await from('boxes', ''), { p } = x, wide = (width, height) => p.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 640 });
  await check('no pills on the way in, in the panel, or in what it opens', async () => {
    await asked(p); assert.deepEqual(await p.run(pills), []); await enter(p, 'Ana'); await p.run(() => app.sheet.toggle(true)); await p.run(() => [...document.querySelectorAll('#sheet button')].find((b) => b.textContent === 'Invite someone').click()); await p.run(() => [...document.querySelectorAll('#sheet button')].find((b) => b.textContent === 'Create link').click()); await until('a link', () => p.run(() => !!document.querySelector('#sheet input[readonly]'))); assert.deepEqual(await p.run(pills), []); await p.run(() => app.sheet.toggle(false)); await p.run(() => app.canvas.note('Something', 'Undo', () => {}, 60_000)); assert.deepEqual(await p.run(pills), []); await p.run(() => [...document.querySelectorAll('#cards button')].at(-1).click());
  });
  await check('none in the ready-made tools either', async () => {
    const names = await p.run(() => { app.sheet.toggle(true); const all = [...document.querySelectorAll('#sheet [data-part=ready] .cells button')].map((b) => b.textContent); app.sheet.toggle(false); return all; }), bad = []; assert(names.length > 8);
    for (const n of names) { if (n !== 'Board') await p.run((n) => { app.sheet.toggle(true); [...document.querySelectorAll('#sheet [data-part=ready] button')].find((b) => b.textContent === n).click(); app.sheet.toggle(false); }, n); await until(n, () => p.run((n) => { const q = app.canvas.pieces().find((q) => q.name === n); return !!q && !!app.canvas.frames.get(q.id)?.seen; }, n)); bad.push(...(await p.inside(n, pills)).map((t) => `${n}: ${t}`)); }
    for (const n of ['Bar', 'People']) bad.push(...(await p.inside(n, pills)).map((t) => `${n}: ${t}`)); assert.deepEqual(bad, []); return `${names.length} tools`;
  });
  await check('what lies at the edges never lies on top of something else, on any screen', async () => {
    const lies = () => p.run(() => { const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom }; }, all = { name: box(document.querySelector('#home')), ...Object.fromEntries([...app.canvas.frames.values()].filter((f) => ['top', 'bottom'].includes(f.dock)).map((f) => [f.name, box(f.el)])), ...(getComputedStyle(document.querySelector('#zoom')).display !== 'none' && { zoom: box(document.querySelector('#zoom')) }) }, bad = [], names = Object.keys(all); for (const [i, a] of names.entries()) { const A = all[a]; if (A.x < 0 || A.y < 0 || A.r > innerWidth || A.b > innerHeight) bad.push(`${a} hangs over the edge`); for (const b of names.slice(i + 1)) { const B = all[b]; if (A.x < B.r && B.x < A.r && A.y < B.b && B.y < A.b) bad.push(`${a} on ${b}`); } } if (document.documentElement.scrollWidth > innerWidth) bad.push('it scrolls sideways'); return bad; }), out = [];
    await p.run(() => app.space.set({ '_canvas:main': { name: 'A canvas with a rather long name, as people give them' } })); await p.run(() => app.canvas.focus(app.canvas.pieces().find((q) => q.name === 'Board').id));
    const everywhere = async (sizes, what) => { for (const [w, h] of sizes) { await wide(w, h); await sleep(450); let bad = await lies(); if (bad.length) { await sleep(600); bad = await lies(); } out.push(...bad.map((b) => `${what} ${w}: ${b}`)); } };
    await everywhere([[1720, 1000], [1280, 800], [1024, 700], [900, 700], [760, 900], [641, 800], [430, 900], [390, 800], [320, 640]], 'at first'); await wide(1280, 800);
    const more = (dock, align, w, h) => ({ name: `${dock} ${align}`, code: `<p>${dock} ${align}</p>`, dock, align, w, h }); await p.run((o) => app.space.set(o), { '_piece:e1': more('top', 'start', 300, 60), '_piece:e2': more('top', 'middle', 420, 40), '_piece:e3': more('bottom', 'end', 260, 80), '_piece:e4': more('bottom', 'middle', 300, 50) }); await until('they are there', () => p.run(() => app.canvas.frames.size >= 17)); await everywhere([[1720, 1000], [1280, 800], [1000, 900], [760, 900], [390, 900]], 'with four more');
    await p.run((ids) => app.space.set(Object.fromEntries(ids.map((id) => [id, { $gone: true }]))), ['_piece:e1', '_piece:e2', '_piece:e3', '_piece:e4']); await wide(1280, 800); await sleep(300); assert.deepEqual(out, []);
  });
  await check('however somebody pulls at the window, the bar and the box with the people stay, and as large as what is in them', async () => {
    await p.send('Emulation.clearDeviceMetricsOverride'); const { windowId } = await x.c.send('Browser.getWindowForTarget', { targetId: p.targetId }), bad = [];
    for (let k = 0; k < 16; k++) {
      for (const width of k % 2 ? [560, 620, 660, 800, 1200] : [1000, 700, 650, 630, 520]) { await x.c.send('Browser.setWindowBounds', { windowId, bounds: { width, height: 860 } }); await sleep(35); } await sleep(260);
      for (const [n, sel] of [['People', '#box'], ['Bar', '#bar']]) { const at = await p.run((n) => { const r = [...app.canvas.frames.values()].find((f) => f.name === n).el.getBoundingClientRect(); return [r.width, r.height].map(Math.round); }, n), own = await p.inside(n, (sel) => { const r = document.querySelector(sel); return [r.offsetWidth, r.offsetHeight]; }, sel); if (at[0] !== own[0] || at[1] !== own[1] || !at[1]) bad.push(`${n} after ${k}: ${at} for ${own}`); }
    }
    await wide(1280, 800); await sleep(200); assert.deepEqual(bad, []);
  });
  await check('a tool that measures nothing keeps the size it had, for everyone', async () => {
    await p.run(() => app.space.set({ '_piece:thin': { name: 'Thin', code: '<p>still here</p><script>piece.size(0, 0); piece.size(-5, 220);</script>', x: 0, y: 3000, w: 300, h: 200 } })); await until('it runs', () => p.run(() => app.canvas.piece('_piece:thin')?.h === 220)); assert.equal(await p.run(() => app.canvas.piece('_piece:thin').w), 300); await p.run(() => app.space.set({ '_piece:thin': { $gone: true } }));
  });
  await check('the menu of the bar is whole on the screen, and goes when one presses something else', async () => {
    const menu = () => p.run(() => { const r = document.querySelector('.menu')?.getBoundingClientRect(); return r ? [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom] : null; }), open = async (n) => { await p.run((n) => { const { canvas } = app; canvas.focus(null); canvas.hover([...canvas.frames.values()].find((f) => f.name === n).id); document.querySelector('.tab button[title=More]').click(); }, n); return menu(); };
    for (const n of ['Bar', 'People', 'Board']) { const m = await open(n); assert(m && m.every((v) => v >= 0), `${n}: ${m}`); await p.run((n) => { const f = [...app.canvas.frames.values()].find((f) => f.name === (n === 'Board' ? 'Bar' : 'Board')); app.canvas.focus(f.id); }, n); assert.equal(await menu(), null, `${n}: it stays`); }
  });
  await check('the handle of a tool that reaches over the top is not under the name, or on the people', async () => {
    const id = await p.run(() => app.canvas.pieces().find((q) => q.name === 'Board').id); await p.run((id) => { app.canvas.focus(null); app.canvas.hovered = null; app.canvas.focus(id); }, id); const lies = [];
    for (const x of [14, 400, 1000, 1200]) { await p.run((id, x) => { const q = app.canvas.piece(id); app.canvas.move({ x: x - q.x, y: -200 - q.y, k: 1 }); }, id, x); await sleep(120); lies.push(...await p.run((x) => { const box = (e) => e.getBoundingClientRect(), t = box(document.querySelector('.tab')), bad = []; for (const [n, e] of [['the name', document.querySelector('#home')], ['the people', [...app.canvas.frames.values()].find((f) => f.name === 'People').el]]) { const r = box(e); if (t.left < r.right && r.left < t.right && t.top < r.bottom && r.top < t.bottom) bad.push(`at ${x} on ${n}`); } return bad; }, x)); }
    assert.deepEqual(lies, []);
  });
  await check('nearer, further away, and everything at a glance', async () => { const k = () => p.run(() => app.canvas.cam.k), tap = (t) => p.run((t) => [...document.querySelectorAll('#zoom button')].find((b) => b.title === t).click(), t); await p.run(() => app.canvas.move({ x: 9000, y: 9000, k: 1 })); await tap('Closer'); assert.equal(await k(), 1.25); assert.equal(await p.run(() => document.querySelector('#zoom .now').textContent), '125%'); await tap('Further away'); assert.equal(await k(), 1); await tap('Show everything'); assert((await k()) >= 0.25, `they are strewn about: ${await k()}`); await until('everything is in sight', () => p.run(() => app.canvas.pieces().filter((q) => !q.dock).every((q) => { const r = app.canvas.frames.get(q.id).el.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }))); });
  await check('everything at a glance is everything, however far apart it lies; and from there nothing leads nearer that says it leads away', async () => {
    const k = () => p.run(() => app.canvas.cam.k), tap = (t) => p.run((t) => [...document.querySelectorAll('#zoom button')].find((b) => b.title === t).click(), t), ends = ['_piece:north', '_piece:south'];
    await p.run(([a, b]) => app.space.set({ [a]: { name: 'North', code: '<p>North</p>', x: -9000, y: -14000, w: 300, h: 200 }, [b]: { name: 'South', code: '<p>South</p>', x: 21000, y: 16000, w: 300, h: 200 } }), ends); await until('both', () => p.run((ends) => ends.every((id) => app.canvas.frames.get(id)?.seen), ends)); await tap('Show everything');
    await until('both are in sight, and clear of the bar', () => p.run((ends) => { const bar = app.canvas.frames.get('_piece:bar').el.getBoundingClientRect(); return ends.every((id) => { const r = app.canvas.frames.get(id).el.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= bar.top; }); }, ends));
    const at = await k(); await tap('Further away'); assert.equal(await k(), at); await tap('Closer'); assert((await k()) > at); await p.run((ends) => app.space.set(Object.fromEntries(ends.map((id) => [id, { $gone: true }]))), ends);
  });
  await x.end();
};
await Promise.all((only.length ? only : Object.keys(sections)).map((n) => sections[n]().catch((e) => check(`${n} runs to its end`, () => { throw e; })))); await web.stop(); done();
