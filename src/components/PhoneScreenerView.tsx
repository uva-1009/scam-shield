import {
  AlertTriangle,
  Mic,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneOff,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type {
  AppMode,
  FactCheckResult,
  PutThroughPayload,
  RedFlagItem,
  TranscriptEntry,
} from '../types';
import type { UiStrings } from '../utils/i18n';
import { formatDuration } from '../utils/safety';
import { RiskMeterCard } from './RiskMeterCard';
import { FactCheckPanel } from './FactCheckPanel';
import { ChatTranscript } from './ChatTranscript';

interface PhoneScreenerViewProps {
  mode: Extract<
    AppMode,
    'home_idle' | 'incoming_ringing' | 'screening_active' | 'put_through_ringing' | 'call_connected'
  >;
  isConnecting: boolean;
  riskScore: number;
  scamType: string;
  callerClaims: string[];
  redFlags: RedFlagItem[];
  transcript: TranscriptEntry[];
  micLevel: number;
  putThrough: PutThroughPayload | null;
  connectedSeconds: number;
  liveError: string | null;
  factChecks: FactCheckResult[];
  isFactChecking: boolean;
  strings: UiStrings;
  onSimulateIncomingCall: () => void;
  onAnswerPutThrough: () => void;
  onEndCallToReport: () => void;
  onCancelCall: () => void;
  onOpenSimpleMode: () => void;
}

export function PhoneScreenerView({
  mode,
  isConnecting,
  riskScore,
  scamType,
  callerClaims,
  redFlags,
  transcript,
  micLevel,
  putThrough,
  connectedSeconds,
  liveError,
  factChecks,
  isFactChecking,
  strings,
  onSimulateIncomingCall,
  onAnswerPutThrough,
  onEndCallToReport,
  onCancelCall,
  onOpenSimpleMode,
}: PhoneScreenerViewProps) {
  if (liveError) {
    return (
      <section
        aria-live="assertive"
        className="rounded-[26px] border-2 border-[#D97706] bg-[#FFFBEB] p-6 text-[#0F172A] space-y-5 animate-screen-in"
      >
        <div className="flex items-start gap-4">
          <AlertTriangle className="h-10 w-10 shrink-0 text-[#B45309] mt-0.5" aria-hidden="true" />
          <div className="space-y-2">
            <h1 className="text-[26px] font-extrabold text-[#92400E] leading-tight">
              {strings.liveTroubleTitle}
            </h1>
            <p className="text-[20px] leading-snug text-slate-800">{strings.liveTroubleBody}</p>
            <p className="text-[18px] text-slate-600 font-medium">{liveError}</p>
          </div>
        </div>

        <div className="space-y-3">
          <button
            type="button"
            onClick={onOpenSimpleMode}
            className="min-h-[76px] w-full rounded-2xl bg-[#0F172A] px-6 py-4 text-[22px] font-extrabold text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {strings.useSimpleMode}
          </button>
          <button
            type="button"
            onClick={onSimulateIncomingCall}
            className="min-h-[72px] w-full rounded-2xl border-2 border-[#0F172A] bg-white px-6 py-4 text-[22px] font-extrabold text-[#0F172A] hover:bg-slate-100 transition-colors cursor-pointer"
          >
            {strings.tryLiveAgain}
          </button>
        </div>
      </section>
    );
  }

  // HOME IDLE: Clean modern phone screen with ONE big "Simulate incoming call" button
  if (mode === 'home_idle') {
    return (
      <section
        className="py-6 px-2 flex flex-col items-center text-center space-y-8 animate-screen-in"
        data-testid="ahma-phone-frame"
      >
        <div className="space-y-4">
          <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-[28px] bg-gradient-to-br from-[#ECFDF5] to-[#D1FAE5] border border-emerald-200 text-[#047857] shadow-sm">
            <ShieldCheck className="h-14 w-14" strokeWidth={2.3} aria-hidden="true" />
          </div>

          <div className="space-y-2">
            <h1 className="text-[32px] font-extrabold tracking-tight text-[#0F172A] leading-tight">
              {strings.phoneTitle}
            </h1>
            <p className="text-[22px] font-semibold text-[#047857] leading-snug">
              {strings.screeningStatusIdle}
            </p>
            <p className="text-[19px] font-medium text-slate-500 leading-snug max-w-sm mx-auto">
              {strings.privacyBadge}
            </p>
          </div>
        </div>

        <div className="w-full pt-2">
          <button
            type="button"
            onClick={onSimulateIncomingCall}
            data-testid="simulate-call-btn"
            className="min-h-[96px] w-full inline-flex items-center justify-center gap-3.5 rounded-[26px] bg-gradient-to-r from-[#059669] to-[#047857] px-6 py-5 text-[25px] font-extrabold text-white shadow-lg shadow-emerald-700/25 hover:from-[#047857] hover:to-[#065F46] active:scale-[0.98] transition-all cursor-pointer"
          >
            <PhoneIncoming className="h-9 w-9 shrink-0" strokeWidth={2.5} aria-hidden="true" />
            <span>Simulate incoming call</span>
          </button>
        </div>
      </section>
    );
  }

  // INCOMING RINGING (kept cleanly if triggered)
  if (mode === 'incoming_ringing') {
    return (
      <section
        className="rounded-[28px] bg-gradient-to-b from-[#0F172A] to-[#1E293B] px-6 py-10 text-center text-white space-y-6 animate-screen-in"
        role="status"
        aria-live="assertive"
      >
        <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-[#059669] text-white animate-pulse">
          <PhoneIncoming className="h-12 w-12" strokeWidth={2.5} aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <p className="text-[20px] font-bold text-emerald-300">{strings.incomingCallLabel}</p>
          <p className="font-mono-tabular text-[34px] font-extrabold tracking-tight text-white">
            {strings.incomingCallerNumber}
          </p>
          <p className="text-[20px] font-medium text-slate-300">{strings.ringingStatus}</p>
        </div>
        <button
          type="button"
          onClick={onCancelCall}
          className="min-h-[72px] w-full inline-flex items-center justify-center gap-3 rounded-2xl border border-slate-600 bg-slate-800 px-6 py-4 text-[21px] font-bold text-white hover:bg-slate-700 transition-colors cursor-pointer"
        >
          <PhoneOff className="h-6 w-6 shrink-0" aria-hidden="true" />
          <span>{strings.cancelLabel}</span>
        </button>
      </section>
    );
  }

  // PUT THROUGH RINGING: Green verified caller screen inside the phone app
  if (mode === 'put_through_ringing' && putThrough) {
    return (
      <section
        className="rounded-[28px] bg-gradient-to-b from-[#059669] to-[#047857] px-6 py-10 text-center text-white space-y-7 shadow-lg animate-screen-in"
        role="alert"
        aria-live="assertive"
        data-testid="put-through-phone-frame"
      >
        <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-white text-[#047857] shadow-md">
          <PhoneCall className="h-12 w-12" strokeWidth={2.5} aria-hidden="true" />
        </div>

        <div className="space-y-2">
          <p className="text-[19px] font-bold text-emerald-100">{strings.verifiedCallerBadge}</p>
          <h1 className="text-[30px] font-extrabold leading-tight text-white">
            {putThrough.caller_name}
          </h1>
          <p className="text-[22px] font-semibold text-emerald-50 leading-snug">
            {putThrough.reason}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 pt-2">
          <button
            type="button"
            onClick={onAnswerPutThrough}
            className="min-h-[84px] w-full inline-flex items-center justify-center gap-3 rounded-2xl bg-white px-6 py-4 text-[25px] font-extrabold text-[#065F46] shadow-md hover:bg-emerald-50 transition-colors cursor-pointer"
          >
            <Phone className="h-8 w-8 shrink-0" strokeWidth={2.5} aria-hidden="true" />
            <span>{strings.answerCallButton}</span>
          </button>

          <button
            type="button"
            onClick={onEndCallToReport}
            className="min-h-[84px] w-full inline-flex items-center justify-center gap-3 rounded-2xl border-2 border-white/70 bg-[#065F46] px-6 py-4 text-[23px] font-extrabold text-white hover:bg-[#064E3B] transition-colors cursor-pointer"
          >
            <PhoneOff className="h-7 w-7 shrink-0" aria-hidden="true" />
            <span>{strings.declineCallButton}</span>
          </button>
        </div>
      </section>
    );
  }

  // CALL CONNECTED: Connected screen after pressing Answer -> End Call opens Final Report
  if (mode === 'call_connected' && putThrough) {
    return (
      <section
        className="rounded-[28px] border border-emerald-200 bg-white p-6 text-center space-y-6 shadow-sm animate-screen-in"
        data-testid="connected-phone-frame"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <span className="text-[20px] font-bold text-[#047857]">{strings.callConnectedTitle}</span>
          <span
            className="font-mono-tabular text-[24px] font-extrabold text-[#047857]"
            data-testid="connected-timer"
          >
            {formatDuration(connectedSeconds)}
          </span>
        </div>

        <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-[#ECFDF5] border-2 border-[#10B981] text-[#047857]">
          <UserCheck className="h-12 w-12" strokeWidth={2.5} aria-hidden="true" />
        </div>

        <div className="space-y-2">
          <h1 className="text-[30px] font-extrabold text-[#0F172A] leading-tight">
            {putThrough.caller_name}
          </h1>
          <p className="text-[21px] font-medium text-slate-600">{putThrough.reason}</p>
        </div>

        <button
          type="button"
          onClick={onEndCallToReport}
          className="min-h-[84px] w-full inline-flex items-center justify-center gap-3 rounded-2xl bg-[#DC2626] px-6 py-4 text-[24px] font-extrabold text-white shadow-md hover:bg-[#B91C1C] transition-colors cursor-pointer"
        >
          <PhoneOff className="h-8 w-8 shrink-0" aria-hidden="true" />
          <span>{strings.endCallButton}</span>
        </button>
      </section>
    );
  }

  // SCREENING ACTIVE: Centered modern phone call screening experience
  const micBarCount = Math.min(5, Math.max(1, Math.round(micLevel * 28)));

  return (
    <section className="space-y-5 animate-screen-in" data-mode="screening-active">
      {/* Live call status header */}
      <div className="rounded-[26px] bg-gradient-to-r from-[#0F172A] to-[#1E293B] px-5 py-4 text-white shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono-tabular text-[19px] font-semibold text-slate-300">
              {strings.incomingCallerNumber}
            </p>
            <h1 className="text-[25px] font-extrabold text-emerald-300 leading-tight">
              {isConnecting ? 'Connecting call…' : strings.answeredByGemini}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 text-emerald-300 shrink-0">
            <Mic className="h-6 w-6" aria-hidden="true" />
            <div className="flex items-end gap-1 h-6" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((bar) => (
                <span
                  key={bar}
                  className={`w-1.5 rounded-full transition-all duration-100 ${
                    bar <= micBarCount ? 'bg-emerald-400' : 'bg-slate-600'
                  }`}
                  style={{ height: `${bar * 4 + 4}px` }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Smooth green -> amber -> red Risk Meter (pulsing glow at high risk) */}
      <RiskMeterCard
        riskScore={riskScore}
        scamType={scamType}
        redFlags={redFlags}
        strings={strings}
        compact
      />

      {/* Chat Bubbles Live Transcript */}
      <div className="rounded-[26px] border border-slate-200 bg-white p-5 space-y-4 shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h2 className="text-[22px] font-extrabold text-[#0F172A]">{strings.liveTranscript}</h2>
          <span className="text-[17px] font-semibold text-slate-500">Caller · Assistant</span>
        </div>

        <ChatTranscript
          transcript={transcript}
          emptyMessage={isConnecting ? `${strings.answeredByGemini}…` : strings.waitingForSpeech}
          maxHeightClass="max-h-[320px]"
          testId="screener-transcript-list"
        />
      </div>

      {/* Background Fact-Check Agent cards (when investigating or checked) */}
      <FactCheckPanel
        factChecks={factChecks}
        isInvestigating={isFactChecking}
        strings={strings}
      />

      {callerClaims.length > 0 && (
        <div className="rounded-[24px] border border-slate-200 bg-white p-5 text-[#0F172A] space-y-2.5 shadow-xs">
          <h3 className="text-[21px] font-extrabold text-[#0F172A]">
            {strings.callerClaimsTitle}
          </h3>
          <ul className="list-disc pl-6 space-y-1.5 text-[19px] font-medium text-slate-700">
            {callerClaims.map((claim, idx) => (
              <li key={`${claim}-${idx}`}>{claim}</li>
            ))}
          </ul>
        </div>
      )}

      {/* End call -> generates Final Report */}
      <button
        type="button"
        onClick={onEndCallToReport}
        className="min-h-[82px] w-full inline-flex items-center justify-center gap-3 rounded-[24px] bg-[#DC2626] px-6 py-4 text-[23px] font-extrabold text-white shadow-md hover:bg-[#B91C1C] active:scale-[0.98] transition-all cursor-pointer"
      >
        <PhoneOff className="h-7 w-7 shrink-0" aria-hidden="true" />
        <span>{strings.endScreeningButton}</span>
      </button>
    </section>
  );
}
