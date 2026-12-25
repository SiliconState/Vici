// AudioWorklet on the canvas, never in the tool. Forward small batches of the
// person's input, with no speaker output and no backlog if the page stalls.
class Samples extends AudioWorkletProcessor {
  constructor() {
    super();
    this.used = this.waiting = 0;
    this.port.onmessage = () => this.waiting--;
  }
  process([input]) {
    if (!input.length || this.waiting >= 4) return true;
    const count = input[0].length;
    for (let i = 0; i < count && this.waiting < 4;) {
      if (!this.used) this.batch = input.slice(0, 2).map(() => new Float32Array(1024));
      const n = Math.min(count - i, 1024 - this.used);
      for (const [j, channel] of this.batch.entries()) if (input[j]) channel.set(input[j].subarray(i, i + n), this.used);
      this.used += n; i += n;
      if (this.used === 1024) {
        this.port.postMessage(this.batch, this.batch.map((x) => x.buffer));
        this.waiting++; this.used = 0;
      }
    }
    return true;
  }
}
registerProcessor('samples', Samples);
