// The tool has no origin. An iframe allow list cannot give it a microphone, and
// dropping the seal would give it the canvas too. Only this page opens a source.
const fail = (text, name = 'NotAllowedError') => new DOMException(text, name);
const stopped = () => fail('Capture stopped.', 'AbortError');
const release = (stream) => stream?.getTracks().forEach((t) => t.stop());

// No device inventory, pan/tilt controls or legacy screen-source constraints.
// A screen always comes from the browser's own picker, never getUserMedia.
function constraints(value, allowed) {
  if (value == null || typeof value === 'boolean') return !!value;
  if (typeof value !== 'object') throw TypeError('Choose audio or video.');
  const options = {};
  for (const key of allowed) if (Object.hasOwn(value, key)) options[key] = value[key];
  return options;
}

/** One in-flight picture at a time, even if the tool hangs. ImageBitmap can
 * cross the origin boundary; Chrome's video tracks and VideoFrames cannot. */
async function pictures(track, port, signal, stop) {
  const video = document.createElement('video');
  video.muted = video.playsInline = true;
  video.srcObject = new MediaStream([track]);
  signal.addEventListener('abort', () => { video.pause(); video.srcObject = null; });
  await video.play();
  let pending = false;
  const send = async () => {
    if (signal.aborted) return;
    try {
      const image = await createImageBitmap(video);
      if (signal.aborted) image.close();
      else { pending = false; port.postMessage({ image }, [image]); }
    } catch { stop(); }
  };
  return { settings: { width: video.videoWidth, height: video.videoHeight }, next() {
    if (pending || signal.aborted) return;
    pending = true;
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(send);
    else setTimeout(send, 40);
  } };
}

// The current page may have an older worker, or none on the first visit.
// Ask the controller, not the network, whether it can serve the worklet.
async function installedHere() {
  if (location.protocol === 'chrome-extension:') return true;
  try {
    const sw = navigator.serviceWorker, worker = sw?.controller;
    if (!worker) return false;
    const { port1, port2 } = new MessageChannel();
    return await new Promise((resolve) => {
      const end = (ok) => { clearTimeout(timer); port1.close(); resolve(ok); };
      const timer = setTimeout(() => end(false), 500);
      port1.onmessage = ({ data }) => end(data === true && sw.controller === worker);
      worker.postMessage({ op: 'canvas-samples?' }, [port2]);
    });
  } catch { return false; }
}

/** A worklet with no speaker output. The next batch depends on the tool
 * having taken an earlier one, not on how fast the microphone runs. */
async function sounds(track, port, signal, stop) {
  const context = new AudioContext();
  signal.addEventListener('abort', () => context.close());
  await context.resume();
  const local = await installedHere();
  signal.throwIfAborted();
  const installed = local && context.audioWorklet && await context.audioWorklet.addModule('samples.js').then(() => true, () => false);
  signal.throwIfAborted();
  let pending = 0, node;
  const send = (data) => {
    if (signal.aborted) return;
    pending++; port.postMessage({ samples: data }, data.map((a) => a.buffer));
  };
  if (installed) {
    node = new AudioWorkletNode(context, 'samples', { numberOfOutputs: 0 });
    node.onprocessorerror = stop;
    node.port.onmessage = ({ data }) => send(data);
  } else {
    // Fallback on the main thread. The output buffer stays silent.
    if (!context.createScriptProcessor) throw fail('Reload the canvas to finish installing audio input.', 'NotSupportedError');
    const channels = track.getSettings().channelCount === 1 ? 1 : 2;
    node = context.createScriptProcessor(1024, channels, 1);
    node.onaudioprocess = ({ inputBuffer }) => {
      if (pending < 4) send(Array.from({ length: channels }, (_, i) => inputBuffer.getChannelData(i).slice()));
    };
    node.connect(context.destination);
  }
  context.createMediaStreamSource(new MediaStream([track])).connect(node);
  return { settings: { rate: context.sampleRate }, next() {
    if (pending) { pending--; node.port?.postMessage(0); }
  } };
}

/** A new choice for each stream, even for our own tools. Nothing in grants,
 * history or a restored session counts as a yes. The person can stop the
 * source on this side even if the tool no longer answers. */
