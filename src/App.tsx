import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, ShieldAlert } from 'lucide-react';
import { TopBar } from './components/TopBar';
import { PhoneScreenerView } from './components/PhoneScreenerView';
import { DecoyView } from './components/DecoyView';
import { ScamBlockedView } from './components/ScamBlockedView';
import { PoliceReportView } from './components/PoliceReportView';
import { SimpleModeView } from './components/SimpleModeView';
import { FooterBar } from './components/FooterBar';
import { LiveAudioController } from './utils/liveClient';
import {
  playPhoneRingChime,
  playSavedGrandchildVoice,
  triggerScamAlertFeedback,
} from './utils/audioAlert';
import { ChunkedCallRecorder, SilenceTurnRecorder, type RecordedAudioClip } from './utils/simpleRecorder';
import { TtsSpeechController } from './utils/ttsClient';
import { UI_STRINGS } from './utils/i18n';
import {
  applyMaxRiskDrop,
  clampRiskScore,
  deleteAllLocalData,
  formatDuration,
  getDecoyAutoEndPhase,
  getRiskLevel,
  loadGrandchildVoice,
  loadSavedCases,
  loadSavedLanguage,
  normalizePutThroughPayload,
  SCAM_BLOCKED_INTERSTITIAL_MS,
  saveCaseRecord,
  saveLanguage,
  shouldAutoHandoverToDecoy,
} from './utils/safety';
import {
  buildClaimFromEvidence,
  FACT_CHECK_INTERVAL_MS,
  FactCheckQueue,
  normalizeVerdict,
} from './utils/factCheck';
import {
  PREVIEW_ALERT_FLAGS,
  PREVIEW_CALL_META,
  PREVIEW_DECOY_EVIDENCE,
  PREVIEW_DECOY_TRANSCRIPT,
  PREVIEW_FACT_CHECKS,
  PREVIEW_PUT_THROUGH,
  PREVIEW_REPORT_DRAFT,
  PREVIEW_SAFE_REPORT_DRAFT,
  PREVIEW_SCREENING_FLAGS,
  PREVIEW_SCREENING_TRANSCRIPT,
} from './utils/previewData';
import type {
  AppMode,
  CallMetadata,
  EvidenceItem,
  FactCheckResult,
  FactCheckSource,
  LanguageCode,
  PoliceReportDraft,
  PutThroughPayload,
  RedFlagItem,
  RiskUpdatePayload,
  SavedCaseRecord,
  SimpleDecoyTurnPhase,
  SimpleDecoyTurnResponse,
  SimpleGuardChunkResponse,
  TranscriptEntry,
  TranscriptSpeaker,
} from './types';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function createInitialCallMeta(callerNumber = '+65 8XXX XXXX'): CallMetadata {
  const now = new Date();
  return {
    callerNumber,
    callDate: now.toLocaleDateString('en-SG', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }),
    callTime: now.toLocaleTimeString('en-SG', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }),
    callLengthSeconds: 0,
  };
}

function appendTranscriptChunk(
  prev: TranscriptEntry[],
  speaker: TranscriptSpeaker,
  rawChunk: string,
  timestamp: string
): TranscriptEntry[] {
  const chunk = rawChunk.replace(/\s+/g, ' ').trim();
  if (!chunk) return prev;

  const last = prev[prev.length - 1];
  if (last && last.speaker === speaker && last.text.length < 220) {
    const needsSpace =
      last.text.length > 0 &&
      !/[\s\u4e00-\u9fff]$/.test(last.text) &&
      !/^[,.;:!?，。！？\u4e00-\u9fff]/.test(chunk);
    const updated: TranscriptEntry = {
      ...last,
      text: `${last.text}${needsSpace ? ' ' : ''}${chunk}`,
    };
    return [...prev.slice(0, -1), updated];
  }

  return [
    ...prev,
    {
      id: makeId('tr'),
      speaker,
      text: chunk,
      timestamp,
    },
  ];
}

