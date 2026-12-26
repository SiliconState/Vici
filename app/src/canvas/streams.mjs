// Inside a sealed tool. Only the samples from this request come through this
// port. Rebuild ordinary MediaStreamTracks for Web Audio, video and MediaRecorder.
function microphone({ rate }) {
  const context = new AudioContext(), destination = context.createMediaStreamDestination();
  let next = 0;
  return {
    track: destination.stream.getAudioTracks()[0],
    close: () => context.close(),
    write(samples) {
      const now = context.currentTime;
      if (next > now + 0.15) return; // stay live after a stall
      const block = context.createBuffer(samples.length, samples[0].length, rate);
      samples.forEach((channel, i) => block.copyToChannel(channel, i));
      if (next <= now) next = now + 0.04;
      const node = context.createBufferSource(); node.buffer = block;
      node.connect(destination); node.start(next); next += block.duration;
    },
  };
}

function picture({ width, height }) {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d', { alpha: false });
  return {
    track: canvas.captureStream().getVideoTracks()[0],
    write(image) {
      if (image.width !== canvas.width || image.height !== canvas.height) { canvas.width = image.width; canvas.height = image.height; }
      context.drawImage(image, 0, 0);
    },
  };
}

// track.stop() intentionally does not fire 'ended'. Dictation still needs
// to hear that the recorder released its track, in either direction.
const lifetimes = new WeakMap();
function receive({ pipe, audio, video }) {
  const sources = new Map(), stream = new MediaStream();
  const end = (kind, local = false) => {
    const source = sources.get(kind); if (!source) return;
    sources.delete(kind);
    const { track } = source, live = track.readyState === 'live';
    if (live) MediaStreamTrack.prototype.stop.call(track);
    source.close?.();
    lifetimes.get(track)?.abort();
    if (local) pipe.postMessage({ stop: kind });
    if (!sources.size) pipe.close();
    if (live && !local) track.dispatchEvent(new Event('ended'));
  };
  const stop = () => { pipe.postMessage('end'); for (const kind of sources.keys()) end(kind); pipe.close(); };
  function add(source) {
    const { track } = source, { kind } = track;
    sources.set(kind, source); stream.addTrack(track);
    if (kind === 'audio') lifetimes.set(track, new AbortController());
    track.stop = () => end(kind, true);
    track.addEventListener('ended', track.stop);
  }
  try {
    if (audio) add(microphone(audio));
    if (video) add(picture(video));
    pipe.onmessageerror = stop;
    pipe.addEventListener('close', stop);
    pipe.onmessage = ({ data }) => {
      if (data === 'end') return stop();
      if (data.ended) return end(data.ended);
      const kind = data.image ? 'video' : 'audio', source = sources.get(kind);
      try {
        if (!source || source.track.readyState === 'ended') return end(kind, true);
        source.write(data.image ?? data.samples); pipe.postMessage(kind);
      } catch { stop(); }
      finally { data.image?.close(); }
    };
    pipe.postMessage('ready');
    return stream;
  } catch (e) { stop(); throw e; }
}

// A permission query in an opaque frame describes direct access (always
// denied), not the one-shot choice offered by the canvas. Never reveal a
// saved site grant to the tool. All other queries belong to the browser.
function inputPermissions() {
  const permissions = navigator.permissions;
  if (!permissions?.query) return;
  const query = permissions.query.bind(permissions);
  const value = async (descriptor) => {
    const name = descriptor?.name;
    if (name !== 'microphone' && name !== 'camera') return query(descriptor);
    return Object.assign(new EventTarget(), { name, state: 'prompt', onchange: null });
  };
  Reflect.defineProperty(permissions, 'query', { value, writable: true, configurable: true });
}

// Native start() tries to open a device *in the sealed frame*. Give the
// recognizer the approved audio track instead. A recorder in the same tool
// may already have one; in that case it remains responsible for stopping it.
function dictation(getMic) {
  const Native = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;
  if (typeof Native !== 'function') return;
  class Dictation extends Native {
    #pending;
    #mic;
    #busy = false;
    #ended = () => this.abort();
    constructor() {
      super();
      // stop/abort can return before the last result and end event. An old
      // event must never release the next session's microphone.
      this.addEventListener('end', () => { this.#busy = false; this.#release(); });
      this.addEventListener('error', () => this.#release());
    }
    #release() {
      if (!this.#mic) return;
      const { track, owned } = this.#mic;
      this.#mic = null;
      lifetimes.get(track)?.signal.removeEventListener('abort', this.#ended);
      if (owned) track.stop();
    }
    #listen(track, owned) {
      const life = lifetimes.get(track)?.signal;
      this.#mic = { track, owned };
      try {
        life?.throwIfAborted();
        life?.addEventListener('abort', this.#ended, { once: true });
        super.start(track);
      } catch (e) {
        this.#release();
        throw e;
      }
    }
    start(track) {
      if (this.#busy) throw new DOMException('Already listening.', 'InvalidStateError');
      this.#busy = true;
      if (track !== undefined) {
        // An explicitly supplied canvas track is still subject to Stop.
        // Let native start validate other tracks and throw synchronously.
        try { this.#listen(track, false); } catch (e) { this.#busy = false; throw e; }
        return;
      }
      const pending = this.#pending = new AbortController();
      getMic(pending.signal).then(({ track, owned }) => {
        if (pending.signal.aborted && owned) track.stop();
        pending.signal.throwIfAborted();
        this.#pending = null;
        this.#listen(track, owned);
      }).catch((e) => {
        this.#pending = null;
        const error = pending.signal.aborted || e.name === 'AbortError' ? 'aborted' : e.name === 'NotAllowedError' ? 'not-allowed' : 'audio-capture';
        this.dispatchEvent(Object.assign(new Event('error'), { error, message: e.message }));
        this.dispatchEvent(new Event('end'));
      });
    }
    stop() { if (this.#pending) return this.#pending.abort(); super.stop(); this.#release(); }
    abort() { if (this.#pending) return this.#pending.abort(); super.abort(); this.#release(); }
  }
  for (const key of ['SpeechRecognition', 'webkitSpeechRecognition']) {
    if (globalThis[key]) Reflect.defineProperty(globalThis, key, { value: Dictation, writable: true, configurable: true });
  }
}

export function liveInputs(ask) {
  inputPermissions();
  // Some browsers hide the interface in sandboxed documents altogether. The
  // host checks availability before asking, including the secure-context rule.
  const devices = navigator.mediaDevices ?? {};
  // Hold on to this wrapper: WebKit can otherwise give the next read a
  // fresh MediaDevices object without the methods installed here.
  Reflect.defineProperty(navigator, 'mediaDevices', { value: devices, configurable: true });
  let mic;
  dictation(async (signal) => {
    if (mic?.readyState === 'live') return { track: mic, owned: false };
    const stream = receive(await ask(false, { audio: true }, signal));
    return { track: stream.getAudioTracks()[0], owned: true };
  });
  for (const method of ['getUserMedia', 'getDisplayMedia']) {
    const display = method === 'getDisplayMedia';
    const value = async (options) => {
      try {
        const stream = receive(await ask(display, options));
        if (!display && stream.getAudioTracks().length) mic = stream.getAudioTracks()[0];
        return stream;
      } catch (e) {
        if (e.name === 'TypeError') throw new TypeError(e.message);
        throw new DOMException(e.message, e.name);
      }
    };
    // A browser that won't let us supply a method must still run ordinary tools.
    Reflect.defineProperty(devices, method, { value, writable: true, configurable: true });
  }
}
