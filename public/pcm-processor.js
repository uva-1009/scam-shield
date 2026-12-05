class Pcm16kProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.chunkSamples = 1600;
    this.buffer = new Int16Array(this.chunkSamples);
    this.offset = 0;
    this.resampleCarry = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) {
      return true;
    }

    const channelData = input[0];
    const inRate = sampleRate || 16000;

    if (inRate === this.targetRate) {
      for (let i = 0; i < channelData.length; i++) {
        this.pushSample(channelData[i]);
      }
    } else {
      const ratio = inRate / this.targetRate;
      let pos = this.resampleCarry;
      while (pos < channelData.length) {
        const idx = Math.floor(pos);
        const frac = pos - idx;
        const s0 = channelData[idx] || 0;
        const s1 = channelData[Math.min(idx + 1, channelData.length - 1)] || s0;
        const interpolated = s0 + (s1 - s0) * frac;
        this.pushSample(interpolated);
        pos += ratio;
      }
      this.resampleCarry = pos - channelData.length;
    }

    return true;
  }

  pushSample(floatSample) {
    const clamped = Math.max(-1, Math.min(1, floatSample));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    this.buffer[this.offset++] = int16;

    if (this.offset >= this.chunkSamples) {
      const out = this.buffer.slice(0);
      let energySum = 0;
      for (let i = 0; i < out.length; i++) {
        const norm = out[i] / 32768;
        energySum += norm * norm;
      }
      const rms = Math.sqrt(energySum / out.length);
      this.port.postMessage({ pcm: out.buffer, rms }, [out.buffer]);
      this.offset = 0;
    }
  }
}

registerProcessor('pcm-16k-processor', Pcm16kProcessor);