export default function App() {
  const [language, setLanguage] = useState<LanguageCode>(() => loadSavedLanguage());
  const [languagePickerOpen, setLanguagePickerOpen] = useState(false);

  // Start directly on the clean phone Home screen (no scam fact landing screen)
  const [mode, setMode] = useState<AppMode>('home_idle');
  const [grandchildVoiceUrl, setGrandchildVoiceUrl] = useState<string | null>(() =>
    loadGrandchildVoice()
  );
  const [isConnecting, setIsConnecting] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [simpleError, setSimpleError] = useState<string | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);

  const [riskScore, setRiskScore] = useState(0);
  const [scamType, setScamType] = useState('');
  const [callerClaims, setCallerClaims] = useState<string[]>([]);
  const [redFlags, setRedFlags] = useState<RedFlagItem[]>([]);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [evidence, setEvidence] = useState<EvidenceItem[]>([]);
  const [factChecks, setFactChecks] = useState<FactCheckResult[]>([]);
  const [isFactChecking, setIsFactChecking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [callMeta, setCallMeta] = useState<CallMetadata>(() => createInitialCallMeta());

  const [isSimpleRecording, setIsSimpleRecording] = useState(false);
  const [isAnalyzingChunk, setIsAnalyzingChunk] = useState(false);
  const [chunkCountdown, setChunkCountdown] = useState(8);
  const [simpleDecoyPhase, setSimpleDecoyPhase] = useState<SimpleDecoyTurnPhase>('idle');

  const [putThrough, setPutThrough] = useState<PutThroughPayload | null>(null);
  const [connectedSeconds, setConnectedSeconds] = useState(0);
  const [decoyElapsedSeconds, setDecoyElapsedSeconds] = useState(0);

  const [activeReport, setActiveReport] = useState<PoliceReportDraft | null>(null);
  const [reportGeneratedAt, setReportGeneratedAt] = useState<string>('');
  const [savedCases, setSavedCases] = useState<SavedCaseRecord[]>(() => loadSavedCases());

  const liveControllerRef = useRef<LiveAudioController | null>(null);
  const chunkRecorderRef = useRef<ChunkedCallRecorder | null>(null);
  const silenceRecorderRef = useRef<SilenceTurnRecorder | null>(null);
  const ttsControllerRef = useRef<TtsSpeechController | null>(null);

  const callStartedAtRef = useRef<number>(Date.now());
  const hasHandedOffToDecoyRef = useRef<boolean>(false);
  const hasSentDecoyGoodbyeRef = useRef<boolean>(false);
  const hasTriggeredAutoHangupRef = useRef<boolean>(false);
  const hasSpokenSimpleAlertRef = useRef<boolean>(false);
  const isPreviewModeRef = useRef<boolean>(false);
  const simpleDecoyRunIdRef = useRef<number>(0);
  const simpleGuardQueueRef = useRef<Promise<void>>(Promise.resolve());
  const putThroughTimerRef = useRef<number | null>(null);
  const blockedInterstitialTimerRef = useRef<number | null>(null);
  const factCheckQueueRef = useRef<FactCheckQueue>(new FactCheckQueue(FACT_CHECK_INTERVAL_MS));
  const factCheckTimerRef = useRef<number | null>(null);
  const factCheckSessionIdRef = useRef<number>(0);

  const transcriptRef = useRef<TranscriptEntry[]>([]);
  const evidenceRef = useRef<EvidenceItem[]>([]);
  const factChecksRef = useRef<FactCheckResult[]>([]);
  const redFlagsRef = useRef<RedFlagItem[]>([]);
  const callerClaimsRef = useRef<string[]>([]);
  const putThroughRef = useRef<PutThroughPayload | null>(null);
  const callMetaRef = useRef<CallMetadata>(callMeta);
  const riskScoreRef = useRef<number>(0);
  const scamTypeRef = useRef<string>('');
  const decoySecondsRef = useRef<number>(0);
  const languageRef = useRef<LanguageCode>(language);
  const grandchildVoiceRef = useRef<string | null>(grandchildVoiceUrl);

  transcriptRef.current = transcript;
  evidenceRef.current = evidence;
  factChecksRef.current = factChecks;
  redFlagsRef.current = redFlags;
  callerClaimsRef.current = callerClaims;
  putThroughRef.current = putThrough;
  callMetaRef.current = callMeta;
  riskScoreRef.current = riskScore;
  scamTypeRef.current = scamType;
  decoySecondsRef.current = decoyElapsedSeconds;
  languageRef.current = language;
  grandchildVoiceRef.current = grandchildVoiceUrl;

  const strings = UI_STRINGS[language];

  if (!ttsControllerRef.current) {
    ttsControllerRef.current = new TtsSpeechController();
  }

  const getRelativeTimestamp = useCallback(() => {
    const secs = Math.max(0, Math.floor((Date.now() - callStartedAtRef.current) / 1000));
    return formatDuration(secs);
  }, []);

  const clearPendingTimers = useCallback(() => {
    if (putThroughTimerRef.current !== null) {
      window.clearTimeout(putThroughTimerRef.current);
      putThroughTimerRef.current = null;
    }
    if (blockedInterstitialTimerRef.current !== null) {
      window.clearTimeout(blockedInterstitialTimerRef.current);
      blockedInterstitialTimerRef.current = null;
    }
  }, []);

  const stopAllAudioAndRecorders = useCallback(() => {
    simpleDecoyRunIdRef.current += 1;
    liveControllerRef.current?.stop();
    liveControllerRef.current = null;

    chunkRecorderRef.current?.stop();
    chunkRecorderRef.current = null;

    silenceRecorderRef.current?.release();
    silenceRecorderRef.current = null;

    ttsControllerRef.current?.stop();

    setIsConnecting(false);
    setIsSimpleRecording(false);
    setIsAnalyzingChunk(false);
    setSimpleDecoyPhase('idle');
    setMicLevel(0);
  }, []);

  const clearFactCheckTimer = useCallback(() => {
    if (factCheckTimerRef.current !== null) {
      window.clearTimeout(factCheckTimerRef.current);
      factCheckTimerRef.current = null;
    }
  }, []);

  const stopFactChecker = useCallback(() => {
    factCheckSessionIdRef.current += 1;
    clearFactCheckTimer();
    factCheckQueueRef.current.reset();
    setIsFactChecking(false);
  }, [clearFactCheckTimer]);

  const resetFactChecker = useCallback(() => {
    stopFactChecker();
    setFactChecks([]);
  }, [stopFactChecker]);

  const pumpFactCheckQueue = useCallback(() => {
    const sessionId = factCheckSessionIdRef.current;
    const queue = factCheckQueueRef.current;
    const delay = queue.getDelayUntilNextMs(Date.now());
    if (delay === null) return;

    if (delay > 0) {
      clearFactCheckTimer();
      factCheckTimerRef.current = window.setTimeout(() => {
        factCheckTimerRef.current = null;
        pumpFactCheckQueue();
      }, delay + 25);
      return;
    }

    const claim = queue.tryStartNext(Date.now());
    if (!claim) return;

    setIsFactChecking(true);

    void (async () => {
      try {
        const res = await fetch('/api/fact-check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            claim,
            language: languageRef.current,
          }),
        });
        const data = await res.json();
        if (factCheckSessionIdRef.current !== sessionId) return;
        if (res.ok && data?.result) {
          const r = data.result as {
            claim?: string;
            verdict?: string;
            explanation?: string;
            sources?: FactCheckSource[];
          };
          const item: FactCheckResult = {
            id: makeId('fc'),
            claim: String(r.claim || claim),
            verdict: normalizeVerdict(r.verdict),
            explanation: String(r.explanation || ''),
            sources: Array.isArray(r.sources) ? r.sources : [],
            checkedAt: getRelativeTimestamp(),
          };
          setFactChecks((prev) => [item, ...prev]);
        }
      } catch {
        // Non-blocking background agent: ignore transient errors so live call continues smoothly
      } finally {
        if (factCheckSessionIdRef.current === sessionId) {
          queue.finishCurrent();
          setIsFactChecking(false);
          pumpFactCheckQueue();
        }
      }
    })();
  }, [clearFactCheckTimer, getRelativeTimestamp]);

  const enqueueFactCheckClaims = useCallback(
    (claims: readonly string[]) => {
      if (!claims.length) return;
      const added = factCheckQueueRef.current.enqueue(claims);
      if (added > 0) {
        pumpFactCheckQueue();
      }
    },
    [pumpFactCheckQueue]
  );

  // Deterministic preview state via URL query parameter only (no visible debug UI)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const preview = params.get('preview');
    if (!preview) return;
    isPreviewModeRef.current = true;

    if (preview === 'screening') {
      setMode('screening_active');
      setRiskScore(48);
      setScamType('Government Official Impersonation');
      setCallerClaims(['Inspector Tan Wei Ming (SPF Anti-Scam Division)', 'Badge SPF-88412']);
      setRedFlags(PREVIEW_SCREENING_FLAGS);
      setTranscript(PREVIEW_SCREENING_TRANSCRIPT);
      setFactChecks(PREVIEW_FACT_CHECKS);
      setIsFactChecking(true);
      factCheckQueueRef.current.markSeen(PREVIEW_FACT_CHECKS.map((fc) => fc.claim));
    } else if (preview === 'screening-high') {
      setMode('screening_active');
      setRiskScore(88);
      setScamType('Government Official Impersonation');
      setCallerClaims(['Inspector Tan Wei Ming (SPF Anti-Scam Division)', 'Badge SPF-88412']);
      setRedFlags(PREVIEW_ALERT_FLAGS);
      setTranscript(PREVIEW_SCREENING_TRANSCRIPT);
      setFactChecks(PREVIEW_FACT_CHECKS);
      factCheckQueueRef.current.markSeen(PREVIEW_FACT_CHECKS.map((fc) => fc.claim));
    } else if (preview === 'putthrough') {
      setMode('put_through_ringing');
      setPutThrough(PREVIEW_PUT_THROUGH);
      setRiskScore(5);
    } else if (preview === 'decoy') {
      setMode('decoy_split_active');
      setRiskScore(95);
      setScamType('Government Official Impersonation');
      setRedFlags(PREVIEW_ALERT_FLAGS);
      setDecoyElapsedSeconds(42);
      setTranscript(PREVIEW_DECOY_TRANSCRIPT);
      setEvidence(PREVIEW_DECOY_EVIDENCE);
      setFactChecks(PREVIEW_FACT_CHECKS);
      factCheckQueueRef.current.markSeen(PREVIEW_FACT_CHECKS.map((fc) => fc.claim));
      hasHandedOffToDecoyRef.current = true;
    } else if (preview === 'blocked') {
      setMode('scam_blocked_interstitial');
      setDecoyElapsedSeconds(60);
      setRiskScore(95);
    } else if (preview === 'simple-alert') {
      setMode('simple_mode');
      setRiskScore(92);
      setScamType('Government Official Impersonation');
      setCallerClaims([
        'Inspector Tan Wei Ming (SPF Anti-Scam Division)',
        'Badge SPF-88412',
        'Demands $12,000 PayNow transfer and SMS OTP',
      ]);
      setRedFlags(PREVIEW_ALERT_FLAGS);
      setFactChecks(PREVIEW_FACT_CHECKS);
      factCheckQueueRef.current.markSeen(PREVIEW_FACT_CHECKS.map((fc) => fc.claim));
      setTranscript([
        {
          id: 'pv-sa1',
          speaker: 'CALLER',
          text: 'This is Inspector Tan Wei Ming from Singapore Police Force. Do not tell your family or you will be arrested today. Transfer $12,000 via PayNow and read me the SMS OTP.',
          timestamp: '00:16',
        },
      ]);
      hasSpokenSimpleAlertRef.current = true;
    } else if (preview === 'simple-decoy') {
      setMode('simple_decoy_active');
      setSimpleDecoyPhase('recording');
      setRiskScore(95);
      setScamType('Government Official Impersonation');
      setRedFlags(PREVIEW_ALERT_FLAGS);
      setDecoyElapsedSeconds(42);
      setTranscript(PREVIEW_DECOY_TRANSCRIPT);
      setEvidence(PREVIEW_DECOY_EVIDENCE);
      setFactChecks(PREVIEW_FACT_CHECKS);
      factCheckQueueRef.current.markSeen(PREVIEW_FACT_CHECKS.map((fc) => fc.claim));
    } else if (preview === 'report') {
      setMode('report_ready');
      setRiskScore(95);
      setScamType(PREVIEW_REPORT_DRAFT.scam_type);
      setCallMeta(PREVIEW_CALL_META);
      setDecoyElapsedSeconds(60);
      setTranscript(PREVIEW_DECOY_TRANSCRIPT);
      setRedFlags(PREVIEW_ALERT_FLAGS);
      setEvidence(PREVIEW_DECOY_EVIDENCE);
      setFactChecks(PREVIEW_FACT_CHECKS);
      setActiveReport(PREVIEW_REPORT_DRAFT);
      setReportGeneratedAt(new Date().toLocaleString('en-SG'));
    } else if (preview === 'report-safe') {
      setMode('report_ready');
      setRiskScore(5);
      setScamType(PREVIEW_SAFE_REPORT_DRAFT.scam_type);
      setCallMeta({
        callerNumber: '+65 9123 4567',
        callDate: '5 Dec 2026',
        callTime: '11:20 AM',
        callLengthSeconds: 46,
      });
      setDecoyElapsedSeconds(0);
      setTranscript([
        {
          id: 'pv-safe1',
          speaker: 'ASSISTANT',
          text: "Hello, this is Madam Tan's assistant. May I know who is calling and what it is about?",
          timestamp: '00:02',
        },
        {
          id: 'pv-safe2',
          speaker: 'CALLER',
          text: 'Hi! This is Wei Ling, Ah Ma’s granddaughter. Just calling to ask if she wants dim sum this Sunday.',
          timestamp: '00:10',
        },
        {
          id: 'pv-safe3',
          speaker: 'ASSISTANT',
          text: 'Okay, let me put you through.',
          timestamp: '00:18',
        },
      ]);
      setRedFlags([]);
      setEvidence([]);
      setFactChecks([]);
      setActiveReport(PREVIEW_SAFE_REPORT_DRAFT);
      setReportGeneratedAt(new Date().toLocaleString('en-SG'));
    }
  }, []);

  // Cleanup audio sessions and timers on unmount
  useEffect(() => {
    return () => {
      clearPendingTimers();
      clearFactCheckTimer();
      stopAllAudioAndRecorders();
    };
  }, [clearFactCheckTimer, clearPendingTimers, stopAllAudioAndRecorders]);

  // Running timer while genuine call is connected
  useEffect(() => {
    if (mode !== 'call_connected') return;
    const interval = window.setInterval(() => {
      setConnectedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [mode]);

  const handleSelectLanguage = (nextLang: LanguageCode) => {
    setLanguage(nextLang);
    saveLanguage(nextLang);
  };

  const resetCallState = useCallback(() => {
    isPreviewModeRef.current = false;
    clearPendingTimers();
    stopAllAudioAndRecorders();
    resetFactChecker();
    setRiskScore(0);
    setScamType('');
    setCallerClaims([]);
    setRedFlags([]);
    setTranscript([]);
    setEvidence([]);
    setPutThrough(null);
    setConnectedSeconds(0);
    setDecoyElapsedSeconds(0);
    setLiveError(null);
    setSimpleError(null);
    setReportError(null);
    setActiveReport(null);
    setCallMeta(createInitialCallMeta());
    hasHandedOffToDecoyRef.current = false;
    hasSentDecoyGoodbyeRef.current = false;
    hasTriggeredAutoHangupRef.current = false;
    hasSpokenSimpleAlertRef.current = false;
    setMode('home_idle');
  }, [clearPendingTimers, resetFactChecker, stopAllAudioAndRecorders]);

  const appendEvidenceItems = useCallback(
    (items: Array<{ type: EvidenceItem['type']; value: string; quote: string }>) => {
      if (!items.length) return;
      const ts = getRelativeTimestamp();
      const claimsToVerify: string[] = [];
      setEvidence((prev) => {
        const next = [...prev];
        for (const ev of items) {
          if (!ev.value) continue;
          const dup = next.some(
            (existing) =>
              existing.type === ev.type &&
              existing.value.toLowerCase() === ev.value.toLowerCase()
          );
          if (!dup) {
            next.unshift({
              id: makeId('ev'),
              type: ev.type,
              value: ev.value,
              quote: ev.quote,
              timestamp: ts,
            });
          }
        }
        return next;
      });
      for (const ev of items) {
        const claim = buildClaimFromEvidence(ev);
        if (claim) claimsToVerify.push(claim);
      }
      if (claimsToVerify.length > 0) {
        enqueueFactCheckClaims(claimsToVerify);
      }
    },
    [enqueueFactCheckClaims, getRelativeTimestamp]
  );

  // ---------------- FINAL REPORT GENERATION (Gemini 4) ----------------
  const generatePoliceReport = useCallback(
    async (overrides?: {
      transcript?: TranscriptEntry[];
      evidence?: EvidenceItem[];
      redFlags?: RedFlagItem[];
      riskScore?: number;
      scamType?: string;
      timeWastedSeconds?: number;
    }) => {
      clearPendingTimers();
      stopAllAudioAndRecorders();
      stopFactChecker();

      const useTranscript = overrides?.transcript ?? transcriptRef.current;
      const useEvidence = overrides?.evidence ?? evidenceRef.current;
      const useFactChecks = factChecksRef.current;
      const useRedFlags = overrides?.redFlags ?? redFlagsRef.current;
      const useCallerClaims = callerClaimsRef.current;
      const usePutThrough = putThroughRef.current;
      const useRiskScore = overrides?.riskScore ?? riskScoreRef.current;
      const useScamType = overrides?.scamType ?? scamTypeRef.current;
      const useTimeWasted = overrides?.timeWastedSeconds ?? decoySecondsRef.current;

      const totalSeconds = Math.max(
        1,
        callMetaRef.current.callLengthSeconds ||
          Math.floor((Date.now() - callStartedAtRef.current) / 1000)
      );
      const finalCallMeta: CallMetadata = {
        ...callMetaRef.current,
        callLengthSeconds: totalSeconds,
      };
      setCallMeta(finalCallMeta);
      callMetaRef.current = finalCallMeta;

      setReportError(null);
      setMode('report_loading');

      try {
        const res = await fetch('/api/report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transcript: useTranscript,
            evidence: useEvidence,
            factChecks: useFactChecks,
            redFlags: useRedFlags,
            callerClaims: useCallerClaims,
            putThrough: usePutThrough,
            callMeta: finalCallMeta,
            riskScore: useRiskScore,
            scamType: useScamType,
            timeWastedSeconds: useTimeWasted,
            language: languageRef.current,
          }),
        });

        const data = await res.json();
        if (!res.ok || !data.report) {
          throw new Error(data.error || 'Could not generate the final call report.');
        }

        const report = data.report as PoliceReportDraft;
        const createdAt = new Date().toLocaleString('en-SG');
        setActiveReport(report);
        setReportGeneratedAt(createdAt);

        const nextSaved = saveCaseRecord({
          id: makeId('case'),
          createdAt,
          scamType: report.scam_type || useScamType || (useRiskScore >= 70 ? 'Suspected Scam' : 'Safe Call'),
          riskScore: useRiskScore,
          timeWastedSeconds: useTimeWasted,
          callMeta: finalCallMeta,
          callerClaims: useCallerClaims,
          transcript: useTranscript,
          redFlags: useRedFlags,
          evidence: useEvidence,
          factChecks: useFactChecks,
          report,
        });
        setSavedCases(nextSaved);
        setMode('report_ready');
      } catch (err) {
        setReportError(
          err instanceof Error ? err.message : 'Final report generation failed.'
        );
        setMode('report_ready');
      }
    },
    [clearPendingTimers, stopAllAudioAndRecorders, stopFactChecker]
  );

  // ---------------- 2-SECOND RED "SCAM CALL BLOCKED" SCREEN -> REPORT ----------------
  const triggerScamBlockedThenReport = useCallback(() => {
    clearPendingTimers();
    stopAllAudioAndRecorders();
    stopFactChecker();

    const elapsedTotal = Math.max(
      1,
      Math.floor((Date.now() - callStartedAtRef.current) / 1000)
    );
    const frozenMeta: CallMetadata = {
      ...callMetaRef.current,
      callLengthSeconds: elapsedTotal,
    };
    setCallMeta(frozenMeta);
    callMetaRef.current = frozenMeta;

    setMode('scam_blocked_interstitial');

    blockedInterstitialTimerRef.current = window.setTimeout(() => {
      blockedInterstitialTimerRef.current = null;
      void generatePoliceReport();
    }, SCAM_BLOCKED_INTERSTITIAL_MS);
  }, [clearPendingTimers, generatePoliceReport, stopAllAudioAndRecorders, stopFactChecker]);

  // Running 60-second decoy timer with 55s Auntie goodbye + 60s automatic hang-up
  useEffect(() => {
    if (mode !== 'decoy_split_active' && mode !== 'simple_decoy_active') return;
    if (isPreviewModeRef.current) return;

    const interval = window.setInterval(() => {
      setDecoyElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [mode]);

  useEffect(() => {
    if (mode !== 'decoy_split_active' && mode !== 'simple_decoy_active') return;
    if (isPreviewModeRef.current) return;

    const phase = getDecoyAutoEndPhase(decoyElapsedSeconds);
    if (phase === 'saying_goodbye' && !hasSentDecoyGoodbyeRef.current) {
      hasSentDecoyGoodbyeRef.current = true;
      if (mode === 'decoy_split_active') {
        liveControllerRef.current?.sayGoodbye();
      } else {
        void ttsControllerRef.current?.speak(
          'Oh dear, my soup is boiling over and my grandson just came home! Bye-bye ah!',
          languageRef.current,
          'auntie'
        );
      }
    } else if (phase === 'hangup' && !hasTriggeredAutoHangupRef.current) {
      hasTriggeredAutoHangupRef.current = true;
      triggerScamBlockedThenReport();
    }
  }, [decoyElapsedSeconds, mode, triggerScamBlockedThenReport]);

  // ---------------- LIVE DECOY (triggered automatically at 95% risk) ----------------
  const handleActivateLiveDecoy = useCallback(async () => {
    clearPendingTimers();
    stopAllAudioAndRecorders();
    setLiveError(null);
    setReportError(null);
    setDecoyElapsedSeconds(0);
    hasSentDecoyGoodbyeRef.current = false;
    hasTriggeredAutoHangupRef.current = false;
    setMode('decoy_split_active');
    setIsConnecting(true);

    const handoverTranscript: TranscriptEntry[] = transcriptRef.current.map((entry) => ({
      ...entry,
      speaker:
        entry.speaker === 'DECOY AUNTIE'
          ? 'DECOY AUNTIE'
          : entry.speaker === 'ASSISTANT'
            ? 'ASSISTANT'
            : 'SCAMMER',
    }));
    setTranscript(handoverTranscript);

    const controller = new LiveAudioController();
    liveControllerRef.current = controller;

    try {
      await controller.start({
        mode: 'decoy',
        language: languageRef.current,
        transcript: handoverTranscript,
        callbacks: {
          onReady: () => {
            setIsConnecting(false);
          },
          onInputTranscript: (chunk) => {
            const ts = getRelativeTimestamp();
            setTranscript((prev) => appendTranscriptChunk(prev, 'SCAMMER', chunk, ts));
          },
          onOutputTranscript: (chunk) => {
            const ts = getRelativeTimestamp();
            setTranscript((prev) => appendTranscriptChunk(prev, 'DECOY AUNTIE', chunk, ts));
          },
          onEvidence: (ev) => {
            appendEvidenceItems([ev]);
          },
          onMicLevel: (rms) => setMicLevel(rms),
          onError: (errMsg) => {
            stopAllAudioAndRecorders();
            setLiveError(errMsg);
          },
          onClosed: () => {
            setIsConnecting(false);
          },
        },
      });
    } catch (err) {
      stopAllAudioAndRecorders();
      setLiveError(
        err instanceof Error ? err.message : 'Unable to start Decoy Auntie session.'
      );
    }
  }, [appendEvidenceItems, clearPendingTimers, getRelativeTimestamp, stopAllAudioAndRecorders]);

  // ---------------- LIVE SCREENER ----------------
  const handleLiveRiskUpdate = useCallback(
    (payload: RiskUpdatePayload) => {
      const score = clampRiskScore(payload.risk_score);
      setRiskScore(score);
      if (payload.scam_type) {
        setScamType(payload.scam_type);
      }
      if (Array.isArray(payload.caller_claims) && payload.caller_claims.length > 0) {
        const cleanClaims = payload.caller_claims.filter(Boolean);
        setCallerClaims((prev) => {
          const merged = new Set([...prev, ...cleanClaims]);
          return Array.from(merged);
        });
        enqueueFactCheckClaims(cleanClaims);
      }
      if (payload.red_flag_quote && payload.red_flag_why) {
        const ts = getRelativeTimestamp();
        setRedFlags((prev) => {
          const exists = prev.some(
            (f) => f.quote.trim().toLowerCase() === payload.red_flag_quote.trim().toLowerCase()
          );
          if (exists) return prev;
          return [
            {
              id: makeId('rf'),
              quote: payload.red_flag_quote,
              why: payload.red_flag_why,
              scamType: payload.scam_type,
              riskScore: score,
              timestamp: ts,
            },
            ...prev,
          ];
        });
      }

      // Switch to Decoy Auntie automatically when scam risk reaches 95%
      if (shouldAutoHandoverToDecoy(score, hasHandedOffToDecoyRef.current)) {
        hasHandedOffToDecoyRef.current = true;
        triggerScamAlertFeedback();
        void handleActivateLiveDecoy();
      }
    },
    [enqueueFactCheckClaims, getRelativeTimestamp, handleActivateLiveDecoy]
  );

  const startLiveScreener = useCallback(async () => {
    stopAllAudioAndRecorders();
    setLiveError(null);
    setReportError(null);
    setMode('screening_active');
    setIsConnecting(true);
    callStartedAtRef.current = Date.now();

    const controller = new LiveAudioController();
    liveControllerRef.current = controller;

    try {
      await controller.start({
        mode: 'screener',
        language: languageRef.current,
        callbacks: {
          onReady: () => {
            setIsConnecting(false);
          },
          onInputTranscript: (chunk) => {
            const ts = getRelativeTimestamp();
            setTranscript((prev) => appendTranscriptChunk(prev, 'CALLER', chunk, ts));
          },
          onOutputTranscript: (chunk) => {
            const ts = getRelativeTimestamp();
            setTranscript((prev) => appendTranscriptChunk(prev, 'ASSISTANT', chunk, ts));
          },
          onRiskUpdate: handleLiveRiskUpdate,
          onPutThrough: (payload) => {
            if (hasHandedOffToDecoyRef.current || riskScoreRef.current >= 40) return;
            const safePayload = normalizePutThroughPayload(payload);
            setPutThrough(safePayload);
            clearPendingTimers();
            putThroughTimerRef.current = window.setTimeout(() => {
              if (hasHandedOffToDecoyRef.current) return;
              stopAllAudioAndRecorders();
              playPhoneRingChime('put_through');
              setMode('put_through_ringing');
            }, 1400);
          },
          onMicLevel: (rms) => setMicLevel(rms),
          onError: (errMsg) => {
            stopAllAudioAndRecorders();
            setLiveError(errMsg);
          },
          onClosed: () => {
            setIsConnecting(false);
          },
        },
      });
    } catch (err) {
      stopAllAudioAndRecorders();
      setLiveError(
        err instanceof Error ? err.message : 'Unable to connect to live call screener.'
      );
    }
  }, [clearPendingTimers, getRelativeTimestamp, handleLiveRiskUpdate, stopAllAudioAndRecorders]);

  // Starts the live call straight away on tapping "Simulate incoming call"
  const handleSimulateIncomingCall = useCallback(() => {
    isPreviewModeRef.current = false;
    clearPendingTimers();
    stopAllAudioAndRecorders();
    resetFactChecker();
    setLiveError(null);
    setSimpleError(null);
    setReportError(null);
    setRiskScore(0);
    setScamType('');
    setCallerClaims([]);
    setRedFlags([]);
    setTranscript([]);
    setEvidence([]);
    setPutThrough(null);
    setConnectedSeconds(0);
    setDecoyElapsedSeconds(0);
    const freshMeta = createInitialCallMeta(UI_STRINGS[languageRef.current].incomingCallerNumber);
    setCallMeta(freshMeta);
    callMetaRef.current = freshMeta;
    hasHandedOffToDecoyRef.current = false;
    hasSentDecoyGoodbyeRef.current = false;
    hasTriggeredAutoHangupRef.current = false;
    hasSpokenSimpleAlertRef.current = false;

    playPhoneRingChime('incoming');
    void startLiveScreener();
  }, [clearPendingTimers, resetFactChecker, startLiveScreener, stopAllAudioAndRecorders]);

  const handleAnswerPutThrough = useCallback(() => {
    clearPendingTimers();
    stopAllAudioAndRecorders();
    stopFactChecker();
    setConnectedSeconds(0);
    setMode('call_connected');
  }, [clearPendingTimers, stopAllAudioAndRecorders, stopFactChecker]);

  const handleEndCallToReport = useCallback(() => {
    if (riskScoreRef.current >= 70) {
      triggerScamBlockedThenReport();
    } else {
      void generatePoliceReport();
    }
  }, [generatePoliceReport, triggerScamBlockedThenReport]);

  // ---------------- SIMPLE GUARD (8-second MediaRecorder chunks) ----------------
  const triggerSimpleAlertVoiceOnce = useCallback((nextScore: number) => {
    if (nextScore >= 70 && !hasSpokenSimpleAlertRef.current) {
      hasSpokenSimpleAlertRef.current = true;
      triggerScamAlertFeedback();
      const lang = languageRef.current;
      const savedVoice = grandchildVoiceRef.current;
      void (async () => {
        if (savedVoice) {
          const played = await playSavedGrandchildVoice(savedVoice);
          if (played) return;
        }
        const warningText = `${UI_STRINGS[lang].scamAlertHeading}. ${UI_STRINGS[lang].scamAlertWarning}`;
        await ttsControllerRef.current?.speak(warningText, lang, 'warning');
      })();
    }
  }, []);

  const processSimpleGuardChunk = useCallback(
    async (clip: RecordedAudioClip) => {
      setIsAnalyzingChunk(true);
      try {
        const res = await fetch('/api/simple-guard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: clip.base64,
            mimeType: clip.mimeType,
            transcript: transcriptRef.current,
            language: languageRef.current,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.result) {
          throw new Error(data.error || 'Could not analyze audio chunk.');
        }
        const result = data.result as SimpleGuardChunkResponse;
        const ts = getRelativeTimestamp();

        if (result.transcript_of_chunk) {
          setTranscript((prev) =>
            appendTranscriptChunk(prev, 'CALLER', result.transcript_of_chunk, ts)
          );
        }

        const smoothedScore = applyMaxRiskDrop(riskScoreRef.current, result.risk_score, 10);
        setRiskScore(smoothedScore);
        riskScoreRef.current = smoothedScore;

        if (result.scam_type) {
          setScamType(result.scam_type);
        }

        if (Array.isArray(result.caller_claims) && result.caller_claims.length > 0) {
          const cleanClaims = result.caller_claims.filter(Boolean);
          setCallerClaims((prev) => {
            const merged = new Set([...prev, ...cleanClaims]);
            return Array.from(merged);
          });
          enqueueFactCheckClaims(cleanClaims);
        }

        if (Array.isArray(result.red_flags) && result.red_flags.length > 0) {
          setRedFlags((prev) => {
            const next = [...prev];
            for (const rf of result.red_flags) {
              if (!rf.quote || !rf.why) continue;
              const exists = next.some(
                (existing) =>
                  existing.quote.trim().toLowerCase() === rf.quote.trim().toLowerCase()
              );
              if (!exists) {
                next.unshift({
                  id: makeId('rf'),
                  quote: rf.quote,
                  why: rf.why,
                  scamType: result.scam_type,
                  riskScore: smoothedScore,
                  timestamp: ts,
                });
              }
            }
            return next;
          });
        }

        setSimpleError(null);
        triggerSimpleAlertVoiceOnce(smoothedScore);
      } catch (err) {
        setSimpleError(
          err instanceof Error ? err.message : 'Simple Guard chunk analysis failed.'
        );
      } finally {
        setIsAnalyzingChunk(false);
      }
    },
    [enqueueFactCheckClaims, getRelativeTimestamp, triggerSimpleAlertVoiceOnce]
  );

  const handleStartSimpleRecording = useCallback(async () => {
    clearPendingTimers();
    stopAllAudioAndRecorders();
    setSimpleError(null);
    setChunkCountdown(8);
    if (transcriptRef.current.length === 0) {
      callStartedAtRef.current = Date.now();
    }

    const recorder = new ChunkedCallRecorder();
    chunkRecorderRef.current = recorder;

    try {
      await recorder.start({
        chunkDurationMs: 8000,
        onMicLevel: (rms) => setMicLevel(rms),
        onCountdown: (secs) => setChunkCountdown(secs),
        onChunk: (clip) => {
          simpleGuardQueueRef.current = simpleGuardQueueRef.current
            .then(() => processSimpleGuardChunk(clip))
            .catch(() => {});
        },
        onError: (msg) => {
          setSimpleError(msg);
          setIsSimpleRecording(false);
        },
      });
      setIsSimpleRecording(true);
    } catch (err) {
      chunkRecorderRef.current = null;
      setIsSimpleRecording(false);
      setSimpleError(
        err instanceof Error ? err.message : 'Could not access microphone for recording.'
      );
    }
  }, [clearPendingTimers, processSimpleGuardChunk, stopAllAudioAndRecorders]);

  const handleStopSimpleRecording = useCallback(() => {
    chunkRecorderRef.current?.stop();
    chunkRecorderRef.current = null;
    setIsSimpleRecording(false);
    setMicLevel(0);
  }, []);

  const handleSimpleTextCheckResult = useCallback(
    (typedText: string, result: RiskUpdatePayload) => {
      const ts = getRelativeTimestamp();
      setTranscript((prev) => appendTranscriptChunk(prev, 'CALLER', typedText, ts));
      const smoothedScore = applyMaxRiskDrop(riskScoreRef.current, result.risk_score, 10);
      setRiskScore(smoothedScore);
      riskScoreRef.current = smoothedScore;
      if (result.scam_type) setScamType(result.scam_type);
      if (result.caller_claims?.length) {
        const cleanClaims = result.caller_claims.filter(Boolean);
        setCallerClaims((prev) => Array.from(new Set([...prev, ...cleanClaims])));
        enqueueFactCheckClaims(cleanClaims);
      }
      if (result.red_flag_quote && result.red_flag_why) {
        setRedFlags((prev) => [
          {
            id: makeId('rf'),
            quote: result.red_flag_quote,
            why: result.red_flag_why,
            scamType: result.scam_type,
            riskScore: smoothedScore,
            timestamp: ts,
          },
          ...prev,
        ]);
      }
      triggerSimpleAlertVoiceOnce(smoothedScore);
    },
    [enqueueFactCheckClaims, getRelativeTimestamp, triggerSimpleAlertVoiceOnce]
  );

  // ---------------- SIMPLE DECOY ----------------
  const runSimpleDecoyLoop = useCallback(
    async (runId: number, includeOpeningGreeting: boolean) => {
      const isCancelled = () => simpleDecoyRunIdRef.current !== runId;

      if (!silenceRecorderRef.current) {
        silenceRecorderRef.current = new SilenceTurnRecorder();
      }

      const sendDecoyTurn = async (clip: RecordedAudioClip | null): Promise<boolean> => {
        if (isCancelled()) return false;
        setSimpleDecoyPhase('thinking');
        setMicLevel(0);

        const res = await fetch('/api/simple-decoy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: clip?.base64 ?? '',
            mimeType: clip?.mimeType ?? '',
            transcript: transcriptRef.current,
            language: languageRef.current,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.result) {
          throw new Error(data.error || 'Simple Decoy turn failed.');
        }

        if (isCancelled()) return false;
        const turn = data.result as SimpleDecoyTurnResponse;
        const ts = getRelativeTimestamp();

        if (turn.scammer_said) {
          setTranscript((prev) => {
            const next = appendTranscriptChunk(prev, 'SCAMMER', turn.scammer_said, ts);
            transcriptRef.current = next;
            return next;
          });
        }

        if (Array.isArray(turn.evidence) && turn.evidence.length > 0) {
          appendEvidenceItems(turn.evidence);
        }

        if (turn.auntie_reply) {
          setTranscript((prev) => {
            const next = appendTranscriptChunk(prev, 'DECOY AUNTIE', turn.auntie_reply, ts);
            transcriptRef.current = next;
            return next;
          });

          setSimpleDecoyPhase('speaking');
          await ttsControllerRef.current?.speak(
            turn.auntie_reply,
            languageRef.current,
            'auntie'
          );
        }

        return !isCancelled();
      };

      try {
        setLiveError(null);

        if (includeOpeningGreeting && transcriptRef.current.length > 0) {
          const ok = await sendDecoyTurn(null);
          if (!ok) return;
        }

        while (!isCancelled()) {
          setSimpleDecoyPhase('recording');
          const clip = await silenceRecorderRef.current.recordTurn({
            silenceDurationMs: 1500,
            maxTurnMs: 20000,
            onMicLevel: (rms) => setMicLevel(rms),
          });

          if (isCancelled()) return;
          if (!clip) {
            continue;
          }

          const ok = await sendDecoyTurn(clip);
          if (!ok) return;
        }
      } catch (err) {
        if (!isCancelled()) {
          setSimpleDecoyPhase('idle');
          setLiveError(
            err instanceof Error ? err.message : 'Simple Decoy encountered an error.'
          );
        }
      }
    },
    [appendEvidenceItems, getRelativeTimestamp]
  );

  const handleActivateSimpleDecoy = useCallback(() => {
    clearPendingTimers();
    stopAllAudioAndRecorders();
    setLiveError(null);
    setSimpleError(null);
    setReportError(null);
    setDecoyElapsedSeconds(0);
    hasSentDecoyGoodbyeRef.current = false;
    hasTriggeredAutoHangupRef.current = false;
    setMode('simple_decoy_active');

    const handoverTranscript: TranscriptEntry[] = transcriptRef.current.map((entry) => ({
      ...entry,
      speaker:
        entry.speaker === 'DECOY AUNTIE'
          ? 'DECOY AUNTIE'
          : entry.speaker === 'ASSISTANT'
            ? 'ASSISTANT'
            : 'SCAMMER',
    }));
    setTranscript(handoverTranscript);
    transcriptRef.current = handoverTranscript;

    const runId = simpleDecoyRunIdRef.current + 1;
    simpleDecoyRunIdRef.current = runId;
    const hasAuntieLine = handoverTranscript.some((e) => e.speaker === 'DECOY AUNTIE');
    void runSimpleDecoyLoop(runId, !hasAuntieLine);
  }, [clearPendingTimers, runSimpleDecoyLoop, stopAllAudioAndRecorders]);

  const handleTapFinishSimpleDecoyTurn = useCallback(() => {
    silenceRecorderRef.current?.finishTurnNow();
  }, []);

  const handleResumeSimpleDecoyTurn = useCallback(() => {
    const runId = simpleDecoyRunIdRef.current + 1;
    simpleDecoyRunIdRef.current = runId;
    void runSimpleDecoyLoop(runId, false);
  }, [runSimpleDecoyLoop]);

  const handleOpenSimpleMode = useCallback(() => {
    clearPendingTimers();
    stopAllAudioAndRecorders();
    resetFactChecker();
    setLiveError(null);
    setSimpleError(null);
    setRiskScore(0);
    setScamType('');
    setCallerClaims([]);
    setRedFlags([]);
    setTranscript([]);
    setEvidence([]);
    setCallMeta(createInitialCallMeta());
    hasSpokenSimpleAlertRef.current = false;
    callStartedAtRef.current = Date.now();
    setMode('simple_mode');
  }, [clearPendingTimers, resetFactChecker, stopAllAudioAndRecorders]);

  const handleCreateReportFromSimple = useCallback(
    (text: string, result: RiskUpdatePayload) => {
      const ts = '00:00';
      const entry: TranscriptEntry = {
        id: makeId('tr'),
        speaker: 'CALLER',
        text,
        timestamp: ts,
      };
      const flag: RedFlagItem[] = result.red_flag_quote
        ? [
            {
              id: makeId('rf'),
              quote: result.red_flag_quote,
              why: result.red_flag_why,
              scamType: result.scam_type,
              riskScore: result.risk_score,
              timestamp: ts,
            },
          ]
        : [];
      setTranscript([entry]);
      setRedFlags(flag);
      setRiskScore(result.risk_score);
      setScamType(result.scam_type);
      void generatePoliceReport({
        transcript: [entry],
        redFlags: flag,
        evidence: [],
        riskScore: result.risk_score,
        scamType: result.scam_type,
        timeWastedSeconds: 0,
      });
    },
    [generatePoliceReport]
  );

  const handleSelectSavedCase = useCallback(
    (record: SavedCaseRecord) => {
      clearPendingTimers();
      stopAllAudioAndRecorders();
      setActiveReport(record.report);
      setReportGeneratedAt(record.createdAt);
      setRiskScore(record.riskScore);
      setScamType(record.scamType);
      setCallerClaims(record.callerClaims ?? []);
      setTranscript(record.transcript ?? []);
      setRedFlags(record.redFlags ?? []);
      setEvidence(record.evidence ?? []);
      setFactChecks(record.factChecks ?? []);
      setCallMeta(record.callMeta ?? createInitialCallMeta());
      setDecoyElapsedSeconds(record.timeWastedSeconds);
      setReportError(null);
      setMode('report_ready');
    },
    [clearPendingTimers, stopAllAudioAndRecorders]
  );

  const handleDeleteAll = useCallback(() => {
    deleteAllLocalData();
    setSavedCases([]);
    setGrandchildVoiceUrl(null);
    resetCallState();
  }, [resetCallState]);

  const isSimpleUrgentAlert = mode === 'simple_mode' && getRiskLevel(riskScore) === 'alert';
  const isDecoyActive = mode === 'decoy_split_active' || mode === 'simple_decoy_active';
  const isBlockedInterstitial = mode === 'scam_blocked_interstitial';

  const outerBackdropClass = isBlockedInterstitial || isSimpleUrgentAlert
    ? 'bg-gradient-to-b from-[#FEE2E2] via-[#FEF2F2] to-[#FECACA]'
    : isDecoyActive
      ? 'bg-gradient-to-b from-[#F3E8FF] via-[#F8FAFC] to-[#EDE9FE]'
      : 'bg-gradient-to-br from-[#E6F4EF] via-[#F4F7FB] to-[#E3ECF7]';

  const isPhoneScreenerMode =
    mode === 'home_idle' ||
    mode === 'incoming_ringing' ||
    mode === 'screening_active' ||
    mode === 'put_through_ringing' ||
    mode === 'call_connected';

  return (
    <div
      className={`min-h-screen w-full flex flex-col items-center sm:justify-center sm:py-6 sm:px-4 transition-colors duration-500 ${outerBackdropClass}`}
      data-app-mode={mode}
    >
      {/* Mobile-first centered modern phone app shell */}
      <div className="w-full max-w-[540px] min-h-screen sm:min-h-[760px] flex flex-col bg-white/95 backdrop-blur-md text-[#0F172A] sm:rounded-[40px] sm:border sm:border-slate-200/90 sm:shadow-[0_28px_80px_-24px_rgba(15,23,42,0.22)] overflow-hidden">
        {/* Subtle desktop phone top earpiece notch */}
        <div
          className="hidden sm:flex items-center justify-center pt-3 pb-1 bg-white/95"
          aria-hidden="true"
        >
          <div className="h-1.5 w-20 rounded-full bg-slate-200" />
        </div>

        {!isBlockedInterstitial && (
          <TopBar
            language={language}
            onSelectLanguage={handleSelectLanguage}
            pickerOpen={languagePickerOpen}
            onTogglePicker={() => setLanguagePickerOpen((open) => !open)}
            strings={strings}
            isUrgentAlert={isSimpleUrgentAlert}
            isDecoyActive={isDecoyActive}
          />
        )}

        <main className={`flex-1 ${isBlockedInterstitial ? 'p-4 flex flex-col justify-center' : 'px-5 py-6'}`}>
          {isPhoneScreenerMode && (
            <PhoneScreenerView
              mode={mode}
              isConnecting={isConnecting}
              riskScore={riskScore}
              scamType={scamType}
              callerClaims={callerClaims}
              redFlags={redFlags}
              transcript={transcript}
              micLevel={micLevel}
              putThrough={putThrough}
              connectedSeconds={connectedSeconds}
              liveError={liveError}
              factChecks={factChecks}
              isFactChecking={isFactChecking}
              strings={strings}
              onSimulateIncomingCall={handleSimulateIncomingCall}
              onAnswerPutThrough={handleAnswerPutThrough}
              onEndCallToReport={handleEndCallToReport}
              onCancelCall={resetCallState}
              onOpenSimpleMode={handleOpenSimpleMode}
            />
          )}

          {(mode === 'decoy_split_active' || mode === 'simple_decoy_active') && (
            <DecoyView
              elapsedSeconds={decoyElapsedSeconds}
              transcript={transcript}
              evidence={evidence}
              riskScore={riskScore}
              scamType={scamType}
              redFlags={redFlags}
              factChecks={factChecks}
              isFactChecking={isFactChecking}
              liveError={liveError}
              strings={strings}
              onEndTrap={triggerScamBlockedThenReport}
              onOpenSimpleMode={handleOpenSimpleMode}
              simpleTurn={
                mode === 'simple_decoy_active'
                  ? {
                      phase: simpleDecoyPhase,
                      micLevel,
                      onTapFinishTurn: handleTapFinishSimpleDecoyTurn,
                      onStartNextTurn: handleResumeSimpleDecoyTurn,
                    }
                  : undefined
              }
            />
          )}

          {mode === 'scam_blocked_interstitial' && (
            <ScamBlockedView timeWastedSeconds={decoyElapsedSeconds} />
          )}

          {mode === 'simple_mode' && (
            <SimpleModeView
              language={language}
              strings={strings}
              isRecording={isSimpleRecording}
              isAnalyzingChunk={isAnalyzingChunk}
              chunkCountdown={chunkCountdown}
              micLevel={micLevel}
              riskScore={riskScore}
              scamType={scamType}
              callerClaims={callerClaims}
              redFlags={redFlags}
              transcript={transcript}
              factChecks={factChecks}
              isFactChecking={isFactChecking}
              simpleError={simpleError}
              onStartRecording={handleStartSimpleRecording}
              onStopRecording={handleStopSimpleRecording}
              onActivateSimpleDecoy={handleActivateSimpleDecoy}
              onStopAndReport={handleEndCallToReport}
              onBackToLive={resetCallState}
              onTextCheckResult={handleSimpleTextCheckResult}
              onCreateReportFromSimple={handleCreateReportFromSimple}
            />
          )}

          {mode === 'report_loading' && (
            <section
              aria-live="polite"
              className="py-16 px-4 text-center space-y-5 text-[#0F172A] animate-screen-in"
            >
              <Loader2
                className="mx-auto h-14 w-14 animate-spin text-[#059669]"
                aria-hidden="true"
              />
              <h1 className="text-[28px] font-extrabold text-[#0F172A] leading-tight">
                Writing your final report…
              </h1>
              <p className="text-[20px] text-slate-600">
                Organising the transcript, red flags, and next steps.
              </p>
            </section>
          )}

          {mode === 'report_ready' && reportError && !activeReport && (
            <section
              role="alert"
              className="rounded-[26px] border-2 border-[#DC2626] bg-[#FEF2F2] p-6 space-y-5 text-[#0F172A]"
            >
              <div className="flex items-start gap-3.5">
                <ShieldAlert className="h-10 w-10 shrink-0 text-[#DC2626]" aria-hidden="true" />
                <div className="space-y-1.5">
                  <h1 className="text-[26px] font-extrabold text-[#991B1B]">
                    Could not load final report
                  </h1>
                  <p className="text-[19px] font-medium text-slate-800">{reportError}</p>
                </div>
              </div>
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => void generatePoliceReport()}
                  className="min-h-[72px] w-full rounded-2xl bg-[#0F172A] px-5 py-3.5 text-[21px] font-extrabold text-white hover:bg-slate-800 cursor-pointer"
                >
                  Try again
                </button>
                <button
                  type="button"
                  onClick={resetCallState}
                  className="min-h-[72px] w-full rounded-2xl border-2 border-slate-300 bg-white px-5 py-3.5 text-[21px] font-extrabold text-[#0F172A] hover:bg-slate-50 cursor-pointer"
                >
                  New call
                </button>
              </div>
            </section>
          )}

          {mode === 'report_ready' && activeReport && (
            <PoliceReportView
              report={activeReport}
              riskScore={riskScore}
              timeWastedSeconds={decoyElapsedSeconds}
              callMeta={callMeta}
              callerClaims={callerClaims}
              redFlags={redFlags}
              evidence={evidence}
              transcript={transcript}
              factChecks={factChecks}
              generatedAt={reportGeneratedAt}
              strings={strings}
              onStartNewCheck={resetCallState}
            />
          )}
        </main>

        {!isBlockedInterstitial && (
          <FooterBar
            savedCases={savedCases}
            strings={strings}
            isUrgentAlert={isSimpleUrgentAlert}
            onSelectSavedCase={handleSelectSavedCase}
            onDeleteAll={handleDeleteAll}
          />
        )}
      </div>
    </div>
  );
}
