// The stand-in deliberately returns obsolete answers after cancellation.
import assert from 'node:assert/strict';
import { check, done } from './check.mjs';
import { until } from './chrome.mjs';
import { html, visit } from './visit.mjs';

const x = await visit('steering', { width: 390, height: 844 }), { p } = x;
const count = (n) => until(`${n} calls`, () => p.run((n) => calls.length >= n, n));
const send = (i, text) => p.run((i, text) => calls[i].resolve({ text, model: 'Test' }), i, text);
const press = (id, text) => p.run((id, text) => {
  const slot = document.querySelector(`[data-request="${id}"]`);
  const b = [...slot.parentNode.querySelectorAll('button')].find((b) => b.textContent === text);
  if (!b) throw Error(`No ${text} in ${slot.parentNode.innerText}`); b.click();
}, id, text);
const edit = async (id, words) => { await press(id, 'Steer'); await p.type(words); };
const field = (id) => p.run((id) => document.querySelector(`[data-request="${id}"] textarea`)?.value, id);
const answer = (name, line) => html(`${name} | 300x200`, `<h2>${line}</h2>`);
const request = (i) => p.run((i) => calls[i].prompt.split('THE REQUEST').at(-1).trim(), i);
const size = (width, height) => p.send('Emulation.setDeviceMetricsOverride', { width, height, mobile: width < 640, deviceScaleFactor: 1 });
try {
  await p.run(async () => {
    const { canvas, space, models } = app;
    const tool = { x: 300, y: 100, w: 300, h: 200, code: '<h2>First version</h2>' };
    await space.set({ '_piece:a': { ...tool, name: 'Arrivals' }, '_piece:b': { ...tool, name: 'Departures', x: 680 } });
    globalThis.calls = [];
    models.ready = () => true; models.label = () => 'Test';
    models.think = ({ messages, signal }) => new Promise((resolve) => calls.push({ prompt: messages[0].content, resolve, signal }));
    canvas.tellAll('work');
  });
  await x.still();
  await check('concurrent steering preserves two drafts and the bar, ignoring an obsolete answer even if the provider returns it', async () => {
    await x.aim('Arrivals'); await x.say('Show the next trains'); await count(1);
    await until('Steer in the bar', () => p.inside('Bar', () => !document.querySelector('#steer').hidden));
    await p.inside('Bar', () => { document.querySelector('#steer').click(); });
    await until('focused on this request', () => p.run(() => document.activeElement.matches('.steering textarea')));
    await p.type('Only on weekdays');
    const [a, b] = await p.run(() => {
      const c = app.canvas, a = c.works[0].id;
      void c.build('Add a clock', '_piece:b', null, true, true);
      c.chat.field.value = 'Unsent chat'; c.chat.draw(); return [a, c.works[0].id];
    });
    await count(2); await edit(b, 'Local time'); await x.still(); await x.shot('two-requests');
    assert.equal(await field(a), 'Only on weekdays');
    assert(await p.run(() => {
      const { field } = app.canvas.chat;
      return field.clientHeight >= field.scrollHeight && field.getBoundingClientRect().bottom <= app.canvas.chat.el.getBoundingClientRect().bottom;
    }), 'when the chat composer appears its text is fully visible');
    await size(568, 320); await x.still();
    await until('room for a direction in landscape, clear of the bar', () => p.run(() => {
      const { chat, bar } = app.canvas;
      return chat.body.clientHeight >= 100 && chat.el.getBoundingClientRect().bottom <= bar.el.getBoundingClientRect().top;
    }));
    await size(390, 844); await x.still();
    await press(a, 'Update');
    await count(3); // the old provider hasn't even acknowledged cancellation
    assert.deepEqual(await p.run(() => calls.map((x) => x.signal.aborted)), [true, false, false]);
    assert.match(await request(2), /Show the next trains[\s\S]*Only on weekdays/);
    assert.doesNotMatch(await request(2), /Local time/);
    assert.equal(await field(b), 'Local time');
    await p.run(() => app.canvas.large.open('_piece:a')); await x.still();
    await p.run(() => app.canvas.large.more.click());
    await p.run(() => [...app.canvas.menu.querySelectorAll('button')].find((b) => b.textContent === 'Steer').click());
    await until('Large to its own request', () => p.run((id) => !app.canvas.large.id && document.activeElement.closest('[data-request]')?.dataset.request === id, a));
    await p.type('Use a 24 hour clock'); await p.key('Enter'); await count(4);
    await send(2, answer('Arrivals', 'Also obsolete'));
    assert.match(await request(3), /Only on weekdays[\s\S]*Use a 24 hour clock/);
    assert.equal(await p.run((id) => app.canvas.mine.asked[id].whole.endsWith('24 hour clock'), a), true);
    await press(b, 'Update'); await send(1, answer('Departures', 'Old clock')); await count(5);
    assert.match(await request(4), /Local time/); assert.doesNotMatch(await request(4), /weekdays/);
    await send(4, answer('Departures', 'Local clock')); await send(3, answer('Arrivals', 'New schedule')); await x.idle();
    await send(0, answer('Arrivals', 'Obsolete')); await x.still();
    assert.match((await x.piece('Arrivals')).code, /New schedule/); assert.match((await x.piece('Departures')).code, /Local clock/);
    assert.deepEqual(await p.run(() => [app.canvas.chat.field.value, app.space.state.list('_said').length, app.space.state.get('_piece:b').code, app.canvas.works.length]), ['Unsent chat', 1, '<h2>First version</h2>', 2]);
    assert.doesNotMatch(await p.run(() => JSON.stringify([...app.space.history.log.values()].map((e) => e.v))), /Obsolete|Local time|Also obsolete/);
    assert.equal(await p.inside('Bar', () => document.querySelector('textarea').value), '');
  });
  await check('each split part has its own steer; a queued part keeps its place and finishing during typing leaves a follow-up, not an automatic request', async () => {
    await size(320, 568);
    await p.run(() => { calls.length = 0; Object.defineProperty(app.models, 'first', { configurable: true, value: { lines: 1 } }); void app.canvas.build('Two more tools', null, null, false, true); });
    await count(1); await send(0, 'Together.\n```parts\nLamp: a lamp\nTimer: a tea timer\n```'); await count(2);
    await until('two parts', () => p.run(() => document.querySelectorAll('.part .steer-slot').length === 2));
    const [lamp, timer] = await p.run(() => app.canvas.works.find((w) => w.on && w.parts).parts.map((x) => x.id));
    await edit(timer, 'Start at five minutes'); await press(timer, 'Update');
    assert.equal(await p.run(() => calls.length), 2); await edit(lamp, 'Dim at sunset'); await x.still(); await x.shot('parts');
    await send(1, answer('Lamp', 'Lamp')); await count(3);
    await until('a follow-up', () => p.run(() => document.querySelector('.steering')?.innerText.includes('Follow up')));
    assert.equal(await field(lamp), 'Dim at sunset'); assert.match(await request(2), /Start at five minutes/);
    assert.equal(await p.run(() => document.querySelector('#chat .body').scrollWidth <= document.querySelector('#chat .body').clientWidth), true);
    await press(lamp, 'Follow up'); assert.equal(await p.run(() => app.canvas.box.querySelector('textarea').value), 'Dim at sunset');
    await p.run(() => { app.canvas.box.close(); delete app.models.first; });
    await edit(timer, 'Ring twice'); await press(timer, 'Update'); await count(4);
    await press(timer, 'Stop'); await x.idle();
    await send(2, answer('Timer', 'Outdated')); await send(3, answer('Timer', 'Stopped')); await x.still();
    assert.equal(await x.piece('Timer'), null); assert.equal(await p.run(() => calls.length), 4);
    assert.deepEqual(await p.run((timer) => {
      const c = app.canvas.chat, has = (list) => list.some((i) => i.parts?.some((part) => (part.id ?? part.key) === '_said:' + timer));
      return [has(c.items()), has(c.told())];
    }, timer), [true, false], 'a stopped part is a local note, not a shared answer');
  });
  await check('a direction being typed as the request splits remains available for follow-up, not a live update of the parent', async () => {
    const id = await p.run(() => {
      calls.length = 0;
      void app.canvas.build('Two tickets', null, null, false, true);
      return app.canvas.works[0].id;
    });
    await count(1); await until('parent in Chat', () => p.run((id) => !!document.querySelector(`[data-request="${id}"]`), id));
    await edit(id, 'Use large print');
    await send(0, 'Together.\n```parts\nBus: bus ticket\nTrain: train ticket\n```'); await count(3);
    await send(1, 'First class?'); await send(2, 'Return?'); await x.idle();
    await p.run(() => app.canvas.chat.draw());
    assert.equal(await field(id), 'Use large print');
    await p.run(async () => {
      const c = app.canvas.chat;
      // Even if newer messages fill the visible page, a draft must stay reachable.
      await c.tell('New message'); c.most = 1; c.draw();
    });
    assert.equal(await field(id), 'Use large print');
    await p.run(() => { app.canvas.chat.most = 60; });
    await press(id, 'Follow up');
    assert.equal(await p.run(() => { const b = app.canvas.box, value = b.querySelector('textarea').value; b.close(); return value; }), 'Use large print');
    assert.equal(await p.run(() => calls.length), 3);
  });
  await check('a personal update stays out of other tools’ work feeds, even when they subscribe after the update', async () => {
    const result = await p.run(async () => {
      const c = app.canvas, f = c.frames.get('_piece:a'); calls.length = 0;
      const seen = [], post = f.post;
      f.post = (m) => { if (m.feed?.[0] === 'work') seen.push(m.feed[1].list); else post.call(f, m); };
      try {
        const task = c.build('Personal request', '_piece:b', null, true, true);
        const w = c.works[0];
        w.steer('Only on my screen');
        f.feed('work'); c.tellAll('work');
        const privateCount = seen.map((list) => list.some((v) => v.id === w.id));
        c.stopWork(w.id); await task;
        return privateCount;
      } finally { f.post = post; f.feeds.delete('work'); }
    });
    assert.deepEqual(result, [false, false]);
  });
  await check('a plain reply or split plan waiting for the write queue can still be steered, without posting the obsolete answer', async () => {
    for (const answer of ['Which stop?', 'Two stops.\n```parts\nFirst: a station\nLast: another station\n```', '```look\n{"thinking":true}\n```']) {
      const id = await p.run(() => {
        calls.length = 0;
        const { canvas, space } = app;
        const set = space.set.bind(space);
        space.set = (...args) => {
          space.set = set;
          return new Promise((ok) => { globalThis.release = () => { globalThis.release = null; ok(set(...args)); }; });
        };
        void canvas.build('Plan a journey', null, null, false, true);
        return canvas.works[0].id;
      });
      await count(1); await send(0, answer);
      await until('reply queued', () => p.run(() => !!globalThis.release));
      const accepted = await p.run(() => {
        const w = app.canvas.works[0];
        if (w.steer) w.steer('Only the last stop'); else w.stop.abort();
        release(); return !w.stop.signal.aborted;
      });
      if (!accepted) await x.idle();
      assert(accepted, 'the answer has not committed yet');
      await count(2); assert.match(await request(1), /Only the last stop/);
      await send(1, 'Which day?'); await x.idle();
      assert.deepEqual(await p.run((id) => {
        const s = app.space.state.get('_said:' + id);
        return [s.says, s.text.endsWith('Only the last stop'), calls.length, app.canvas.chat.thinks];
      }, id), ['Which day?', true, 2, false]);
    }
  });
  await check('a follow-up filter keeps the original question, and each attempt shows its own thinking', async () => {
    const id = await p.run(() => {
      calls.length = 0; void app.canvas.build('When is the next train?', null, null, false, true);
      return app.canvas.works[0].id;
    });
    await count(1);
    await p.run(() => {
      const w = app.canvas.works[0];
      w.trail.writes('<think>All trains</think>'); w.steer('Only the express');
    });
    await count(2); await send(1, '<think>Express trains</think>At noon.');
    await until('answer or another call', () => p.run(() => !app.canvas.works[0].on || calls.length > 2));
    const result = await p.run((id) => {
      const w = app.canvas.works[0];
      if (w.on) w.stop.abort();
      return [calls.length, app.space.state.get('_said:' + id)?.says, w.trail.steps.filter((s) => s.do === 'think').map((s) => s.text)];
    }, id);
    await x.idle();
    assert.deepEqual(result, [2, 'At noon.', ['All trains', 'Express trains']]);
    const reads = await p.run(() => app.canvas.works[0].trail.steps.filter((s) => s.do === 'read').map((s) => s.seen[0].text));
    assert.deepEqual(reads, ['When is the next train?', 'When is the next train?\n\nUpdate: Only the express']);
  });
  await check('taking a finished request out of Chat does not discard an unsent direction or put it in the shared composer', async () => {
    const id = await p.run(() => {
      calls.length = 0; const c = app.canvas;
      void c.build('Which train?', '_piece:a', null, true, true); c.chat.steer(c.works[0].id);
      return c.works[0].id;
    });
    await count(1); await p.type('Check the evening schedule'); await send(0, 'The express.'); await x.idle();
    const state = await p.run((id) => {
      const chat = app.canvas.chat, key = '_said:' + id;
      chat.draw(); chat.drop(chat.items().find((i) => i.key === key)); chat.toggle(false); chat.toggle(true);
      const entry = chat.steering.get(id), form = entry.field;
      const visible = form.isConnected && entry.apply.textContent === 'Follow up';
      if (visible) entry.apply.click(); else entry.close();
      const draft = app.canvas.box;
      const answer = [visible, draft?.querySelector('textarea').value, draft?.querySelector('input').checked, chat.field.value.includes('evening')];
      draft?.close(); return answer;
    }, id);
    assert.deepEqual(state, [true, 'Check the evening schedule', true, false]);
  });
  await check('Stop cannot cancel a plain reply after the final guard while its disk write is pending', async () => {
    const id = await p.run(() => {
      calls.length = 0;
      const { canvas, space } = app, add = space.store.add;
      space.store.add = async (entries) => {
        if (entries.some((e) => e.v['_said:' + globalThis.answerId])) {
          space.store.add = add;
          await new Promise((ok) => { globalThis.finishWrite = ok; });
        }
        return add(entries);
      };
      void canvas.build('When is the next train?', null, null, false, true);
      return globalThis.answerId = canvas.works[0].id;
    });
    await count(1); await send(0, 'After noon.');
    try {
      await until('writing answer', () => p.run(() => !!globalThis.finishWrite));
      await until('Stop withdrawn', () => p.inside('Bar', () => document.querySelector('#stop').hidden));
      assert.equal(await p.run((id) => { app.canvas.stopWork(id); return app.canvas.works[0].stop.signal.aborted; }, id), false);
    } finally { await p.run(() => globalThis.finishWrite?.()); }
    await x.idle(); assert((await x.last()).ok);
    assert.equal(await p.run((id) => app.space.state.get('_said:' + id)?.says, id), 'After noon.');
  });
  await check('a split request cannot be stopped once its last part is committing', async () => {
    const id = await p.run(() => {
      calls.length = 0;
      void app.canvas.build('Two answers', null, null, false, true);
      return app.canvas.works[0].id;
    });
    await count(1); await send(0, 'Together.\n```parts\nEast: morning?\nWest: evening?\n```'); await count(3);
    await send(1, 'Which time?');
    await until('one answer posted', () => p.run(() => app.canvas.works[0].parts.some((w) => !w.on)));
    await p.run(() => {
      const store = app.space.store, add = store.add;
      store.add = async (entries) => {
        if (entries.some((e) => Object.keys(e.v).some((k) => k.startsWith('_said:')))) {
          store.add = add;
          await new Promise((ok) => { globalThis.releasePart = ok; });
        }
        return add(entries);
      };
    });
    await send(2, 'Which day?');
    try {
      await until('last part writing', () => p.run(() => !!globalThis.releasePart));
      assert.deepEqual(await p.run((id) => {
        const c = app.canvas, w = c.works[0];
        c.stopWork(id);
        return [w.stop.signal.aborted, !!c.workOf(w).committing, !!c.chat.items().find((i) => i.key === '_said:' + id)?.live];
      }, id), [false, true, false]);
    } finally { await p.run(() => releasePart()); }
    await x.idle(); assert.equal((await x.last()).state, 'Done');
  });
  await check('Stop discards a queued tool and closes its trial before the late save returns', async () => {
    const before = (await x.piece('Arrivals')).code;
    const id = await p.run(() => {
      calls.length = 0;
      const { canvas, space } = app, set = space.set.bind(space);
      space.set = (v, why, undo, guard) => {
        space.set = set;
        return set(v, why, undo, async () => {
          globalThis.queuedTrial = canvas.coming.get('_piece:a');
          await new Promise((ok) => { globalThis.resumeQueued = ok; });
          return guard();
        });
      };
      void canvas.build('Replace the timetable', '_piece:a', null, false, true);
      return canvas.works[0].id;
    });
    await count(1); await send(0, answer('Arrivals', 'Discard this'));
    await until('guard queued', () => p.run(() => !!globalThis.resumeQueued));
    try {
      assert(await p.run((id) => {
        app.canvas.stopWork(id);
        return queuedTrial.dead && !queuedTrial.el.isConnected && !app.canvas.coming.has(queuedTrial.id);
      }, id));
    } finally { await p.run(() => resumeQueued()); }
    await x.idle(); assert.equal((await x.last()).state, 'Stopped');
    assert.equal((await x.piece('Arrivals')).code, before);
    assert.equal(await p.run((id) => app.space.state.get('_said:' + id), id), null);
  });
  await check('steering while a shared save waits in the queue discards it; no steering after the final guard', async () => {
    await p.run(() => {
      const { space, canvas } = app; calls.length = 0;
      const set = space.set.bind(space);
      space.set = (v, why, undo, guard) => set(v, why, undo, async () => {
        await new Promise((ok) => { globalThis.resumeSave = ok; }); globalThis.resumeSave = null;
        const result = await guard(); globalThis.activeAtCommit = !!canvas.works[0].steer; return result;
      });
      void canvas.build('Show a map', '_piece:a', null, false, true);
    });
    const waiting = () => until('in queue', () => p.run(() => !!globalThis.resumeSave));
    await count(1); await send(0, answer('Arrivals', 'First attempt')); await waiting();
    await p.run(() => { app.canvas.works[0].steer('Just a list'); resumeSave(); });
    await count(2); assert.doesNotMatch((await x.piece('Arrivals')).code, /First attempt/);
    await send(1, answer('Arrivals', 'List')); await waiting(); await p.run(() => resumeSave()); await x.idle();
    assert.equal(await p.run(() => activeAtCommit), false); assert.match((await x.piece('Arrivals')).code, /List/);
  });
} finally { await x.end(); }
done();
