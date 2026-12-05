import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  FileText,
  Loader2,
  Mic,
  PhoneCall,
  SearchCheck,
  ShieldAlert,
  Sparkles,
  Square,
} from 'lucide-react';
import type {
  FactCheckResult,
  LanguageCode,
  RedFlagItem,
  RiskUpdatePayload,
  TranscriptEntry,
} from '../types';
import type { UiStrings } from '../utils/i18n';
import { getRiskLevel } from '../utils/safety';
import { RiskMeterCard } from './RiskMeterCard';
import { FactCheckPanel } from './FactCheckPanel';
import { ChatTranscript } from './ChatTranscript';

interface SimpleModeViewProps {
  language: LanguageCode;
  strings: UiStrings;
  isRecording: boolean;
  isAnalyzingChunk: boolean;
  chunkCountdown: number;
  micLevel: number;
  riskScore: number;
  scamType: string;
  callerClaims: string[];
  redFlags: RedFlagItem[];
  transcript: TranscriptEntry[];
  factChecks: FactCheckResult[];
  isFactChecking: boolean;
  simpleError: string | null;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onActivateSimpleDecoy: () => void;
  onStopAndReport: () => void;
  onBackToLive: () => void;
  onTextCheckResult: (text: string, result: RiskUpdatePayload) => void;
  onCreateReportFromSimple: (text: string, result: RiskUpdatePayload) => void;
}

