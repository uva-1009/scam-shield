import { isValidAudioDataUrl } from './safety';

/**
 * Synthesizes a gentle classic telephone ring chime via Web Audio API
 * for incoming calls and genuine put-through notifications.
 */
export function playPhoneRingChime(variant: 'incoming' | 'put_through' = 'incoming'): void {
  try {
    if (
      variant === 'put_through' &&
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      navigator.vibrate([200, 120, 200]);
    }
  } catch {
    // Ignore vibration errors
  }

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes =
      variant === 'put_through'
        ? [
            { start: 0, freq: 523.25, duration: 0.22 },
            { start: 0.25, freq: 659.25, duration: 0.22 },
            { start: 0.5, freq: 783.99, duration: 0.35 },
          ]
        : [
            { start: 0, freq: 440, duration: 0.35 },
            { start: 0.45, freq: 480, duration: 0.35 },
          ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);
      gain.gain.setValueAtTime(0.001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.18, now + note.start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + note.start + note.duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.03);
    }

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1200);
  } catch {
    // Ignore autoplay restrictions
  }
}

/**
 * Plays a gentle, unmistakable soft alarm chime (warm sine tones with soft fade
 * envelopes) plus subtle haptic feedback so elderly users are alerted calmly.
 */
export function triggerScamAlertFeedback(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([220, 140, 220]);
    }
  } catch {
    // Ignore vibration errors
  }

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    // Soft two-chime descending alert (F5 -> D5, repeated gently)
    const tones = [
      { start: 0, freq: 698.46, duration: 0.24 },
      { start: 0.26, freq: 587.33, duration: 0.3 },
      { start: 0.64, freq: 698.46, duration: 0.24 },
      { start: 0.9, freq: 587.33, duration: 0.34 },
    ];

    for (const tone of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(tone.freq, now + tone.start);
      gain.gain.setValueAtTime(0.0001, now + tone.start);
      gain.gain.linearRampToValueAtTime(0.14, now + tone.start + 0.045);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + tone.start + tone.duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + tone.start);
      osc.stop(now + tone.start + tone.duration + 0.04);
    }

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1500);
  } catch {
    // Ignore audio context errors
  }
}

/**
 * Plays a saved 5-second Grandchild's voice recording from localStorage.
 * Resolves true if played cleanly, false otherwise so caller can fall back to TTS.
 */
export function playSavedGrandchildVoice(dataUrl: string | null): Promise<boolean> {
  if (!dataUrl || !isValidAudioDataUrl(dataUrl)) {
    return Promise.resolve(false);
  }
  return new Promise<boolean>((resolve) => {
    try {
      const audio = new Audio(dataUrl);
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        resolve(ok);
      };
      audio.onended = () => finish(true);
      audio.onerror = () => finish(false);
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => finish(false));
      }
      window.setTimeout(() => finish(true), 8000);
    } catch {
      resolve(false);
    }
  });
}
