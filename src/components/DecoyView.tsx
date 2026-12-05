import {
  Clock,
  FileSearch,
  Hand,
  Loader2,
  Mic,
  PhoneOff,
  ShieldAlert,
  ShieldCheck,
  Volume2,
} from 'lucide-react';
import type {
  EvidenceItem,
  FactCheckResult,
  RedFlagItem,
  SimpleDecoyTurnPhase,
  TranscriptEntry,
} from '../types';
import type { UiStrings } from '../utils/i18n';
import { DECOY_STALL_SECONDS, formatDuration, getDecoyAutoEndPhase } from '../utils/safety';
import { FactCheckPanel } from './FactCheckPanel';
import { ChatTranscript } from './ChatTranscript';

export interface SimpleDecoyTurnProps {
  phase: SimpleDecoyTurnPhase;
  micLevel: number;
  onTapFinishTurn: () => void;
  onStartNextTurn: () => void;
}

interface DecoyViewProps {
  elapsedSeconds: number;
  transcript: TranscriptEntry[];
  evidence: EvidenceItem[];
  riskScore: number;
  scamType: string;
  redFlags: RedFlagItem[];
  factChecks: FactCheckResult[];
  isFactChecking: boolean;
  liveError: string | null;
  strings: UiStrings;
  onEndTrap: () => void;
  onOpenSimpleMode: () => void;
  simpleTurn?: SimpleDecoyTurnProps;
}