export async function inputFor(frame, display, options) {
  const { host, name } = frame, devices = navigator.mediaDevices;
  const current = () => !frame.dead && !host.gone && !host.looking && !frame.past && !frame.quiet && !frame.trial && !frame.poke &&
    host.frames.get(frame.id) === frame && frame.el.isConnected && frame.name === name && host.piece(frame.id)?.code === frame.code;
  if (!current() || document.hidden || !frame.seen || !frame.lastInput || Date.now() - frame.lastInput > 5000 || navigator.userActivation?.isActive === false || frame.usedInput === frame.lastInput)
    throw fail('Press a button in the open tool to start live input.');
  if (host.capture) throw fail('Stop the current input first. You can request microphone and camera together.', 'InvalidStateError');
  frame.usedInput = frame.lastInput;
  const audio = constraints(options?.audio, ['channelCount', 'echoCancellation', 'noiseSuppression', 'autoGainControl', 'sampleRate']),
    video = constraints(display ? options?.video ?? true : options?.video, display ? ['width', 'height', 'frameRate'] : ['width', 'height', 'frameRate', 'facingMode']);
  if (display ? !video : !audio && !video) throw TypeError(display ? 'Screen capture needs video.' : 'Choose audio or video.');
  const names = (mic, cam) => [mic && (display ? 'shared sound' : 'microphone'), cam && (display ? 'screen' : 'camera')].filter(Boolean).join(' and ');
  const input = names(audio, video), method = display ? 'getDisplayMedia' : 'getUserMedia';
  const blocked = (text, name) => { host.note(text); throw fail(text, name); };
  if (window !== top) blocked('Open the canvas in its own tab to use live input.');
  if (!isSecureContext) blocked('Open the canvas over HTTPS or on localhost for live input.', 'SecurityError');
  if (!devices?.[method] || (audio && !window.AudioWorkletNode) || (video && !window.createImageBitmap)) blocked(`This browser cannot share your ${input} here.`, 'NotSupportedError');
  const policy = document.permissionsPolicy ?? document.featurePolicy;
  for (const key of display ? ['display-capture'] : [audio && 'microphone', video && 'camera']) {
    if (key && policy?.allowsFeature && (!policy.features || policy.features().includes(key)) && !policy.allowsFeature(key))
      blocked(`This page blocks ${key}. Ask the site administrator to permit it for the canvas in Permissions-Policy.`);
  }
  const { by, change } = host.whose(frame), cancel = new AbortController(), { signal } = cancel;
  const sources = new Map(), label = name.slice(0, 64);
  let stream, card, port, timer;
  const stop = () => {
    if (signal.aborted) return;
    cancel.abort(stopped()); clearTimeout(timer); card?.remove();
    release(stream); for (const x of sources.values()) x.abort.abort(); sources.clear();
    port?.postMessage('end'); port?.close(); host.capture = null;
  };
  const check = () => { if (!current() || host.whose(frame).change !== change) stop(); };
  host.capture = { frame, check, stop };
  try {
    const yes = await host.ask({ frame, signal, title: `Share your ${input} with “${label}”?`, yes: 'Allow once',
      who: host.space.isMe(by) ? null : host.nameOf(by),
      text: 'Only allow a tool you trust. It can record or share what it receives with others on this canvas. Stop ends live access, not earlier recordings.' });
    if (!yes) throw fail('Live input was not allowed.');
    check(); signal.throwIfAborted();
    if (document.hidden) throw stopped();
    const status = document.createElement('span'), button = document.createElement('button');
    card = document.createElement('div'); card.className = 'card note capture';
    status.textContent = `Waiting for ${input} · ${label}`; status.role = 'status';
    button.textContent = 'Stop'; button.onclick = stop;
    card.append(status, button); host.cards.append(card);
    const cancelled = new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason), { once: true }));
    // A browser prompt cannot be withdrawn. A late yes must still close every track.
    const opened = devices[method]({ audio, video }).then((s) => { if (signal.aborted) release(s); else stream = s; });
    await Promise.race([opened, cancelled]); check(); signal.throwIfAborted();
    timer = setTimeout(stop, 15_000); // a device or tool that never starts must not stay on
    const channel = new MessageChannel(), result = { pipe: channel.port2 };
    port = channel.port1;
    const show = () => { status.textContent = `Live: ${names(sources.has('audio'), sources.has('video'))} · ${label}`; };
    const end = (kind) => {
      const x = sources.get(kind); if (!x) return;
      if (sources.size === 1 || (display && kind === 'video')) return stop();
      x.track.stop(); x.abort.abort(); sources.delete(kind); show(); port.postMessage({ ended: kind });
    };
    const starts = stream.getTracks().map(async (track) => {
      const kind = track.kind;
      if (!(kind === 'audio' ? audio : video) || track.readyState !== 'live') throw stopped();
      const x = { track, abort: new AbortController() }; sources.set(kind, x);
      track.onended = stop;
      const source = await (kind === 'video' ? pictures : sounds)(track, port, x.abort.signal, stop);
      x.next = source.next; result[kind] = source.settings;
    });
    if (!starts.length) throw stopped();
    await Promise.race([Promise.all(starts), cancelled]); check(); signal.throwIfAborted(); show();
    port.onmessageerror = stop;
    port.addEventListener('close', stop);
    port.onmessage = ({ data }) => {
      if (data === 'ready') { clearTimeout(timer); sources.get('video')?.next(); }
      else if (data === 'end') stop();
      else if (data?.stop) end(data.stop);
      else sources.get(data)?.next();
    };
    return result;
  } catch (e) {
    stop();
    if (card && e.name === 'NotAllowedError') blocked(`The browser did not share your ${input}. Check site permissions and system privacy settings, or try again.`);
    throw e;
  }
}
