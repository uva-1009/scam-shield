import { bytesToBase64 } from './pcm';
import { shouldStopForSilence } from './safety';

export interface RecordedAudioClip {
  base64: string;
  mimeType: string;
}

export function pickSupportedRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  return bytesToBase64(new Uint8Array(buffer));
}

function computeRms(data: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < data.length; i += 1) {
    const centered = (data[i] - 128) / 128;
    sum += centered * centered;
  }
  return Math.sqrt(sum / Math.max(1, data.length));
}

/**
 * Records continuous microphone audio in standalone 8-second MediaRecorder chunks
 * so every chunk has valid container headers for Gemini multimodal audio analysis.
 */
export class ChunkedCallRecorder {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private recorder: MediaRecorder | null = null;
  private chunkTimer: number | null = null;
  private levelTimer: number | null = null;
  private running = false;

  async start(params: {
    chunkDurationMs?: number;
    onChunk: (clip: RecordedAudioClip) => void;
    onMicLevel?: (rms: number) => void;
    onCountdown?: (secondsRemaining: number) => void;
    onError?: (message: string) => void;
  }): Promise<void> {
    this.stop();

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new Error('Microphone recording is not supported in this browser.');
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        channelCount: 1,
      },
    });
    this.stream = stream;
    this.running = true;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const audioCtx = new AudioCtx();
    this.audioCtx = audioCtx;
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    this.analyser = analyser;

    const chunkMs = params.chunkDurationMs ?? 8000;
    const mimeType = pickSupportedRecorderMimeType();
    let cycleStartedAt = Date.now();
    const timeDomainData = new Uint8Array(analyser.fftSize);

    this.levelTimer = window.setInterval(() => {
      if (!this.running || !this.analyser) return;
      this.analyser.getByteTimeDomainData(timeDomainData);
      params.onMicLevel?.(computeRms(timeDomainData));
      const elapsed = Date.now() - cycleStartedAt;
      const remaining = Math.max(1, Math.ceil((chunkMs - elapsed) / 1000));
      params.onCountdown?.(remaining);
    }, 150);

    const startNextSegment = () => {
      if (!this.running || !this.stream) return;
      cycleStartedAt = Date.now();

      const chunks: Blob[] = [];
      let recorder: MediaRecorder;
      try {
        recorder = mimeType
          ? new MediaRecorder(this.stream, { mimeType })
          : new MediaRecorder(this.stream);
      } catch (err) {
        params.onError?.(err instanceof Error ? err.message : 'Unable to start audio recorder.');
        this.stop();
        return;
      }

      this.recorder = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        if (chunks.length > 0) {
          const finalMime = recorder.mimeType || mimeType || 'audio/webm';
          const blob = new Blob(chunks, { type: finalMime });
          if (blob.size > 200) {
            try {
              const base64 = await blobToBase64(blob);
              params.onChunk({ base64, mimeType: finalMime });
            } catch {
              // Ignore encoding errors on shutdown
            }
          }
        }
      };

      recorder.start();

      this.chunkTimer = window.setTimeout(() => {
        if (this.recorder === recorder && recorder.state === 'recording') {
          try {
            recorder.stop();
          } catch {
            // Ignore stop error
          }
        }
        if (this.running) {
          startNextSegment();
        }
      }, chunkMs);
    };

    startNextSegment();
  }

  stop(): void {
    this.running = false;
    if (this.chunkTimer !== null) {
      window.clearTimeout(this.chunkTimer);
      this.chunkTimer = null;
    }
    if (this.levelTimer !== null) {
      window.clearInterval(this.levelTimer);
      this.levelTimer = null;
    }
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        // Ignore
      }
    }
    this.recorder = null;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
  }
}

/**
 * Push-to-talk + 1.5s silence-detection turn recorder for Simple Decoy mode.
 */
export class SilenceTurnRecorder {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private activeRecorder: MediaRecorder | null = null;
  private pollTimer: number | null = null;
  private activeCancel: (() => void) | null = null;

  private async ensureMic(): Promise<void> {
    if (this.stream && this.analyser) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new Error('Microphone recording is not supported in this browser.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        channelCount: 1,
      },
    });
    this.stream = stream;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const audioCtx = new AudioCtx();
    this.audioCtx = audioCtx;
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    this.analyser = analyser;
  }

  async recordTurn(params: {
    silenceDurationMs?: number;
    maxTurnMs?: number;
    speechThreshold?: number;
    onMicLevel?: (rms: number) => void;
  }): Promise<RecordedAudioClip | null> {
    await this.ensureMic();
    if (!this.stream || !this.analyser) return null;
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }

    const silenceDurationMs = params.silenceDurationMs ?? 1500;
    const maxTurnMs = params.maxTurnMs ?? 20000;
    const speechThreshold = params.speechThreshold ?? 0.022;
    const mimeType = pickSupportedRecorderMimeType();

    return new Promise<RecordedAudioClip | null>((resolve) => {
      if (!this.stream || !this.analyser) {
        resolve(null);
        return;
      }

      const chunks: Blob[] = [];
      const recorder = mimeType
        ? new MediaRecorder(this.stream, { mimeType })
        : new MediaRecorder(this.stream);
      this.activeRecorder = recorder;

      let settled = false;
      let cancelled = false;
      const turnStartedAtMs = Date.now();
      let lastSpeechAtMs: number | null = null;
      const timeDomainData = new Uint8Array(this.analyser.fftSize);

      const cleanupTimers = () => {
        if (this.pollTimer !== null) {
          window.clearInterval(this.pollTimer);
          this.pollTimer = null;
        }
      };

      this.activeCancel = () => {
        cancelled = true;
        cleanupTimers();
        if (recorder.state === 'recording') {
          try {
            recorder.stop();
          } catch {
            // Ignore
          }
        }
        if (!settled) {
          settled = true;
          resolve(null);
        }
      };

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        cleanupTimers();
        if (this.activeRecorder === recorder) {
          this.activeRecorder = null;
        }
        if (settled) return;
        settled = true;

        if (cancelled || chunks.length === 0) {
          resolve(null);
          return;
        }
        const finalMime = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type: finalMime });
        if (blob.size <= 200) {
          resolve(null);
          return;
        }
        try {
          const base64 = await blobToBase64(blob);
          resolve({ base64, mimeType: finalMime });
        } catch {
          resolve(null);
        }
      };

      recorder.start();

      this.pollTimer = window.setInterval(() => {
        if (!this.analyser || recorder.state !== 'recording') return;
        this.analyser.getByteTimeDomainData(timeDomainData);
        const rms = computeRms(timeDomainData);
        params.onMicLevel?.(rms);

        const nowMs = Date.now();
        if (rms >= speechThreshold) {
          lastSpeechAtMs = nowMs;
        }

        if (
          shouldStopForSilence({
            nowMs,
            turnStartedAtMs,
            lastSpeechAtMs,
            silenceDurationMs,
            maxTurnMs,
          })
        ) {
          this.finishTurnNow();
        }
      }, 80);
    });
  }

  finishTurnNow(): void {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.activeRecorder && this.activeRecorder.state === 'recording') {
      try {
        this.activeRecorder.stop();
      } catch {
        // Ignore
      }
    }
  }

  release(): void {
    if (this.activeCancel) {
      const cancel = this.activeCancel;
      this.activeCancel = null;
      cancel();
    }
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.activeRecorder = null;
  }
}
