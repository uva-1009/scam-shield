import { useEffect, useRef } from 'react';
import type { TranscriptEntry } from '../types';

interface ChatTranscriptProps {
  transcript: TranscriptEntry[];
  emptyMessage: string;
  maxHeightClass?: string;
  autoScroll?: boolean;
  testId?: string;
}

export function ChatTranscript({
  transcript,
  emptyMessage,
  maxHeightClass = 'max-h-[340px]',
  autoScroll = true,
  testId,
}: ChatTranscriptProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!autoScroll) return;
    const el = containerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [autoScroll, transcript.length]);

  if (transcript.length === 0) {
    return (
      <div
        className="rounded-2xl bg-slate-50 px-5 py-8 text-center text-[20px] font-medium text-slate-500"
        data-testid={testId}
      >
        {emptyMessage}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`${maxHeightClass} ${maxHeightClass ? 'overflow-y-auto pr-1' : ''} space-y-3.5`}
      aria-live="polite"
      data-testid={testId}
    >
      {transcript.map((item) => {
        const isAssistantSide =
          item.speaker === 'ASSISTANT' || item.speaker === 'DECOY AUNTIE';
        const isDecoy = item.speaker === 'DECOY AUNTIE';
        const isScammer = item.speaker === 'SCAMMER';

        const speakerLabel = isDecoy
          ? 'Assistant · Auntie'
          : isAssistantSide
            ? 'Assistant'
            : 'Caller';

        const bubbleClass = isDecoy
          ? 'bg-gradient-to-br from-[#F3E8FF] to-[#EDE9FE] border border-purple-200 text-[#1E1B4B] rounded-[24px] rounded-tr-[6px]'
          : isAssistantSide
            ? 'bg-gradient-to-br from-[#ECFDF5] to-[#D1FAE5] border border-emerald-200 text-[#064E3B] rounded-[24px] rounded-tr-[6px]'
            : isScammer
              ? 'bg-gradient-to-br from-[#FEF2F2] to-[#FEE2E2] border border-red-200 text-[#450A0A] rounded-[24px] rounded-tl-[6px]'
              : 'bg-slate-100 border border-slate-200 text-[#0F172A] rounded-[24px] rounded-tl-[6px]';

        const labelClass = isDecoy
          ? 'text-[#6B21A8]'
          : isAssistantSide
            ? 'text-[#047857]'
            : isScammer
              ? 'text-[#B91C1C]'
              : 'text-slate-600';

        return (
          <div
            key={item.id}
            className={`flex flex-col animate-bubble-in ${
              isAssistantSide ? 'items-end' : 'items-start'
            }`}
          >
            <div
              className={`mb-1 flex items-center gap-2 px-2 text-[17px] font-bold ${labelClass}`}
            >
              <span>{speakerLabel}</span>
              <span aria-hidden="true" className="opacity-50">
                ·
              </span>
              <span className="font-mono-tabular opacity-80">{item.timestamp}</span>
            </div>
            <div
              className={`max-w-[88%] px-5 py-3.5 text-[21px] leading-snug font-medium shadow-xs ${bubbleClass}`}
            >
              {item.text}
            </div>
          </div>
        );
      })}
    </div>
  );
}
