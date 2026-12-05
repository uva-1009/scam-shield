import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  ExternalLink,
  MessageCircle,
  PhoneCall,
  PhoneIncoming,
  Search,
  ShieldAlert,
  ShieldCheck,
  User,
} from 'lucide-react';
import type {
  CallMetadata,
  EvidenceItem,
  FactCheckResult,
  PoliceReportDraft,
  RedFlagItem,
  TranscriptEntry,
} from '../types';
import type { UiStrings } from '../utils/i18n';
import {
  buildWhatsAppShareUrl,
  clampRiskScore,
  deriveCallVerdict,
  formatDuration,
  formatPoliceReportAsText,
} from '../utils/safety';
import { getFalseFactChecks, isSafeHttpUrl } from '../utils/factCheck';
import { ChatTranscript } from './ChatTranscript';

interface PoliceReportViewProps {
  report: PoliceReportDraft;
  riskScore: number;
  timeWastedSeconds: number;
  callMeta: CallMetadata;
  callerClaims: string[];
  redFlags: RedFlagItem[];
  evidence: EvidenceItem[];
  transcript: TranscriptEntry[];
  factChecks: FactCheckResult[];
  generatedAt: string;
  strings: UiStrings;
  onStartNewCheck: () => void;
}

export function PoliceReportView({
  report,
  riskScore,
  timeWastedSeconds,
  callMeta,
  callerClaims,
  redFlags,
  evidence,
  transcript,
  factChecks,
  generatedAt,
  strings,
  onStartNewCheck,
}: PoliceReportViewProps) {
  const [copied, setCopied] = useState(false);

  const safeScore = clampRiskScore(riskScore);
  const verdict = deriveCallVerdict(report.verdict, safeScore);
  const isScam = verdict === 'SCAM';
  const falseFactChecks = getFalseFactChecks(factChecks);

  const claimedIdentity =
    report.claimed_identity?.trim() ||
    (callerClaims.length > 0 ? callerClaims.join(' · ') : 'Unknown / not stated');

  // Merge Gemini 4 red_flag_quotes with live redFlags and fallback plain red_flags
  const quotedFlags: Array<{ quote: string; why: string }> = [];
  const seenQuotes = new Set<string>();
  const addQuotedFlag = (quote: string, why: string) => {
    const cleanQuote = quote.trim();
    const cleanWhy = why.trim();
    if (!cleanQuote && !cleanWhy) return;
    const key = (cleanQuote || cleanWhy).toLowerCase();
    if (seenQuotes.has(key)) return;
    seenQuotes.add(key);
    quotedFlags.push({ quote: cleanQuote, why: cleanWhy });
  };
  for (const item of report.red_flag_quotes ?? []) {
    addQuotedFlag(item.quote, item.why);
  }
  for (const item of redFlags) {
    addQuotedFlag(item.quote, item.why);
  }
  if (quotedFlags.length === 0) {
    for (const flagText of report.red_flags ?? []) {
      addQuotedFlag('', flagText);
    }
  }

  // Merge Gemini 4 scammer_details with live decoy evidence items (bank accounts, names, links, numbers)
  const mentionedDetails: Array<{ type: string; value: string }> = [];
  const seenDetails = new Set<string>();
  const addDetail = (type: string, value: string) => {
    const cleanVal = value.trim();
    if (!cleanVal) return;
    const key = cleanVal.toLowerCase();
    if (seenDetails.has(key)) return;
    seenDetails.add(key);
    mentionedDetails.push({ type: type.trim() || 'Detail', value: cleanVal });
  };
  for (const d of report.scammer_details ?? []) {
    addDetail(d.type, d.value);
  }
  for (const ev of evidence) {
    addDetail(strings.evidenceLabels[ev.type] || ev.type, ev.value);
  }

  const plainTextReport = formatPoliceReportAsText(report, {
    generatedAt,
    riskScore: safeScore,
    timeWastedSeconds,
    callMeta,
    evidence,
    redFlags,
    transcript,
    factChecks,
  });

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(plainTextReport);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = plainTextReport;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 3000);
    }
  };

  const whatsappUrl = buildWhatsAppShareUrl(report.family_message);

  return (
    <section className="space-y-5 animate-screen-in" data-mode="report-ready">
      {/* 1. VERDICT (Scam / Safe) + RISK SCORE + SCAM TYPE */}
      <div
        className={`rounded-[28px] p-6 text-white shadow-lg space-y-4 ${
          isScam
            ? 'bg-gradient-to-br from-[#DC2626] via-[#B91C1C] to-[#991B1B]'
            : 'bg-gradient-to-br from-[#059669] via-[#047857] to-[#065F46]'
        }`}
        data-testid="report-verdict-card"
        data-verdict={verdict}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15">
              {isScam ? (
                <ShieldAlert className="h-9 w-9 text-white" strokeWidth={2.5} aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-9 w-9 text-white" strokeWidth={2.5} aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[18px] font-bold text-white/85">Final Call Report</p>
              <h1 className="text-[34px] font-extrabold leading-none tracking-tight">
                {isScam ? 'Scam' : 'Safe'}
              </h1>
            </div>
          </div>

          <div className="text-right shrink-0">
            <p className="text-[16px] font-bold text-white/80">Risk score</p>
            <p className="font-mono-tabular text-[36px] font-extrabold leading-none">
              {safeScore}%
            </p>
          </div>
        </div>

        <div className="border-t border-white/20 pt-3.5 space-y-1">
          <p className="text-[17px] font-semibold text-white/80">Scam type</p>
          <p className="text-[23px] font-extrabold leading-snug">
            {report.scam_type || (isScam ? 'Suspected Phone Scam' : 'None — Genuine Call')}
          </p>
        </div>

        {timeWastedSeconds > 0 && (
          <div className="inline-flex items-center gap-2 rounded-xl bg-black/20 px-4 py-2 text-[19px] font-bold text-yellow-200">
            <Clock className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>
              Scammer time wasted:{' '}
              <strong className="font-mono-tabular text-white">
                {formatDuration(timeWastedSeconds)}
              </strong>
            </span>
          </div>
        )}
      </div>

      {/* PRIMARY ACTION BUTTONS: Send to family, Copy police report, New call */}
      <div className="space-y-3" data-testid="report-primary-actions">
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[78px] w-full inline-flex items-center justify-center gap-3 rounded-[22px] bg-[#047857] px-6 py-4 text-[22px] font-extrabold text-white shadow-md hover:bg-[#065F46] transition-colors"
        >
          <MessageCircle className="h-7 w-7 shrink-0" aria-hidden="true" />
          <span>Send to family</span>
        </a>

        <button
          type="button"
          onClick={handleCopy}
          className="min-h-[78px] w-full inline-flex items-center justify-center gap-3 rounded-[22px] bg-[#0F172A] px-6 py-4 text-[22px] font-extrabold text-white shadow-md hover:bg-slate-800 transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-7 w-7 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>Copied!</span>
            </>
          ) : (
            <>
              <Copy className="h-7 w-7 shrink-0" aria-hidden="true" />
              <span>Copy police report</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onStartNewCheck}
          className="min-h-[76px] w-full inline-flex items-center justify-center gap-3 rounded-[22px] border-2 border-slate-300 bg-white px-6 py-4 text-[22px] font-extrabold text-[#0F172A] hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <PhoneIncoming className="h-7 w-7 shrink-0 text-[#047857]" aria-hidden="true" />
          <span>New call</span>
        </button>
      </div>

      {/* 2. CALLER NUMBER, DATE, TIME, CALL LENGTH + WHO CALLER CLAIMED TO BE */}
      <div
        className="rounded-[26px] border border-slate-200 bg-white p-5 space-y-4 shadow-xs"
        data-testid="report-call-details"
      >
        <h2 className="text-[22px] font-extrabold text-[#0F172A]">Call details</h2>

        <dl className="grid grid-cols-2 gap-4">
          <div className="rounded-2xl bg-slate-50 p-3.5">
            <dt className="text-[16px] font-bold text-slate-500">Caller number</dt>
            <dd className="mt-0.5 font-mono-tabular text-[20px] font-extrabold text-[#0F172A] break-words">
              {callMeta.callerNumber}
            </dd>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3.5">
            <dt className="text-[16px] font-bold text-slate-500">Call length</dt>
            <dd className="mt-0.5 font-mono-tabular text-[20px] font-extrabold text-[#0F172A]">
              {formatDuration(callMeta.callLengthSeconds)}
            </dd>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3.5">
            <dt className="text-[16px] font-bold text-slate-500">Date</dt>
            <dd className="mt-0.5 text-[20px] font-extrabold text-[#0F172A]">{callMeta.callDate}</dd>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3.5">
            <dt className="text-[16px] font-bold text-slate-500">Time</dt>
            <dd className="mt-0.5 font-mono-tabular text-[20px] font-extrabold text-[#0F172A]">
              {callMeta.callTime}
            </dd>
          </div>
        </dl>

        <div className="rounded-2xl bg-slate-50 p-4 flex items-start gap-3">
          <User className="h-6 w-6 shrink-0 text-slate-600 mt-0.5" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-[16px] font-bold text-slate-500">Who the caller claimed to be</p>
            <p className="mt-0.5 text-[21px] font-extrabold text-[#0F172A] leading-snug break-words">
              {claimedIdentity}
            </p>
          </div>
        </div>

        <p className="text-[20px] leading-relaxed text-slate-700 pt-1">{report.summary}</p>
      </div>

      {/* 3. RED FLAGS DETECTED (EACH WITH EXACT QUOTE FROM THE CALL) */}
      <div
        className="rounded-[26px] border border-slate-200 bg-white p-5 space-y-3.5 shadow-xs"
        data-testid="report-red-flags"
      >
        <div className="flex items-center gap-2.5">
          <AlertTriangle
            className={`h-6 w-6 shrink-0 ${quotedFlags.length > 0 ? 'text-[#DC2626]' : 'text-[#059669]'}`}
            aria-hidden="true"
          />
          <h2 className="text-[22px] font-extrabold text-[#0F172A]">Red flags detected</h2>
        </div>

        {quotedFlags.length === 0 ? (
          <p className="text-[20px] font-medium text-slate-600">
            No scam red flags were detected on this call.
          </p>
        ) : (
          <div className="space-y-3">
            {quotedFlags.map((flag, idx) => (
              <article
                key={`${flag.quote}-${idx}`}
                className="rounded-2xl border border-red-200 bg-[#FEF2F2] p-4 space-y-1.5"
              >
                {flag.quote && (
                  <p className="text-[20px] font-extrabold text-[#991B1B] leading-snug">
                    “{flag.quote}”
                  </p>
                )}
                {flag.why && (
                  <p className="text-[19px] font-medium text-slate-800 leading-snug">{flag.why}</p>
                )}
              </article>
            ))}
          </div>
        )}
      </div>

      {/* 4. BANK ACCOUNTS, NAMES, LINKS OR NUMBERS MENTIONED */}
      <div
        className="rounded-[26px] border border-slate-200 bg-white p-5 space-y-3.5 shadow-xs"
        data-testid="report-mentioned-details"
      >
        <h2 className="text-[22px] font-extrabold text-[#0F172A]">
          Bank accounts, names, links &amp; numbers mentioned
        </h2>

        {mentionedDetails.length === 0 ? (
          <p className="text-[20px] font-medium text-slate-600">
            No bank accounts, links, or payment numbers were mentioned.
          </p>
        ) : (
          <dl className="divide-y divide-slate-100">
            {mentionedDetails.map((detail, idx) => (
              <div key={`${detail.type}-${idx}`} className="py-3 first:pt-0 last:pb-0">
                <dt className="text-[17px] font-bold text-slate-500">{detail.type}</dt>
                <dd className="text-[21px] font-extrabold text-[#0F172A] break-words">
                  {detail.value}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      {/* 5. FACT-CHECK AGENT EVIDENCE (FALSE CLAIMS) */}
      {falseFactChecks.length > 0 && (
        <div
          className="rounded-[26px] border-2 border-red-200 bg-[#FEF2F2] p-5 space-y-3.5"
          data-testid="report-fact-check-evidence"
        >
          <div className="flex items-center gap-2.5 text-[#991B1B]">
            <Search className="h-6 w-6 shrink-0" aria-hidden="true" />
            <h2 className="text-[22px] font-extrabold leading-tight">
              {strings.factCheckEvidenceHeading}
            </h2>
          </div>

          <div className="space-y-3">
            {falseFactChecks.map((fc) => {
              const safeSources = fc.sources.filter((src) => isSafeHttpUrl(src.url));
              return (
                <article
                  key={fc.id}
                  className="rounded-2xl border border-red-200 bg-white p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center rounded-lg bg-[#DC2626] px-3 py-0.5 text-[17px] font-extrabold text-white">
                      {strings.verdictFalse}
                    </span>
                    <span className="font-mono-tabular text-[17px] font-bold text-slate-500">
                      {fc.checkedAt}
                    </span>
                  </div>
                  <p className="text-[20px] font-extrabold text-[#0F172A] leading-snug">
                    “{fc.claim}”
                  </p>
                  <p className="text-[19px] font-medium text-slate-700 leading-snug">
                    {fc.explanation}
                  </p>
                  {safeSources.length > 0 && (
                    <div className="space-y-2 pt-1">
                      {safeSources.map((src) => (
                        <a
                          key={src.url}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[54px] w-full flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-[18px] font-bold text-[#1D4ED8] hover:bg-blue-50 transition-colors"
                        >
                          <span className="min-w-0 break-words leading-snug">{src.title}</span>
                          <ExternalLink className="h-5 w-5 shrink-0" aria-hidden="true" />
                        </a>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* 6. WHAT AH MA SHOULD DO NEXT */}
      <div
        className="rounded-[26px] border border-emerald-200 bg-[#ECFDF5] p-5 space-y-3.5"
        data-testid="report-next-steps"
      >
        <h2 className="text-[22px] font-extrabold text-[#065F46]">What Ah Ma should do next</h2>
        <ol className="list-decimal pl-6 space-y-2.5 text-[20px] font-semibold text-[#064E3B] leading-snug">
          {(report.recommended_actions.length > 0
            ? report.recommended_actions
            : [
                'Block the caller number and do not call back any number they gave.',
                'Call the 24/7 ScamShield Helpline at 1799 if you are ever unsure.',
              ]
          ).map((step, idx) => (
            <li key={`${step}-${idx}`}>{step}</li>
          ))}
        </ol>

        {isScam && (
          <div className="grid grid-cols-1 gap-2.5 pt-2 sm:grid-cols-2">
            <a
              href="https://eservices.police.gov.sg"
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[64px] inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1D4ED8] px-4 py-3 text-center text-[19px] font-extrabold text-white hover:bg-[#1E40AF] transition-colors"
            >
              <ExternalLink className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>police.gov.sg</span>
            </a>
            <a
              href="tel:1799"
              className="min-h-[64px] inline-flex items-center justify-center gap-2 rounded-2xl bg-[#991B1B] px-4 py-3 text-center text-[19px] font-extrabold text-white hover:bg-[#7F1D1D] transition-colors"
            >
              <PhoneCall className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>Call 1799</span>
            </a>
          </div>
        )}
      </div>

      {/* 7. FULL TIMESTAMPED TRANSCRIPT */}
      <div
        className="rounded-[26px] border border-slate-200 bg-white p-5 space-y-4 shadow-xs"
        data-testid="report-full-transcript"
      >
        <h2 className="text-[22px] font-extrabold text-[#0F172A]">Full timestamped transcript</h2>
        <ChatTranscript
          transcript={transcript}
          emptyMessage="No speech was captured during this call."
          maxHeightClass=""
          autoScroll={false}
          testId="report-transcript-bubbles"
        />
      </div>
    </section>
  );
}
