import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Mic, Play, RotateCcw, Square, Trash2 } from 'lucide-react';
import type { UiStrings } from '../utils/i18n';
import { playSavedGrandchildVoice } from '../utils/audioAlert';
import { bytesToBase64 } from '../utils/pcm';

interface GrandchildVoicePanelProps {
  savedVoiceUrl: string | null;
  strings: UiStrings;
  onSaveVoice: (dataUrl: string) => void;
  onRemoveVoice: () => void;
}

const MAX_RECORD_SECONDS = 5;

function pickVoiceMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

export function GrandchildVoicePanel({
  savedVoiceUrl,
  strings,
  onSaveVoice,
  onRemoveVoice,
}: GrandchildVoicePanelProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(MAX_RECORD_SECONDS);
  const [isPlaying, setIsPlaying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const stopTimeoutRef = useRef<number | null>(null);
  const tickIntervalRef = useRef<number | null>(null);

  const cleanupRecording = () => {
    if (stopTimeoutRef.current !== null) {
      window.clearTimeout(stopTimeoutRef.current);
      stopTimeoutRef.current = null;
    }
    if (tickIntervalRef.current !== null) {
      window.clearInterval(tickIntervalRef.current);
      tickIntervalRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
  };

  useEffect(() => {
    return () => {
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') {
          recorderRef.current.stop();
        }
      } catch {
        // Ignore stop errors on unmount
      }
      cleanupRecording();
    };
  }, []);

  const handleStartRecording = async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('Microphone recording is not supported in this browser.');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setErrorMsg('Audio recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      streamRef.current = stream;

      const mimeType = pickVoiceMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;

      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        cleanupRecording();
        setIsRecording(false);
        setSecondsLeft(MAX_RECORD_SECONDS);

        try {
          const finalMime = recorder.mimeType || mimeType || 'audio/webm';
          const blob = new Blob(chunks, { type: finalMime });
          if (blob.size < 400) {
            setErrorMsg('Recording was too short. Please try again.');
            return;
          }
          const arrayBuffer = await blob.arrayBuffer();
          const base64 = bytesToBase64(new Uint8Array(arrayBuffer));
          const cleanMime = finalMime.split(';')[0] || 'audio/webm';
          const dataUrl = `data:${cleanMime};base64,${base64}`;
          onSaveVoice(dataUrl);
        } catch {
          setErrorMsg('Could not save the voice recording.');
        }
      };

      setSecondsLeft(MAX_RECORD_SECONDS);
      setIsRecording(true);
      recorder.start();

      const startedAt = Date.now();
      tickIntervalRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        const rem = Math.max(1, MAX_RECORD_SECONDS - elapsed);
        setSecondsLeft(rem);
      }, 250);

      stopTimeoutRef.current = window.setTimeout(() => {
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
      }, MAX_RECORD_SECONDS * 1000);
    } catch {
      cleanupRecording();
      setIsRecording(false);
      setErrorMsg('Microphone permission was denied.');
    }
  };

  const handleStopEarly = () => {
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    } catch {
      cleanupRecording();
      setIsRecording(false);
    }
  };

  const handlePlay = async () => {
    if (!savedVoiceUrl || isPlaying) return;
    setIsPlaying(true);
    await playSavedGrandchildVoice(savedVoiceUrl);
    setIsPlaying(false);
  };

  return (
    <div
      className="rounded-3xl border-2 border-slate-300 bg-[#FAF9F5] p-6 text-left text-[#111827] space-y-5"
      data-testid="grandchild-voice-panel"
    >
      <div className="space-y-2">
        <h2 className="text-[26px] md:text-[28px] font-extrabold text-[#111827] leading-tight">
          {strings.grandchildVoiceTitle}
        </h2>
        <p className="text-[24px] font-medium text-slate-700 leading-snug">
          {strings.grandchildVoiceDesc}
        </p>
      </div>

      {errorMsg && (
        <p role="alert" className="rounded-2xl border-2 border-red-300 bg-[#FEF2F2] p-4 text-[24px] font-bold text-[#991B1B]">
          {errorMsg}
        </p>
      )}

      {isRecording ? (
        <div className="space-y-4">
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between gap-4 rounded-2xl border-2 border-[#B91C1C] bg-[#FEF2F2] px-5 py-4 text-[#991B1B]"
          >
            <div className="flex items-center gap-3">
              <Mic className="h-8 w-8 shrink-0 animate-pulse" aria-hidden="true" />
              <span className="text-[24px] font-extrabold">{strings.recording5sLabel}</span>
            </div>
            <span className="font-mono-tabular text-[32px] font-extrabold">{secondsLeft}s</span>
          </div>

          <button
            type="button"
            onClick={handleStopEarly}
            className="min-h-[84px] w-full inline-flex items-center justify-center gap-3 rounded-2xl bg-[#991B1B] px-6 py-4 text-[25px] font-extrabold text-white hover:bg-[#7F1D1D] transition-colors cursor-pointer"
          >
            <Square className="h-7 w-7 shrink-0" aria-hidden="true" />
            <span>{strings.stopEarlyButton}</span>
          </button>
        </div>
      ) : savedVoiceUrl ? (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-2xl border-2 border-[#059669] bg-[#ECFDF5] px-5 py-4 text-[#065F46]">
            <CheckCircle2 className="h-8 w-8 shrink-0" aria-hidden="true" />
            <p className="text-[24px] font-bold leading-snug">{strings.grandchildVoiceSavedMsg}</p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <button
              type="button"
              onClick={handlePlay}
              disabled={isPlaying}
              className="min-h-[84px] w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#047857] px-5 py-4 text-[24px] font-extrabold text-white hover:bg-[#065F46] disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Play className="h-7 w-7 shrink-0" aria-hidden="true" />
              <span>{strings.playVoiceButton}</span>
            </button>

            <button
              type="button"
              onClick={handleStartRecording}
              className="min-h-[84px] w-full inline-flex items-center justify-center gap-2 rounded-2xl border-2 border-[#111827] bg-white px-5 py-4 text-[24px] font-extrabold text-[#111827] hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <RotateCcw className="h-7 w-7 shrink-0" aria-hidden="true" />
              <span>{strings.recordAgainButton}</span>
            </button>

            <button
              type="button"
              onClick={onRemoveVoice}
              className="min-h-[84px] w-full inline-flex items-center justify-center gap-2 rounded-2xl border-2 border-[#991B1B] bg-white px-5 py-4 text-[24px] font-extrabold text-[#991B1B] hover:bg-red-50 transition-colors cursor-pointer"
            >
              <Trash2 className="h-7 w-7 shrink-0" aria-hidden="true" />
              <span>{strings.removeVoiceButton}</span>
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={handleStartRecording}
          className="min-h-[88px] w-full inline-flex items-center justify-center gap-3 rounded-2xl bg-[#111827] px-7 py-5 text-[26px] font-extrabold text-white hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <Mic className="h-8 w-8 shrink-0" aria-hidden="true" />
          <span>{strings.record5sButton}</span>
        </button>
      )}
    </div>
  );
}
