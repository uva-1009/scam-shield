import { base64ToBytes } from './pcm';
import type { LanguageCode } from '../types';

const SPEECH_LOCALES: Record<LanguageCode, string> = {
  en: 'en-SG',
  zh: 'zh-SG',
  ms: 'ms-MY',
  ta: 'ta-SG',
  yue: 'zh-HK',
  nan: 'zh-TW',
};

export type TtsVoiceStyle = 'warning' | 'auntie';

export class TtsSpeechController {
  private currentAudio: HTMLAudioElement | null = null;
  private currentObjectUrl: string | null = null;
  private abortController: AbortController | null = null;
  private activeResolve: (() => void) | null = null;

  stop(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.src = '';
      } catch {
        // Ignore
      }
      this.currentAudio = null;
    }
    if (this.currentObjectUrl) {
      URL.revokeObjectURL(this.currentObjectUrl);
      this.currentObjectUrl = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    if (this.activeResolve) {
      const resolve = this.activeResolve;
      this.activeResolve = null;
      resolve();
    }
  }

  async speak(
    text: string,
    language: LanguageCode,
    voiceStyle: TtsVoiceStyle
  ): Promise<'gemini-tts' | 'browser-tts' | 'skipped'> {
    this.stop();
    const cleanText = text.trim();
    if (!cleanText) return 'skipped';

    const abortController = new AbortController();
    this.abortController = abortController;

    // 1. Try server-side gemini-3.8-flash-tts first
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: cleanText, language, voiceStyle }),
        signal: abortController.signal,
      });

      if (res.ok) {
        const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
        if (data.audioBase64 && !abortController.signal.aborted) {
          const played = await this.playWavBase64(data.audioBase64, data.mimeType || 'audio/wav');
          if (played) {
            return 'gemini-tts';
          }
        }
      }
    } catch {
      if (abortController.signal.aborted) {
        return 'skipped';
      }
      // Fall through cleanly to browser speechSynthesis
    }

    if (abortController.signal.aborted) {
      return 'skipped';
    }

    // 2. Fallback to browser speechSynthesis
    await this.speakWithBrowserSynthesis(cleanText, language, voiceStyle);
    return 'browser-tts';
  }

  private playWavBase64(base64: string, mimeType: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      try {
        const bytes = base64ToBytes(base64);
        const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });
        const url = URL.createObjectURL(blob);
        this.currentObjectUrl = url;

        const audio = new Audio(url);
        this.currentAudio = audio;

        let finished = false;
        const finish = (ok: boolean) => {
          if (finished) return;
          finished = true;
          this.activeResolve = null;
          if (this.currentAudio === audio) {
            this.currentAudio = null;
          }
          if (this.currentObjectUrl === url) {
            URL.revokeObjectURL(url);
            this.currentObjectUrl = null;
          }
          resolve(ok);
        };

        this.activeResolve = () => finish(true);
        audio.onended = () => finish(true);
        audio.onerror = () => finish(false);

        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => finish(false));
        }
      } catch {
        resolve(false);
      }
    });
  }

  private speakWithBrowserSynthesis(
    text: string,
    language: LanguageCode,
    voiceStyle: TtsVoiceStyle
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        resolve();
        return;
      }

      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        const targetLocale = SPEECH_LOCALES[language] || 'en-SG';
        utterance.lang = targetLocale;
        utterance.rate = voiceStyle === 'auntie' ? 0.84 : 0.92;
        utterance.pitch = voiceStyle === 'auntie' ? 0.92 : 1.0;

        const voices = window.speechSynthesis.getVoices();
        if (voices.length > 0) {
          const langPrefix = targetLocale.split('-')[0].toLowerCase();
          const matching = voices.filter((v) => v.lang.toLowerCase().startsWith(langPrefix));
          const preferred =
            matching.find((v) => /female|samantha|tingting|meijia|google|karen|moira/i.test(v.name)) ||
            matching[0];
          if (preferred) {
            utterance.voice = preferred;
          }
        }

        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          this.activeResolve = null;
          resolve();
        };

        this.activeResolve = finish;
        utterance.onend = finish;
        utterance.onerror = finish;

        // Safety timeout in case a headless browser never fires onend
        const maxWaitMs = Math.max(4000, Math.min(25000, text.length * 140));
        window.setTimeout(finish, maxWaitMs);

        window.speechSynthesis.speak(utterance);
      } catch {
        resolve();
      }
    });
  }
}