export function SimpleModeView({
  language,
  strings,
  isRecording,
  isAnalyzingChunk,
  chunkCountdown,
  micLevel,
  riskScore,
  scamType,
  callerClaims,
  redFlags,
  transcript,
  factChecks,
  isFactChecking,
  simpleError,
  onStartRecording,
  onStopRecording,
  onActivateSimpleDecoy,
  onStopAndReport,
  onBackToLive,
  onTextCheckResult,
  onCreateReportFromSimple,
}: SimpleModeViewProps) {
  const [showTextChecker, setShowTextChecker] = useState(false);
  const [text, setText] = useState('');
  const [textLoading, setTextLoading] = useState(false);
  const [textError, setTextError] = useState<string | null>(null);
  const [textResult, setTextResult] = useState<RiskUpdatePayload | null>(null);

  const riskLevel = getRiskLevel(riskScore);
  const isUrgentAlert = riskLevel === 'alert';
  const micBarCount = Math.min(5, Math.max(1, Math.round(micLevel * 28)));

  const handleTextCheck = async () => {
    const trimmed = text.trim();
    if (!trimmed) {
      setTextError(strings.simpleInputLabel);
      return;
    }
    setTextLoading(true);
    setTextError(null);
    try {
      const res = await fetch('/api/analyze-simple', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed, language }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not check this text right now.');
      }
      const parsed = data.result as RiskUpdatePayload;
      setTextResult(parsed);
      onTextCheckResult(trimmed, parsed);
    } catch (err) {
      setTextError(err instanceof Error ? err.message : 'Simple check failed.');
    } finally {
      setTextLoading(false);
    }
  };

  return (
    <section
      className="space-y-5 animate-screen-in"
      data-mode="simple-mode"
      data-risk-level={riskLevel}
    >
      {/* RED SCAM ALERT BANNER AT 70+ */}
      {isUrgentAlert && (
        <div
          role="alert"
          aria-live="assertive"
          data-testid="simple-scam-alert-banner"
          className="rounded-[26px] border-2 border-yellow-300 bg-[#991B1B] p-5 text-white shadow-xl space-y-4"
        >
          <div className="flex items-start gap-3.5">
            <ShieldAlert className="h-10 w-10 shrink-0 text-yellow-300 mt-0.5" aria-hidden="true" />
            <div className="space-y-1.5">
              <h1 className="text-[26px] font-extrabold leading-tight text-yellow-200">
                {strings.scamAlertHeading}
              </h1>
              <p className="text-[20px] font-bold leading-snug text-white">
                {strings.scamAlertWarning}
              </p>
            </div>
          </div>

          <div className="space-y-3 pt-1">
            <button
              type="button"
              onClick={onActivateSimpleDecoy}
              className="btn-decoy-glow min-h-[78px] w-full inline-flex items-center justify-center gap-3 rounded-2xl bg-[#FACC15] px-5 py-4 text-center text-[22px] font-extrabold text-[#0F172A] hover:bg-[#FDE047] transition-colors cursor-pointer"
            >
              <Sparkles className="h-7 w-7 shrink-0" aria-hidden="true" />
              <span>{strings.letGeminiHandle}</span>
            </button>

            <a
              href="tel:1799"
              onClick={onStopAndReport}
              className="min-h-[76px] w-full inline-flex items-center justify-center gap-3 rounded-2xl bg-white px-5 py-4 text-center text-[22px] font-extrabold text-[#991B1B] hover:bg-red-50 transition-colors"
            >
              <PhoneCall className="h-7 w-7 shrink-0" aria-hidden="true" />
              <span>{strings.hangUpCall1799}</span>
            </a>
          </div>
        </div>
      )}

      {/* MAIN SIMPLE GUARD RECORDING CARD */}
      <div className="rounded-[26px] border border-slate-200 bg-white p-5 text-[#0F172A] space-y-4 shadow-xs">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToLive}
            className="min-h-[54px] inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-[18px] font-bold text-[#0F172A] hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>Back</span>
          </button>
          <span className="text-[18px] font-bold text-slate-500">Simple Mode</span>
        </div>

        <div>
          <h1 className="text-[26px] font-extrabold text-[#0F172A] leading-tight">
            {strings.simpleModeTitle}
          </h1>
          <p className="mt-1 text-[19px] text-slate-600">{strings.simpleModeSubtitle}</p>
        </div>

        {!isRecording ? (
          <button
            type="button"
            onClick={onStartRecording}
            className="min-h-[84px] w-full inline-flex items-center justify-center gap-3 rounded-2xl bg-[#047857] px-6 py-4 text-[24px] font-extrabold text-white shadow-md hover:bg-[#065F46] active:scale-[0.98] transition-all cursor-pointer"
          >
            <Mic className="h-8 w-8 shrink-0" strokeWidth={2.5} aria-hidden="true" />
            <span>{strings.recordCallButton}</span>
          </button>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-[#ECFDF5] px-4 py-3.5 text-[#065F46]">
              <div className="flex items-center gap-3">
                <div className="flex items-end gap-1 h-6" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((bar) => (
                    <span
                      key={bar}
                      className={`w-1.5 rounded-full transition-all duration-100 ${
                        bar <= micBarCount ? 'bg-[#047857]' : 'bg-emerald-200'
                      }`}
                      style={{ height: `${bar * 4 + 4}px` }}
                    />
                  ))}
                </div>
                <span className="text-[19px] font-extrabold">
                  {strings.recordingChunkStatus}{' '}
                  <span className="font-mono-tabular">{chunkCountdown}s</span>
                </span>
              </div>

              {isAnalyzingChunk && (
                <div className="flex items-center gap-2 text-[18px] font-bold text-[#047857]">
                  <Loader2 className="h-5 w-5 animate-spin shrink-0" aria-hidden="true" />
                  <span>Checking…</span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onStopRecording}
              className="min-h-[76px] w-full inline-flex items-center justify-center gap-3 rounded-2xl bg-[#DC2626] px-6 py-4 text-[22px] font-extrabold text-white hover:bg-[#B91C1C] transition-colors cursor-pointer"
            >
              <Square className="h-6 w-6 shrink-0" aria-hidden="true" />
              <span>{strings.stopRecordingButton}</span>
            </button>
          </div>
        )}

        {simpleError && (
          <div
            role="alert"
            className="rounded-2xl border border-amber-300 bg-[#FFFBEB] p-4 text-[19px] font-bold text-[#92400E] flex items-start gap-2.5"
          >
            <AlertTriangle className="h-6 w-6 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{simpleError}</span>
          </div>
        )}
      </div>

      {/* RISK METER */}
      <RiskMeterCard
        riskScore={riskScore}
        scamType={scamType}
        redFlags={redFlags}
        strings={strings}
        compact
      />

      {/* CHAT BUBBLES TRANSCRIPT */}
      <div className="rounded-[26px] border border-slate-200 bg-white p-5 text-[#0F172A] space-y-4 shadow-xs">
        <h2 className="text-[22px] font-extrabold text-[#0F172A] pb-3 border-b border-slate-100">
          {strings.liveTranscript}
        </h2>

        <ChatTranscript
          transcript={transcript}
          emptyMessage={strings.waitingForSpeech}
          maxHeightClass="max-h-[300px]"
          testId="simple-transcript-list"
        />

        {transcript.length > 0 && (
          <button
            type="button"
            onClick={onStopAndReport}
            className="min-h-[76px] w-full inline-flex items-center justify-center gap-3 rounded-2xl bg-[#0F172A] px-6 py-4 text-[22px] font-extrabold text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <FileText className="h-6 w-6 shrink-0" aria-hidden="true" />
            <span>{strings.stopAndReport}</span>
          </button>
        )}
      </div>

      {/* FACT CHECK PANEL */}
      <FactCheckPanel
        factChecks={factChecks}
        isInvestigating={isFactChecking}
        strings={strings}
      />

      {callerClaims.length > 0 && (
        <div className="rounded-[24px] border border-slate-200 bg-white p-5 text-[#0F172A] space-y-2 shadow-xs">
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

      {/* OPTIONAL COLLAPSIBLE TEXT CHECK FALLBACK */}
      <div className="rounded-[24px] border border-slate-200 bg-white p-5 text-[#0F172A] space-y-4 shadow-xs">
        <button
          type="button"
          onClick={() => setShowTextChecker((v) => !v)}
          aria-expanded={showTextChecker}
          className="min-h-[64px] w-full flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-5 py-3 text-left text-[20px] font-extrabold text-[#0F172A] hover:bg-slate-100 transition-colors cursor-pointer"
        >
          <span>{strings.simpleTextToggle}</span>
          {showTextChecker ? (
            <ChevronUp className="h-6 w-6 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-6 w-6 shrink-0" aria-hidden="true" />
          )}
        </button>

        {showTextChecker && (
          <div className="space-y-4">
            <div className="space-y-2">
              <label
                htmlFor="simple-call-input"
                className="block text-[20px] font-extrabold text-[#0F172A]"
              >
                {strings.simpleInputLabel}
              </label>
              <textarea
                id="simple-call-input"
                rows={4}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={strings.simpleInputPlaceholder}
                className="w-full rounded-2xl border border-slate-300 bg-slate-50 p-4 text-[20px] leading-snug text-[#0F172A] placeholder:text-slate-400"
              />
            </div>

            {textError && (
              <div
                role="alert"
                className="rounded-2xl border border-red-300 bg-[#FEF2F2] p-4 text-[19px] font-bold text-[#991B1B]"
              >
                {textError}
              </div>
            )}

            <div className="space-y-3">
              <button
                type="button"
                onClick={handleTextCheck}
                disabled={textLoading}
                className="min-h-[72px] w-full inline-flex items-center justify-center gap-3 rounded-2xl bg-[#047857] px-6 py-3.5 text-[21px] font-extrabold text-white hover:bg-[#065F46] disabled:opacity-60 transition-colors cursor-pointer"
              >
                <SearchCheck className="h-6 w-6 shrink-0" aria-hidden="true" />
                <span>{textLoading ? strings.simpleChecking : strings.simpleCheckButton}</span>
              </button>

              {textResult && (
                <button
                  type="button"
                  onClick={() => onCreateReportFromSimple(text.trim(), textResult)}
                  className="min-h-[72px] w-full inline-flex items-center justify-center gap-3 rounded-2xl bg-[#0F172A] px-6 py-3.5 text-[21px] font-extrabold text-white hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <FileText className="h-6 w-6 shrink-0" aria-hidden="true" />
                  <span>{strings.simpleCreateReport}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
