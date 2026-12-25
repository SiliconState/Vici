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

function receive({ pipe, audio, video }) {
  const sources = new Map(), stream = new MediaStream();
  const end = (kind, local = false) => {
    const source = sources.get(kind); if (!source) return;
    sources.delete(kind);
    const { track } = source, live = track.readyState === 'live';
    if (live) MediaStreamTrack.prototype.stop.call(track);
    source.close?.();
    if (local) pipe.postMessage({ stop: kind });
    if (!sources.size) pipe.close();
    if (live && !local) track.dispatchEvent(new Event('ended'));
  };
  const stop = () => { pipe.postMessage('end'); for (const kind of sources.keys()) end(kind); pipe.close(); };
  function add(source) {
    const { track } = source, { kind } = track;
    sources.set(kind, source); stream.addTrack(track);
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

export function liveInputs(ask) {
  // Some browsers hide the interface in sandboxed documents altogether. The
  // host checks availability before asking, including the secure-context rule.
  const devices = navigator.mediaDevices ?? {};
  // Hold on to this wrapper: WebKit can otherwise give the next read a
  // fresh MediaDevices object without the methods installed here.
  Reflect.defineProperty(navigator, 'mediaDevices', { value: devices, configurable: true });
  for (const method of ['getUserMedia', 'getDisplayMedia']) {
    const value = async (options) => {
      try { return receive(await ask(method === 'getDisplayMedia', options)); }
      catch (e) {
        if (e.name === 'TypeError') throw new TypeError(e.message);
        throw new DOMException(e.message, e.name);
      }
    };
    // A browser that won't let us supply a method must still run ordinary tools.
    Reflect.defineProperty(devices, method, { value, writable: true, configurable: true });
  }
}
