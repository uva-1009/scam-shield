import { base64ToBytes, bytesToBase64, int16PcmToFloat32 } from './pcm';
import { buildSafeDecoyPayload } from './safety';
import type {
  EvidenceItem,
  LanguageCode,
  LiveSessionMode,
  PutThroughPayload,
  RiskUpdatePayload,
  TranscriptEntry,
} from '../types';

export interface LiveSessionCallbacks {
  onReady?: (info: { mode: LiveSessionMode; model: string }) => void;
  onInputTranscript?: (text: string) => void;
  onOutputTranscript?: (text: string) => void;
  onRiskUpdate?: (payload: RiskUpdatePayload) => void;
  onPutThrough?: (payload: PutThroughPayload) => void;
  onEvidence?: (item: Omit<EvidenceItem, 'id' | 'timestamp'>) => void;
  onMicLevel?: (rms: number) => void;
  onError?: (message: string) => void;
  onClosed?: () => void;
}

export class LiveAudioController {
  private ws: WebSocket | null = null;
  private mediaStream: MediaStream | null = null;
  private inputCtx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private outputCtx: AudioContext | null = null;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private stopped = false;

  async start(params: {
    mode: LiveSessionMode;
    language: LanguageCode;
    transcript?: TranscriptEntry[];
    callbacks: LiveSessionCallbacks;
  }): Promise<void> {
    this.stop();
    this.stopped = false;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Microphone capture is not available in this browser.');
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        channelCount: 1,
      },
    });
    if (this.stopped) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.mediaStream = stream;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

    // Prepare 24 kHz output AudioContext upfront so both Screener Assistant and Decoy Auntie play gaplessly
    const outputCtx = new AudioCtx({ sampleRate: 24000 });
    this.outputCtx = outputCtx;
    if (outputCtx.state === 'suspended') {
      await outputCtx.resume();
    }
    this.nextStartTime = outputCtx.currentTime;

    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${wsProtocol}//${window.location.host}/ws/live`;

    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Live connection timed out.'));
        }
      }, 15000);

      ws.onopen = () => {
        if (this.stopped) {
          ws.close();
          return;
        }
        if (params.mode === 'decoy') {
          const safeDecoy = buildSafeDecoyPayload({
            language: params.language,
            transcript: params.transcript ?? [],
          });
          ws.send(
            JSON.stringify({
              type: 'start',
              mode: 'decoy',
              language: safeDecoy.language,
              transcript: (params.transcript ?? []).map((entry) => ({
                id: entry.id,
                speaker: entry.speaker,
                text: entry.text,
                timestamp: entry.timestamp,
              })),
            })
          );
        } else {
          ws.send(
            JSON.stringify({
              type: 'start',
              mode: 'screener',
              language: params.language,
            })
          );
        }
      };

      ws.onmessage = (event) => {
        if (this.stopped) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }

        if (msg.type === 'ready') {
          if (!settled) {
            settled = true;
            window.clearTimeout(timeout);
            resolve();
          }
          params.callbacks.onReady?.({
            mode: (msg.mode as LiveSessionMode) || params.mode,
            model: String(msg.model ?? ''),
          });
          return;
        }

        if (msg.type === 'error') {
          const errMsg = String(msg.message ?? 'Live mode connection failed.');
          if (!settled) {
            settled = true;
            window.clearTimeout(timeout);
            reject(new Error(errMsg));
          } else {
            params.callbacks.onError?.(errMsg);
          }
          return;
        }

        if (msg.type === 'input_transcript' && typeof msg.text === 'string') {
          params.callbacks.onInputTranscript?.(msg.text);
          return;
        }

        if (msg.type === 'output_transcript' && typeof msg.text === 'string') {
          params.callbacks.onOutputTranscript?.(msg.text);
          return;
        }

        if (msg.type === 'risk_update' && msg.data) {
          params.callbacks.onRiskUpdate?.(msg.data as RiskUpdatePayload);
          return;
        }

        if (msg.type === 'put_through' && msg.data) {
          params.callbacks.onPutThrough?.(msg.data as PutThroughPayload);
          return;
        }

        if (msg.type === 'evidence' && msg.data) {
          params.callbacks.onEvidence?.(msg.data as Omit<EvidenceItem, 'id' | 'timestamp'>);
          return;
        }

        if (msg.type === 'audio' && typeof msg.data === 'string') {
          this.playPcm24kChunk(msg.data);
          return;
        }

        if (msg.type === 'interrupted') {
          this.clearAudioQueue();
          return;
        }

        if (msg.type === 'closed') {
          if (!settled) {
            settled = true;
            window.clearTimeout(timeout);
            reject(new Error('Live session closed before becoming ready.'));
          } else {
            params.callbacks.onClosed?.();
          }
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          reject(new Error('Could not reach the Live Audio server.'));
        } else if (!this.stopped) {
          params.callbacks.onError?.('Live Audio connection interrupted.');
        }
      };

      ws.onclose = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          reject(new Error('Live Audio connection closed unexpectedly.'));
        } else if (!this.stopped) {
          params.callbacks.onClosed?.();
        }
      };
    });

    if (this.stopped) return;

    const inputCtx = new AudioCtx({ sampleRate: 16000 });
    this.inputCtx = inputCtx;
    if (inputCtx.state === 'suspended') {
      await inputCtx.resume();
    }

    await inputCtx.audioWorklet.addModule('/pcm-processor.js');
    if (this.stopped) return;

    const source = inputCtx.createMediaStreamSource(stream);
    const workletNode = new AudioWorkletNode(inputCtx, 'pcm-16k-processor');
    this.workletNode = workletNode;

    const silentGain = inputCtx.createGain();
    silentGain.gain.value = 0;

    source.connect(workletNode);
    workletNode.connect(silentGain);
    silentGain.connect(inputCtx.destination);

    workletNode.port.onmessage = (event: MessageEvent<{ pcm: ArrayBuffer; rms: number }>) => {
      if (this.stopped || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return;
      }
      const { pcm, rms } = event.data;
      params.callbacks.onMicLevel?.(rms);
      const base64 = bytesToBase64(new Uint8Array(pcm));
      this.ws.send(JSON.stringify({ type: 'audio', data: base64 }));
    };
  }

  private playPcm24kChunk(base64Pcm: string): void {
    if (!this.outputCtx || this.stopped) return;
    try {
      if (this.outputCtx.state === 'suspended') {
        this.outputCtx.resume().catch(() => {});
      }
      const bytes = base64ToBytes(base64Pcm);
      const floats = int16PcmToFloat32(bytes);
      if (floats.length === 0) return;

      const audioBuffer = this.outputCtx.createBuffer(1, floats.length, 24000);
      audioBuffer.copyToChannel(floats, 0);

      const source = this.outputCtx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(this.outputCtx.destination);

      const now = this.outputCtx.currentTime;
      const startAt = Math.max(now + 0.02, this.nextStartTime);
      source.start(startAt);
      this.nextStartTime = startAt + audioBuffer.duration;

      this.activeSources.add(source);
      source.onended = () => {
        this.activeSources.delete(source);
      };
    } catch {
      // Ignore malformed audio frames
    }
  }

  private clearAudioQueue(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // Ignore already stopped sources
      }
    }
    this.activeSources.clear();
    if (this.outputCtx) {
      this.nextStartTime = this.outputCtx.currentTime;
    }
  }

  sayGoodbye(): void {
    if (this.stopped || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    try {
      this.ws.send(JSON.stringify({ type: 'goodbye' }));
    } catch {
      // Ignore send errors if socket is already closing
    }
  }

  stop(): void {
    this.stopped = true;
    this.clearAudioQueue();

    if (this.workletNode) {
      try {
        this.workletNode.port.onmessage = null;
        this.workletNode.disconnect();
      } catch {
        // Ignore
      }
      this.workletNode = null;
    }

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }

    if (this.inputCtx) {
      this.inputCtx.close().catch(() => {});
      this.inputCtx = null;
    }

    if (this.outputCtx) {
      this.outputCtx.close().catch(() => {});
      this.outputCtx = null;
    }

    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'stop' }));
        }
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
  }
}
