import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { RedFlagItem } from '../types';
import type { UiStrings } from '../utils/i18n';
import { clampRiskScore, getRiskLevel } from '../utils/safety';

interface RiskMeterCardProps {
  riskScore: number;
  scamType: string;
  redFlags: RedFlagItem[];
  strings: UiStrings;
  compact?: boolean;
  showRedFlags?: boolean;
}

export function RiskMeterCard({
  riskScore,
  scamType,
  redFlags,
  strings,
  compact = false,
  showRedFlags = true,
}: RiskMeterCardProps) {
  const safeScore = clampRiskScore(riskScore);
  const [displayScore, setDisplayScore] = useState(safeScore);
  const prevScoreRef = useRef(safeScore);

  useEffect(() => {
    const startVal = prevScoreRef.current;
    const endVal = safeScore;
    prevScoreRef.current = endVal;

    if (startVal === endVal) {
      setDisplayScore(endVal);
      return;
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setDisplayScore(endVal);
      return;
    }

    let rafId = 0;
    const durationMs = 450;
    const startedAt = performance.now();

    const step = (now: number) => {
      const t = Math.min(1, (now - startedAt) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayScore(Math.round(startVal + (endVal - startVal) * eased));
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [safeScore]);

  const riskLevel = getRiskLevel(safeScore);
  const isHighRisk = riskLevel === 'alert';

  const meterLabel =
    riskLevel === 'alert'
      ? strings.riskAlert
      : riskLevel === 'careful'
        ? strings.riskCareful
        : strings.riskSafe;

  const meterSub =
    riskLevel === 'alert'
      ? strings.riskAlertSub
      : riskLevel === 'careful'
        ? strings.riskCarefulSub
        : strings.riskSafeSub;

  const meterCardStyle =
    riskLevel === 'alert'
      ? 'bg-gradient-to-br from-[#FEF2F2] to-[#FEE2E2] text-[#991B1B] border-2 border-[#EF4444] risk-high-glow'
      : riskLevel === 'careful'
        ? 'bg-gradient-to-br from-[#FFFBEB] to-[#FEF3C7] text-[#92400E] border-2 border-[#F59E0B]'
        : 'bg-gradient-to-br from-[#ECFDF5] to-[#D1FAE5]/70 text-[#065F46] border-2 border-[#10B981]';

  const fillPercent = Math.max(6, safeScore);

  return (
    <div className="space-y-4" data-risk-level={riskLevel}>
      <div
        className={`rounded-[26px] transition-all duration-500 ease-out ${
          compact ? 'p-4' : 'p-5'
        } ${meterCardStyle}`}
        data-testid="risk-meter-card"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {riskLevel === 'alert' ? (
              <ShieldAlert className="h-9 w-9 shrink-0" aria-hidden="true" />
            ) : riskLevel === 'careful' ? (
              <AlertTriangle className="h-9 w-9 shrink-0" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-9 w-9 shrink-0" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <p className="text-[18px] font-bold opacity-85 leading-snug">
                {strings.riskMeterLabel}
              </p>
              <h3 className="text-[26px] font-extrabold leading-tight tracking-tight">
                {meterLabel}
              </h3>
            </div>
          </div>

          <div className="text-right shrink-0">
            <span
              className="font-mono-tabular text-[38px] font-extrabold leading-none"
              aria-label={`Risk score ${safeScore} percent`}
            >
              {displayScore}%
            </span>
          </div>
        </div>

        {/* Continuous green -> amber -> red progress bar with high-risk glow */}
        <div
          className="mt-4 h-5 w-full overflow-hidden rounded-full bg-white/80 p-0.5 shadow-inner"
          role="progressbar"
          aria-valuenow={safeScore}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={strings.riskMeterLabel}
        >
          <div
            className="h-full overflow-hidden rounded-full transition-[width] duration-700 ease-out"
            style={{ width: `${fillPercent}%` }}
          >
            <div
              className={`h-full rounded-full ${isHighRisk ? 'brightness-105' : ''}`}
              style={{
                width: `${(100 / fillPercent) * 100}%`,
                background:
                  'linear-gradient(90deg, #10B981 0%, #34D399 28%, #F59E0B 56%, #EA580C 78%, #DC2626 100%)',
              }}
            />
          </div>
        </div>

        <p className="mt-3 text-[19px] font-semibold leading-snug">
          {scamType ? `${scamType} · ` : ''}
          {meterSub}
        </p>
      </div>

      {showRedFlags && redFlags.length > 0 && (
        <div className="rounded-[24px] border border-red-200 bg-white p-5 text-[#0F172A] space-y-3 shadow-xs">
          <h3 className="text-[22px] font-extrabold text-[#991B1B]">
            {strings.redFlagsTitle}
          </h3>
          <div className="space-y-3" data-testid="red-flag-list">
            {redFlags.map((flag) => (
              <article
                key={flag.id}
                className="rounded-2xl border border-red-200 bg-[#FEF2F2] p-4 space-y-1.5"
              >
                <p className="text-[20px] font-extrabold text-[#991B1B] leading-snug">
                  “{flag.quote}”
                </p>
                <p className="text-[19px] font-medium text-slate-800 leading-snug">
                  {flag.why}
                </p>
              </article>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
