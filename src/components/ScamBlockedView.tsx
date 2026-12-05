import { ShieldAlert } from 'lucide-react';
import { formatDuration } from '../utils/safety';

interface ScamBlockedViewProps {
  timeWastedSeconds: number;
}

export function ScamBlockedView({ timeWastedSeconds }: ScamBlockedViewProps) {
  return (
    <section
      role="alert"
      aria-live="assertive"
      data-testid="scam-blocked-interstitial"
      className="min-h-[560px] flex flex-col items-center justify-center rounded-[28px] bg-gradient-to-b from-[#DC2626] via-[#B91C1C] to-[#991B1B] px-6 py-12 text-center text-white shadow-xl animate-screen-in space-y-6"
    >
      <div className="flex h-28 w-28 items-center justify-center rounded-full bg-white/15 ring-8 ring-white/20">
        <ShieldAlert className="h-16 w-16 text-white" strokeWidth={2.5} aria-hidden="true" />
      </div>

      <div className="space-y-3">
        <h1 className="text-[36px] font-extrabold tracking-tight leading-tight text-white">
          Scam call blocked
        </h1>
        <p className="text-[22px] font-semibold text-red-100 leading-snug max-w-sm mx-auto">
          The call has ended safely. You are protected.
        </p>
      </div>

      {timeWastedSeconds > 0 && (
        <div className="rounded-2xl bg-black/20 px-6 py-3.5 text-[21px] font-bold text-red-50">
          Scammer time wasted:{' '}
          <span className="font-mono-tabular text-[24px] font-extrabold text-yellow-300">
            {formatDuration(timeWastedSeconds)}
          </span>
        </div>
      )}

      <div className="w-full max-w-xs space-y-2 pt-2">
        <p className="text-[18px] font-semibold text-red-100">Opening final report…</p>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/25">
          <div className="h-full w-full rounded-full bg-white animate-blocked-progress" />
        </div>
      </div>
    </section>
  );
}