export function DecoyView({
  elapsedSeconds,
  transcript,
  evidence,
  factChecks,
  isFactChecking,
  liveError,
  strings,
  onEndTrap,
  onOpenSimpleMode,
  simpleTurn,
}: DecoyViewProps) {
  const micBarCount = simpleTurn
    ? Math.min(5, Math.max(1, Math.round(simpleTurn.micLevel * 28)))
    : 1;

  const autoEndPhase = getDecoyAutoEndPhase(elapsedSeconds);
  const secondsLeft = Math.max(0, DECOY_STALL_SECONDS - elapsedSeconds);
  const progressPercent = Math.min(100, Math.round((elapsedSeconds / DECOY_STALL_SECONDS) * 100));

  return (
    <section
      className="space-y-5 animate-screen-in"
      data-mode={simpleTurn ? 'simple-decoy-active' : 'decoy-split-active'}
    >
      {/* Calm reassurance strip for Ah Ma */}
      <div
        role="status"
        aria-live="polite"
        data-testid="ahma-calm-phone-panel"
        className="rounded-[24px] border border-emerald-200 bg-gradient-to-r from-[#ECFDF5] to-[#D1FAE5]/70 px-5 py-4 text-[#064E3B] flex items-start gap-3.5"
      >
        <ShieldCheck className="h-8 w-8 shrink-0 text-[#059669] mt-0.5" strokeWidth={2.5} aria-hidden="true" />
        <div className="space-y-0.5">
          <p className="text-[22px] font-extrabold leading-tight">{strings.scamBlockedTitle}</p>
          <p className="text-[19px] font-medium text-[#065F46] leading-snug">
            {autoEndPhase === 'saying_goodbye'
              ? `Auntie is saying goodbye now… hanging up in ${secondsLeft}s.`
              : "Decoy Auntie is stalling the scammer for 60 seconds. You don't need to do anything."}
          </p>
        </div>
      </div>

      {/* HERO TIMER CARD: Scammer time wasted + 60s auto-hangup progress */}
      <div
        className="rounded-[28px] bg-gradient-to-br from-[#581C87] via-[#4C1D95] to-[#3B0764] p-6 text-white shadow-lg space-y-5"
        data-testid="trap-active-hero"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Volume2 className="h-7 w-7 shrink-0 text-yellow-300" aria-hidden="true" />
            <h1 className="text-[24px] font-extrabold tracking-tight">{strings.trapActiveBanner}</h1>
          </div>
          <span
            className="text-[19px] font-bold text-purple-100 font-mono-tabular"
            data-testid="evidence-collected-counter"
          >
            {strings.evidenceCollectedTitle}:{' '}
            <strong className="text-yellow-300">{evidence.length}</strong>
          </span>
        </div>

        <div className="text-center py-2 space-y-2">
          <div className="inline-flex items-center gap-2 text-[20px] font-bold text-purple-100">
            <Clock className="h-6 w-6 text-yellow-300" aria-hidden="true" />
            <span>{strings.timeWastedLabel}</span>
          </div>
          <p
            className="font-mono-tabular text-[68px] font-extrabold text-yellow-300 leading-none tracking-tight"
            data-testid="decoy-timer"
          >
            {formatDuration(elapsedSeconds)}
          </p>
          <p className="text-[18px] font-semibold text-purple-200">
            {autoEndPhase === 'saying_goodbye'
              ? 'Saying goodbye and hanging up…'
              : `Auto hang-up in ${secondsLeft}s`}
          </p>
        </div>

        <div className="h-3 w-full overflow-hidden rounded-full bg-white/15">
          <div
            className="h-full rounded-full bg-gradient-to-r from-yellow-300 to-amber-400 transition-[width] duration-700 ease-linear"
            style={{ width: `${Math.max(4, progressPercent)}%` }}
          />
        </div>
      </div>

      {/* Simple Decoy turn controls when in Simple Mode */}
      {simpleTurn && (
        <div
          className="rounded-[24px] border border-purple-200 bg-white p-5 text-[#0F172A] space-y-4 shadow-xs"
          data-testid="simple-decoy-turn-panel"
        >
          {simpleTurn.phase === 'recording' && (
            <>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-[#581C87]">
                  <Mic className="h-7 w-7 shrink-0" aria-hidden="true" />
                  <p className="text-[20px] font-extrabold">{strings.simpleDecoyListening}</p>
                </div>
                <div className="flex items-end gap-1 h-6" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((bar) => (
                    <span
                      key={bar}
                      className={`w-1.5 rounded-full transition-all duration-100 ${
                        bar <= micBarCount ? 'bg-[#581C87]' : 'bg-purple-200'
                      }`}
                      style={{ height: `${bar * 4 + 4}px` }}
                    />
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={simpleTurn.onTapFinishTurn}
                className="min-h-[76px] w-full inline-flex items-center justify-center gap-3 rounded-2xl bg-[#581C87] px-6 py-4 text-[22px] font-extrabold text-white hover:bg-[#4C1D95] transition-colors cursor-pointer"
              >
                <Hand className="h-7 w-7 shrink-0" aria-hidden="true" />
                <span>{strings.simpleDecoyTapToSend}</span>
              </button>
            </>
          )}

          {simpleTurn.phase === 'thinking' && (
            <div className="flex items-center gap-3 text-[#581C87] py-1" role="status">
              <Loader2 className="h-7 w-7 animate-spin shrink-0" aria-hidden="true" />
              <p className="text-[21px] font-extrabold">{strings.simpleDecoyThinking}</p>
            </div>
          )}

          {simpleTurn.phase === 'speaking' && (
            <div className="flex items-center gap-3 text-[#047857] py-1" role="status">
              <Volume2 className="h-7 w-7 shrink-0 animate-pulse" aria-hidden="true" />
              <p className="text-[21px] font-extrabold">{strings.simpleDecoySpeaking}</p>
            </div>
          )}

          {simpleTurn.phase === 'idle' && (
            <button
              type="button"
              onClick={simpleTurn.onStartNextTurn}
              className="min-h-[76px] w-full inline-flex items-center justify-center gap-3 rounded-2xl bg-[#047857] px-6 py-4 text-[22px] font-extrabold text-white hover:bg-[#065F46] transition-colors cursor-pointer"
            >
              <Mic className="h-7 w-7 shrink-0" aria-hidden="true" />
              <span>{strings.simpleDecoyStartListening}</span>
            </button>
          )}
        </div>
      )}

      {liveError && (
        <div
          role="alert"
          className="rounded-[24px] border-2 border-[#D97706] bg-[#FFFBEB] p-5 text-[#0F172A] space-y-3"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="h-8 w-8 shrink-0 text-[#B45309] mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-[21px] font-extrabold text-[#92400E]">{strings.liveTroubleTitle}</p>
              <p className="text-[19px] text-slate-800">{liveError}</p>
            </div>
          </div>
          {!simpleTurn && (
            <button
              type="button"
              onClick={onOpenSimpleMode}
              className="min-h-[68px] w-full rounded-2xl bg-[#0F172A] px-5 py-3 text-[20px] font-bold text-white hover:bg-slate-800 cursor-pointer"
            >
              {strings.useSimpleMode}
            </button>
          )}
        </div>
      )}

      {/* Live Chat Bubbles Transcript */}
      <div className="rounded-[26px] border border-purple-200 bg-white p-5 space-y-4 shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h2 className="text-[22px] font-extrabold text-[#0F172A]">
            {strings.whatScammerHearsTitle}
          </h2>
        </div>
        <ChatTranscript
          transcript={transcript}
          emptyMessage={strings.waitingForSpeech}
          maxHeightClass="max-h-[300px]"
          testId="decoy-transcript-list"
        />
      </div>

      {/* Background Fact-Check Agent cards */}
      <FactCheckPanel
        factChecks={factChecks}
        isInvestigating={isFactChecking}
        strings={strings}
      />

      {/* Evidence Collected */}
      {evidence.length > 0 && (
        <div className="rounded-[24px] border border-purple-200 bg-white p-5 text-[#0F172A] space-y-3 shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2.5">
              <FileSearch className="h-6 w-6 shrink-0 text-[#581C87]" aria-hidden="true" />
              <h2 className="text-[22px] font-extrabold text-[#0F172A]">
                {strings.evidenceCollectedTitle}
              </h2>
            </div>
            <span className="font-mono-tabular text-[22px] font-extrabold text-[#581C87]">
              {evidence.length}
            </span>
          </div>

          <div className="space-y-3" data-testid="evidence-list">
            {evidence.map((ev) => (
              <article
                key={ev.id}
                className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-[18px] font-bold text-[#581C87]">
                  <span>{strings.evidenceLabels[ev.type] || ev.type}</span>
                  <span className="font-mono-tabular text-slate-500">{ev.timestamp}</span>
                </div>
                <p className="text-[21px] font-extrabold text-[#0F172A] break-words">{ev.value}</p>
                {ev.quote && (
                  <p className="text-[19px] text-slate-600 leading-snug">“{ev.quote}”</p>
                )}
              </article>
            ))}
          </div>
        </div>
      )}

      {/* Manual hang-up override */}
      <button
        type="button"
        onClick={onEndTrap}
        className="min-h-[82px] w-full inline-flex items-center justify-center gap-3 rounded-[24px] bg-[#DC2626] px-6 py-4 text-[23px] font-extrabold text-white shadow-md hover:bg-[#B91C1C] active:scale-[0.98] transition-all cursor-pointer"
      >
        <PhoneOff className="h-7 w-7 shrink-0" aria-hidden="true" />
        <span>End call & view report</span>
      </button>
    </section>
  );
}
