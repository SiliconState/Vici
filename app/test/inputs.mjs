// Real media paths in Chrome. Only browser test sources; never open real hardware.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { visit } from './visit.mjs';
import { flagsFor, host } from './web-host.mjs';
import { until } from './chrome.mjs';
import { check, done } from './check.mjs';
const flags = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
// Model a browser that can replace its MediaDevices wrapper between reads.
await check('the tool keeps the same live input methods even when the browser replaces the wrapper', async () => {
  const { liveInputs } = await import('../src/canvas/streams.mjs');
  Object.defineProperty(navigator, 'mediaDevices', { get: () => ({}), configurable: true });
  try {
    liveInputs(() => { throw new DOMException('Canvas declined.', 'NotAllowedError'); });
    for (const method of ['getUserMedia', 'getDisplayMedia']) await assert.rejects(navigator.mediaDevices[method]({ video: true }), /Canvas declined/);
  } finally { delete navigator.mediaDevices; }
});
const code = `<button id=mic>Microphone</button><button id=both>Both</button><button id=screen>Screen</button><button id=video>Camera</button><button id=dictate>Dictate</button>
<script>
const devices = navigator.mediaDevices;
async function take(kind) {
  window.problem = null; window.ended = [];
  try {
    if (kind === 'dictate') {
      if ((await navigator.permissions.query({name:'microphone'})).state === 'denied') throw Error('Microphone switched off');
      const recognition = window.recognition = new webkitSpeechRecognition();
      recognition.addEventListener('audiostart', () => { window.listening = true; });
      window.listening = false;
      recognition.addEventListener('error', e => { window.problem = [e.error, e.message]; });
      recognition.addEventListener('end', () => ended.push('speech'));
      recognition.start(); return;
    }
    window.input = await (kind === 'screen' ? devices.getDisplayMedia({video:true}) : devices.getUserMedia({
      audio: kind !== 'video' && {echoCancellation:false}, video: kind !== 'mic' && {width:320,height:240}
    }));
    for (const t of input.getTracks()) t.onended = () => ended.push(t.kind);
  } catch(e) { window.problem = [e.name, e.message]; }
}
for (const b of document.querySelectorAll('button')) b.onclick = () => take(b.id);
</script>`;
async function exercise(a, where) {
  const { p } = a;
  const inside = (f, ...args) => p.inside('Monitor', f, ...args);
  const question = () => p.run(() => document.querySelector('#cards .asks')?.innerText);
  const press = async (id) => {
    await p.click(...await p.find('Monitor', '#' + id));
    return until('the canvas asks about ' + id, async () => {
      const error = await inside(() => window.problem); if (error) throw Error(error.join(': '));
      return question();
    });
  };
  const answer = async (yes) => p.click(...await p.run(async (yes) => {
    const button = document.querySelector(yes ? '.asks .primary' : '.asks button');
    await Promise.all(button.closest('.asks').getAnimations().map((a) => a.finished));
    const r = button.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];
  }, yes));
  const allowed = async () => {
    await answer(true);
    await until('the tool gets a stream', () => inside(() => {
      if (window.problem) throw Error(problem.join(': '));
      return window.input instanceof MediaStream && input.active;
    }));
  };
  const stop = () => p.run(() => document.querySelector('.capture button').click());
  const released = () => until('all the original tracks are off', () => p.run(() => !app.canvas.capture && !document.querySelector('.capture') && opened.length && opened.every((s) => !s.active)));
  const live = () => p.run(() => document.querySelector('.capture')?.innerText);
  await p.run((code) => {
    window.opened = []; window.requests = [];
    for (const name of ['getUserMedia', 'getDisplayMedia']) {
      const devices = navigator.mediaDevices;
      if (!devices?.[name]) continue;
      const open = devices[name].bind(devices);
      devices[name] = async (constraints) => { requests.push([name, constraints]); const stream = await open(constraints); opened.push(stream); return stream; };
    }
    return app.space.set({ '_piece:board': { $gone: true }, '_piece:monitor': { code, name: 'Monitor', x: 10, y: 10, w: 480, h: 200 } });
  }, code);
  await until('the tool', () => p.run(() => app.canvas.frames.get('_piece:monitor')?.seen)); await a.fit();
  if (where === 'blocked' || where === 'http') return check(where + ': explain the block before asking or accessing the browser', async () => {
    assert.equal(await p.run(() => isSecureContext), where !== 'http');
    await p.click(...await p.find('Monitor', '#mic'));
    await until('policy error', () => inside(() => !!window.problem));
    assert.match(await inside(() => problem.join(' ')), where === 'http' ? /SecurityError.*HTTPS.*localhost/ : /NotAllowedError.*microphone.*Permissions-Policy/);
    assert(!await question()); assert.equal(await p.run(() => requests.length), 0);
  });
  await check(where + ': a sealed tool cannot start capture on load and declining never opens a device', async () => {
    assert.deepEqual(await inside(() => [origin, ...['microphone', 'camera', 'display-capture'].map((n) => document.featurePolicy.allowsFeature(n))]), ['null', false, false, false]);
    assert.deepEqual(await p.run(() => ['microphone', 'camera', 'display-capture'].map((n) => document.featurePolicy.allowsFeature(n))), [true, true, true]);
    assert.deepEqual(await inside(() => Promise.all(['microphone', 'camera', 'geolocation'].map(async (name) => (await navigator.permissions.query({ name })).state))), ['prompt', 'prompt', 'denied']);
    await inside(() => take('mic')); assert.equal(await inside(() => problem[0]), 'NotAllowedError');
    assert(!await question()); assert.equal(await p.run(() => requests.length), 0);
    const text = await press('mic'); assert.match(text, /microphone.*Monitor/); assert.doesNotMatch(text, /camera|Remember/);
    await answer(false); await until('refusal', () => inside(() => window.problem?.[0] === 'NotAllowedError'));
    assert.equal(await p.run(() => requests.length), 0);
  });
  await check(where + ': a live microphone reaches Web Audio and stops from the tool', async () => {
    if (where === 'web') await until('the offline worker has the audio worklet', () => p.run(async () => !!navigator.serviceWorker.controller && !!await caches.match('samples.js')));
    const requests = web.asked.filter((u) => u === '/samples.js').length;
    await press('mic'); await allowed(); assert.match(await live(), /microphone/);
    assert.deepEqual(await p.run(() => requests.at(-1)), ['getUserMedia', { audio: { echoCancellation: false }, video: false }]);
    await inside(() => {
      const context = window.audio = new AudioContext(), analyser = window.analyser = context.createAnalyser();
      context.createMediaStreamSource(input).connect(analyser); analyser.fftSize = 8192;
    });
    await until('non-silent input', () => inside(() => { const values = new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(values); return values.some((x) => Math.abs(x) > 0.001); }));
    await inside(() => { input.getTracks()[0].stop(); return audio.close(); }); await released();
    assert.equal(web.asked.filter((u) => u === '/samples.js').length, requests, 'the site receives no new worklet request when the microphone starts');
  }, 25_000);
  if (where === 'installing' || where === 'upgrading') return;
  if (where === 'extension') return check('leaving the canvas releases the source', async () => {
    await press('mic'); await allowed(); await p.run(() => app.canvas.leave()); await released();
  });
  if (where === 'localhost') await check('dictation waits for Allow once, stops on both sides and never opens a second microphone', async () => {
    // Chrome uses its own recognizer. Its external service is unreachable
    // in this profile: require actual audio startup, not a transcription.
    const before = await p.run(() => requests.length);
    assert.match(await press('dictate'), /microphone.*speech service/s);
    await inside(() => recognition.abort()); await released();
    await until('aborted', () => inside(() => problem?.[0] === 'aborted' && ended.includes('speech')));
    await press('dictate'); await answer(false);
    await until('declined', () => inside(() => problem?.[0] === 'not-allowed' && ended.includes('speech')));
    assert.equal(await p.run(() => requests.length), before);
    await press('dictate'); await answer(true);
    await until('native audio start', () => inside(() => listening));
    await inside(() => recognition.stop()); await released();
    await until('native end', () => inside(() => ended.includes('speech')));
    assert.equal(await p.run(() => requests.length), before + 1);
    await press('mic'); await allowed();
    await p.click(...await p.find('Monitor', '#dictate'));
    await until('native audio from the live recorder', () => inside(() => listening));
    assert(!await question());
    await inside(() => recognition.abort());
    await until('recognizer ended', () => inside(() => ended.includes('speech')));
    assert(await inside(() => input.active)); assert.equal(await p.run(() => requests.length), before + 2);
    await inside(() => { window.ended = []; window.listening = false; recognition.start(input.getAudioTracks()[0]); });
    await until('native audio from an explicit track', () => inside(() => listening));
    await stop(); await released();
    await until('both ended', () => inside(() => ended.includes('audio') && ended.includes('speech')));
  }, 25_000);
  if (where === 'localhost') await check('a denial by the browser is not retried and can be corrected without a reload', async () => {
    const before = await p.run(() => requests.length), origin = new URL(a.url).origin;
    const permission = (setting) => a.c.send('Browser.setPermission', { permission: { name: 'microphone' }, setting, origin });
    await permission('denied');
    try {
      await press('mic'); await answer(true);
      await until('browser denial', () => inside(() => window.problem?.[0] === 'NotAllowedError'));
      assert.match(await inside(() => problem[1]), /site permissions/);
      await released(); assert.equal(await p.run(() => requests.length), before + 1);
    } finally { await permission('granted'); }
    await press('mic'); await allowed(); await stop(); await released();
  }, 25_000);
  if (where === 'localhost') return check('the desktop server supports recording; refresh releases the microphone and never resumes it', async () => {
    await press('mic'); await allowed();
    await inside(() => {
      window.bytes = 0;
      const recorder = new MediaRecorder(input);
      recorder.ondataavailable = (e) => { bytes += e.data.size; };
      recorder.start(100);
    });
    await until('recorded bytes', () => inside(() => bytes > 0));
    await p.run(() => addEventListener('pagehide', () => { sessionStorage.released = !app.canvas.capture && opened.every((s) => !s.active); }));
    await p.afresh();
    await until('the tool returns', () => p.run(() => !!globalThis.app?.canvas.frames.get('_piece:monitor')?.seen));
    assert.equal(await p.run(() => sessionStorage.released), 'true');
    assert(!await live()); assert(!await question()); assert(!await inside(() => !!window.input));
    await a.fit(); await press('mic'); await answer(false);
  }, 30_000);
  await check('keyboard approval, one capture at a time, and Stop without a pointer', async () => {
    await p.goes('Monitor', '#mic'); await p.key('Enter');
    await until('the microphone question', question); await p.key('Escape');
    await until('at the question', () => p.run(() => document.activeElement.matches('.asks')));
    await p.key('Tab'); await p.key('Tab');
    assert.equal(await p.run(() => document.activeElement.textContent), 'Allow once');
    await p.key('Enter'); await until('approved by keyboard', () => inside(() => input.active));
    const n = await p.run(() => requests.length);
    await p.click(...await p.find('Monitor', '#video'));
    await until('no second source', () => inside(() => window.problem?.[0] === 'InvalidStateError'));
    assert(!await question()); assert.equal(await p.run(() => requests.length), n);
    const atStop = () => p.run(() => document.activeElement.matches('.capture button'));
    for (let i = 0; i < 20 && !await atStop(); i++) await p.key('Tab');
    assert(await atStop()); await p.key('Enter'); await released();
    await until('the microphone ended', () => inside(() => !input.active && ended.includes('audio')));
  });
  await check('camera and microphone: video frames reach the tool, stopping either one leaves only the other', async () => {
    assert.match(await press('both'), /microphone and camera/); await allowed();
    const width = await inside(async () => {
      const reader = new MediaStreamTrackProcessor({ track: input.getVideoTracks()[0] }).readable.getReader();
      try { const { value } = await reader.read(); const w = value.displayWidth; value.close(); return w; } finally { reader.cancel(); }
    });
    assert.equal(width, 320);
    await inside(() => input.getAudioTracks()[0].stop()); await until('only camera', async () => /Live: camera/.test(await live()));
    assert.deepEqual(await p.run(() => opened.at(-1).getTracks().map((t) => [t.kind, t.readyState]).sort()), [['audio', 'ended'], ['video', 'live']]);
    await stop(); await released(); await until('ended in the tool', () => inside(() => !input.active && ended.includes('video')));
  }, 25_000);
  await check('a late camera frame failure after stopping video leaves the approved microphone live', async () => {
    await p.run(() => {
      window.bitmap = createImageBitmap;
      window.createImageBitmap = () => new Promise((_, reject) => { window.frameFailed = () => reject(Error('Camera stopped')); });
    });
    try {
      await press('both'); await allowed();
      await until('in-flight camera frame', () => p.run(() => !!window.frameFailed));
      await inside(() => input.getVideoTracks()[0].stop());
      await until('only microphone', async () => /Live: microphone/.test(await live()));
      await p.run(() => frameFailed());
      assert.match(await live() ?? '', /Live: microphone/);
      assert(await inside(() => input.getAudioTracks()[0].readyState === 'live'));
    } finally {
      await p.run(() => { window.createImageBitmap = bitmap; app.canvas.capture?.stop(); }); await released();
    }
  });
  await check('only the display picker handles a screen request; browser Stop reaches the tool', async () => {
    const text = await press('screen'); assert.match(text, /screen/); assert.doesNotMatch(text, /microphone|camera/);
    await allowed(); assert.deepEqual(await p.run(() => requests.at(-1)), ['getDisplayMedia', { audio: false, video: true }]);
    await p.run(() => opened.at(-1).getVideoTracks()[0].dispatchEvent(new Event('ended')));
    await released(); await until('the display track ends', () => inside(() => !input.active && ended.includes('video')));
  });
  await check('renaming the tool withdraws a pending question before the device opens', async () => {
    const n = await p.run(() => requests.length); await press('mic');
    await p.run(() => app.space.set({ '_piece:monitor': { name: 'Changed' } }));
    await until('withdrawn', async () => !await question());
    assert.equal(await p.run(() => requests.length), n);
    await p.run(() => app.space.set({ '_piece:monitor': { name: 'Monitor' } }));
  });
  await check('a busy microphone retries once, then explains the failure and releases the capture slot', async () => {
    await p.run(() => {
      const d = navigator.mediaDevices; window.openMic = d.getUserMedia; window.tries = 0;
      d.getUserMedia = async () => { window.tries++; throw new DOMException('Busy', 'NotReadableError'); };
    });
    try {
      await press('mic'); await answer(true);
      await until('busy input', () => inside(() => !!window.problem)); await released();
      assert.equal(await p.run(() => window.tries), 2);
      assert.match(await inside(() => problem.join(' ')), /NotReadableError.*microphone.*sound settings/);
    } finally { await p.run(() => { navigator.mediaDevices.getUserMedia = openMic; }); }
  });
  await check('the browser can still decline, and there is a useful next step', async () => {
    await p.run(() => { const d = navigator.mediaDevices; window.openMic = d.getUserMedia; d.getUserMedia = () => Promise.reject(new DOMException('Denied', 'NotAllowedError')); });
    await press('video'); await answer(true);
    await until('the denial arrived', () => inside(() => !!window.problem)); await released();
    assert.match(await inside(() => problem.join(' ')), /NotAllowedError.*camera.*site permissions/);
  });
  await check('Stop during the browser question retires even a late stream', async () => {
    await p.run(() => { navigator.mediaDevices.getUserMedia = (options) => new Promise((resolve) => { window.late = () => resolve(openMic(options)); }); });
    await press('mic'); await answer(true); await until('pending', () => p.run(() => !!window.late));
    await stop(); await until('cancelled', () => inside(() => window.problem?.[0] === 'AbortError'));
    const n = await p.run(() => { navigator.mediaDevices.getUserMedia = openMic; late(); return opened.length; });
    await until('the browser finally answers', () => p.run((n) => opened.length > n, n)); await released();
  });
  await check('looking back stops live input even when the code is unchanged', async () => {
    await p.run(() => app.space.set({ 'entry:one': { text: 'Now' } }));
    await press('mic'); await allowed();
    await p.run(() => app.canvas.look(app.space.history.order().length - 1)); await released();
    await p.run(() => app.canvas.look(null)); await a.still();
    assert(!await live()); assert(!await question());
  });
  await check('changing the code closes a live microphone before a replacement takes over', async () => {
    await press('mic'); await allowed();
    await p.run(() => app.space.set({ '_piece:monitor': { code: '<h1>Changed</h1>' } })); await released();
    assert(!await question());
  });
}
const web = await host(), blocked = await host({ headers: { 'permissions-policy': 'microphone=()' } });
try {
  for (const [where, options] of [['web', { url: web.url, flags: flagsFor([], flags) }], ['blocked', { url: blocked.url, flags: flagsFor([], flags) }], ['extension', { flags, extension: fileURLToPath(new URL('../dist/extension', import.meta.url)) }]]) {
    const a = await visit('inputs-' + where, options);
    try { await exercise(a, where); } finally { await a.end(); }
  }
  // First visit, before a worker has control. A device choice must not cause
  // a new network request even then, or require a looser script policy.
  const fresh = await visit('inputs-installing', { url: web.url, flags: flagsFor([], flags), before: () => {
    if (window === top) Object.defineProperty(navigator, 'serviceWorker', { value: undefined });
  } });
  try { await exercise(fresh, 'installing'); } finally { await fresh.end(); }
  // A new worker may already have installed the files while the previous
  // one still controls the page. The old controller ignores probes.
  const upgrading = await visit('inputs-upgrading', { url: web.url, flags: flagsFor([], flags), before: () => {
    if (window === top) Object.defineProperty(navigator, 'serviceWorker', { value: { register: async () => {}, controller: { postMessage() {} } } });
  } });
  try {
    await upgrading.p.run(async () => { const c = await caches.open('canvas-installing'); await c.put('samples.js', new Response('')); });
    await exercise(upgrading, 'upgrading');
  } finally { await upgrading.end(); }
  await check('on a bare host even an iframe with microphone delegation cannot ask on behalf of the canvas', async () => {
    // Hosts with the normal frame-ancestors header never load the nested page.
    const bare = await host({ bare: true });
    try {
      const a = await visit('inputs-nested', { url: bare.url, flags: flagsFor([], flags) }), { p } = a;
      try {
        await p.run(async () => {
          const code = `<button style="position:fixed;inset:0" onclick="navigator.mediaDevices.getUserMedia({audio:true}).catch(e=>this.textContent=e.message)">Start</button>`;
          await app.space.set({ '_piece:board': { code } });
          const page = document.createElement('iframe'); page.id = 'nested'; page.allow = 'microphone'; page.src = location.href;
          page.style = 'position:fixed;inset:0;z-index:2000000;border:0;width:100vw;height:100vh'; document.body.append(page);
        });
        const board = () => p.run(async () => {
          const page = document.querySelector('#nested').contentWindow, frame = page.app?.canvas.frames.get('_piece:board');
          if (!frame?.seen || page.document.querySelector('#welcome')) return;
          const { x, y, width, height } = frame.el.getBoundingClientRect();
          return { x: x + width / 2, y: y + height / 2, text: (await frame.look())?.text, asking: !!page.app.canvas.capture };
        });
        const { x, y } = await until('the nested tool', board); await p.click(x, y);
        await until('asked to open a separate tab', async () => /own tab/.test((await board())?.text));
        assert.equal((await board()).asking, false);
      } finally { await a.end(); }
    } finally { await bare.stop(); }
  }, 30_000);
  // Do not auto-approve Chrome's UI here: exercise real per-origin grants and denials.
  const desktop = await visit('inputs-localhost', { flags: ['--use-fake-device-for-media-stream'] });
  try {
    await desktop.c.send('Browser.setPermission', { permission: { name: 'microphone' }, setting: 'granted', origin: new URL(desktop.url).origin });
    await exercise(desktop, 'localhost');
    // Plain HTTP over a network, not a localhost exception. Resolve only to the test server.
    const plain = await visit('inputs-http', { url: `http://machine.example:${desktop.home.port}/`, flags: flagsFor(['MAP machine.example 127.0.0.1'], flags) });
    try { await exercise(plain, 'http'); } finally { await plain.end(); }
  } finally { await desktop.end(); }
} finally { await web.stop(); await blocked.stop(); }
done();
