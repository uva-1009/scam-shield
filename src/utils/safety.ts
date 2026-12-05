import {
  EVIDENCE_TYPES,
  type CallMetadata,
  type CallVerdict,
  type EvidenceItem,
  type EvidenceType,
  type FactCheckResult,
  type LanguageCode,
  type PoliceReportDraft,
  type RedFlagItem,
  type RiskLevel,
  type SavedCaseRecord,
  type TranscriptEntry,
} from '../types.ts';

export const STORAGE_KEYS = {
  LANGUAGE: 'ahma_language',
  SAVED_CASES: 'ahma_saved_cases_v1',
  LAST_TRANSCRIPT: 'ahma_last_transcript_v1',
  GRANDCHILD_VOICE: 'ahma_grandchild_voice_v1',
} as const;

export const VALID_LANGUAGES: readonly LanguageCode[] = [
  'en',
  'zh',
  'ms',
  'ta',
  'yue',
  'nan',
] as const;

export function getRiskLevel(score: number): RiskLevel {
  const clamped = clampRiskScore(score);
  if (clamped >= 70) return 'alert';
  if (clamped >= 40) return 'careful';
  return 'safe';
}

export function clampRiskScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(0, Math.min(100, Math.round(score)));
}

/**
 * Updates risk score while ensuring it never drops by more than `maxDrop` points
 * in a single update (default 10), preventing erratic meter drops between chunks.
 */
export function applyMaxRiskDrop(
  previousScore: number,
  nextScore: number,
  maxDrop = 10
): number {
  const prev = clampRiskScore(previousScore);
  const next = clampRiskScore(nextScore);
  const safeMaxDrop = Math.max(0, Math.round(Number.isFinite(maxDrop) ? maxDrop : 10));
  if (next < prev - safeMaxDrop) {
    return Math.max(0, prev - safeMaxDrop);
  }
  return next;
}

const ALLOWED_AUDIO_MIME_BASES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/aac',
  'audio/flac',
]);

export function normalizeAudioMimeType(rawMime: unknown): string {
  const base = String(rawMime ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (ALLOWED_AUDIO_MIME_BASES.has(base)) {
    return base === 'audio/mp3' ? 'audio/mpeg' : base === 'audio/x-wav' ? 'audio/wav' : base;
  }
  return '';
}

export function isValidAudioMimeType(rawMime: unknown): boolean {
  return normalizeAudioMimeType(rawMime).length > 0;
}

export function isValidAudioDataUrl(dataUrl: unknown): boolean {
  if (typeof dataUrl !== 'string') return false;
  const trimmed = dataUrl.trim();
  if (trimmed.length === 0 || trimmed.length > 1_500_000) return false;
  return /^data:audio\/[a-z0-9.+-]+(?:;codecs=[a-z0-9.+-]+)?;base64,[A-Za-z0-9+/=]+$/i.test(trimmed);
}

export function shouldStopForSilence(params: {
  nowMs: number;
  turnStartedAtMs: number;
  lastSpeechAtMs: number | null;
  silenceDurationMs?: number;
  maxTurnMs?: number;
}): boolean {
  const silenceMs = params.silenceDurationMs ?? 1500;
  const maxTurnMs = params.maxTurnMs ?? 20000;
  if (params.nowMs - params.turnStartedAtMs >= maxTurnMs) {
    return true;
  }
  if (params.lastSpeechAtMs === null) {
    return false;
  }
  return params.nowMs - params.lastSpeechAtMs >= silenceMs;
}

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function scrubPersonalData(text: string): string {
  if (!text) return '';
  let cleaned = text;
  cleaned = cleaned.replace(/\b[STFGMstfgm]\s?\d{7}\s?[A-Za-z]\b/g, '[NRIC REDACTED]');
  cleaned = cleaned.replace(
    /\b(otp|one[\s-]?time\s+password|verification\s+code|sms\s+code|pin)\b([^\d]{0,16})\d{4,8}\b/gi,
    '$1$2[OTP REDACTED]'
  );
  cleaned = cleaned.replace(/\b(?:\d[\s-]?){13,19}\b/g, '[ACCOUNT REDACTED]');
  cleaned = cleaned.replace(
    /\b(blk|block|street|avenue|ave|road|rd|singapore)\s+[A-Za-z0-9#\-\s]{2,30}\b\d{6}\b/gi,
    '[ADDRESS REDACTED]'
  );
  return cleaned;
}

export interface SafeDecoyContextPayload {
  mode: 'decoy';
  language: LanguageCode;
  transcriptText: string;
}

export const DECOY_HANDOVER_THRESHOLD = 95;
export const DECOY_STALL_SECONDS = 60;
export const DECOY_GOODBYE_AT_SECONDS = 55;
export const SCAM_BLOCKED_INTERSTITIAL_MS = 2000;

export type DecoyAutoEndPhase = 'stalling' | 'saying_goodbye' | 'hangup';

export function shouldAutoHandoverToDecoy(
  riskScore: number,
  alreadyHandedOff: boolean
): boolean {
  if (alreadyHandedOff) return false;
  return clampRiskScore(riskScore) >= DECOY_HANDOVER_THRESHOLD;
}

export function getDecoyAutoEndPhase(
  elapsedSeconds: number,
  stallSeconds = DECOY_STALL_SECONDS,
  goodbyeAtSeconds = DECOY_GOODBYE_AT_SECONDS
): DecoyAutoEndPhase {
  const safeElapsed = Math.max(0, Math.floor(Number.isFinite(elapsedSeconds) ? elapsedSeconds : 0));
  if (safeElapsed >= stallSeconds) return 'hangup';
  if (safeElapsed >= goodbyeAtSeconds) return 'saying_goodbye';
  return 'stalling';
}

export function deriveCallVerdict(
  reportVerdict: unknown,
  riskScore: number
): CallVerdict {
  const upper = String(reportVerdict ?? '').trim().toUpperCase();
  if (upper === 'SCAM') return 'SCAM';
  if (upper === 'SAFE') return 'SAFE';
  return clampRiskScore(riskScore) >= 70 ? 'SCAM' : 'SAFE';
}

export function normalizePutThroughPayload(args: {
  caller_name?: unknown;
  reason?: unknown;
}): { caller_name: string; reason: string } {
  const caller_name = scrubPersonalData(String(args.caller_name ?? '').trim()).slice(0, 120) || 'Known caller';
  const reason = scrubPersonalData(String(args.reason ?? '').trim()).slice(0, 240) || 'Wants to speak with you';
  return { caller_name, reason };
}

export function buildSafeDecoyPayload(input: {
  language: LanguageCode;
  transcript: TranscriptEntry[];
  [extraKey: string]: unknown;
}): SafeDecoyContextPayload {
  const safeLanguage: LanguageCode = VALID_LANGUAGES.includes(input.language)
    ? input.language
    : 'en';

  const lines = (Array.isArray(input.transcript) ? input.transcript : [])
    .slice(-40)
    .map((entry) => {
      const speaker =
        entry.speaker === 'DECOY AUNTIE'
          ? 'DECOY AUNTIE'
          : entry.speaker === 'ASSISTANT'
            ? 'ASSISTANT'
            : 'CALLER';
      const safeText = scrubPersonalData(String(entry.text ?? '').trim());
      if (!safeText) return '';
      return `${speaker}: ${safeText}`;
    })
    .filter(Boolean);

  return {
    mode: 'decoy',
    language: safeLanguage,
    transcriptText: lines.join('\n').slice(0, 8000),
  };
}

export function normalizeEvidenceType(rawType: unknown): EvidenceType {
  const str = String(rawType ?? '').trim().toLowerCase();
  if ((EVIDENCE_TYPES as readonly string[]).includes(str)) {
    return str as EvidenceType;
  }
  return 'threat';
}

export function buildWhatsAppShareUrl(familyMessage: string): string {
  const cleanMessage = String(familyMessage ?? '').trim();
  return `https://wa.me/?text=${encodeURIComponent(cleanMessage)}`;
}

export function formatPoliceReportAsText(
  report: PoliceReportDraft,
  meta?: {
    generatedAt?: string;
    riskScore?: number;
    timeWastedSeconds?: number;
    callMeta?: CallMetadata;
    evidence?: EvidenceItem[];
    redFlags?: RedFlagItem[];
    transcript?: TranscriptEntry[];
    factChecks?: FactCheckResult[];
  }
): string {
  const verdict = deriveCallVerdict(report.verdict, meta?.riskScore ?? 0);
  const lines: string[] = [];
  lines.push('============================================================');
  lines.push('SINGAPORE POLICE REPORT DRAFT — SCAM SHIELD');
  lines.push('============================================================');
  lines.push(
    `Verdict: ${verdict}${typeof meta?.riskScore === 'number' ? ` (Risk Score: ${clampRiskScore(meta.riskScore)}/100)` : ''}`
  );
  lines.push(`Scam Type: ${report.scam_type || 'Unknown'}`);
  if (meta?.callMeta) {
    lines.push(`Caller Number: ${meta.callMeta.callerNumber}`);
    lines.push(`Date & Time: ${meta.callMeta.callDate} at ${meta.callMeta.callTime}`);
    lines.push(`Call Length: ${formatDuration(meta.callMeta.callLengthSeconds)}`);
  } else if (meta?.generatedAt) {
    lines.push(`Generated: ${meta.generatedAt}`);
  }
  if (report.claimed_identity) {
    lines.push(`Who Caller Claimed to Be: ${report.claimed_identity}`);
  }
  lines.push(
    `Money or Personal Data Lost: ${
      report.money_lost ? 'YES (URGENT — CALL BANK & 1799 IMMEDIATELY)' : 'NO'
    }`
  );
  if (typeof meta?.timeWastedSeconds === 'number' && meta.timeWastedSeconds > 0) {
    lines.push(`Scammer Time Wasted: ${formatDuration(meta.timeWastedSeconds)}`);
  }
  lines.push('');
  lines.push('1. SUMMARY');
  lines.push(report.summary || 'No summary provided.');
  lines.push('');

  lines.push('2. BANK ACCOUNTS, NAMES, LINKS & NUMBERS MENTIONED');
  if (report.scammer_details.length > 0) {
    for (const item of report.scammer_details) {
      lines.push(`- ${item.type}: ${item.value}`);
    }
  } else {
    lines.push('- None captured');
  }
  lines.push('');

  const falseChecks = (meta?.factChecks ?? []).filter((fc) => fc.verdict === 'FALSE');
  if (falseChecks.length > 0) {
    lines.push('FACT-CHECK EVIDENCE (FALSE CLAIMS)');
    for (const fc of falseChecks) {
      lines.push(`- [FALSE] "${fc.claim}" — ${fc.explanation}`);
      for (const src of fc.sources) {
        lines.push(`  Source: ${src.title} (${src.url})`);
      }
    }
    lines.push('');
  }

  lines.push('3. RED FLAGS DETECTED (WITH QUOTES)');
  if (report.red_flag_quotes && report.red_flag_quotes.length > 0) {
    for (const item of report.red_flag_quotes) {
      lines.push(`- "${item.quote}" — ${item.why}`);
    }
  } else if (meta?.redFlags && meta.redFlags.length > 0) {
    for (const item of meta.redFlags) {
      lines.push(`- "${item.quote}" — ${item.why}`);
    }
  } else if (report.red_flags.length > 0) {
    for (const flag of report.red_flags) {
      lines.push(`- ${flag}`);
    }
  } else {
    lines.push('- None recorded');
  }
  lines.push('');

  lines.push('4. FULL TIMESTAMPED TRANSCRIPT');
  if (meta?.transcript && meta.transcript.length > 0) {
    for (const entry of meta.transcript) {
      lines.push(`[${entry.timestamp}] ${entry.speaker}: ${entry.text}`);
    }
  } else if (report.timeline.length > 0) {
    for (const entry of report.timeline) {
      lines.push(`- [${entry.time}] ${entry.event}`);
    }
  } else {
    lines.push('- No transcript recorded');
  }
  lines.push('');

  lines.push('5. WHAT AH MA SHOULD DO NEXT');
  if (report.recommended_actions.length > 0) {
    report.recommended_actions.forEach((action, idx) => {
      lines.push(`${idx + 1}. ${action}`);
    });
  } else {
    lines.push('1. File an official report at https://eservices.police.gov.sg');
    lines.push('2. Call the 24/7 ScamShield Helpline at 1799 if unsure.');
  }
  lines.push('');
  lines.push('6. FAMILY MESSAGE (ENGLISH)');
  lines.push(report.family_message || '');
  lines.push('');
  lines.push('------------------------------------------------------------');
  lines.push('Official Singapore Police e-Services: https://eservices.police.gov.sg');
  lines.push('ScamShield 24/7 Helpline: 1799');
  lines.push('Note: Prototype draft generated locally on device. Audio is never stored.');
  return lines.join('\n');
}

export function loadSavedLanguage(): LanguageCode {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.LANGUAGE);
    if (raw && (VALID_LANGUAGES as readonly string[]).includes(raw)) {
      return raw as LanguageCode;
    }
  } catch {
    // Ignore storage unavailability
  }
  return 'en';
}

export function saveLanguage(lang: LanguageCode): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.LANGUAGE, lang);
  } catch {
    // Ignore storage unavailability
  }
}

export function loadSavedCases(): SavedCaseRecord[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.SAVED_CASES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCaseRecord(record: SavedCaseRecord): SavedCaseRecord[] {
  const existing = loadSavedCases();
  const next = [record, ...existing.filter((item) => item.id !== record.id)].slice(0, 15);
  try {
    window.localStorage.setItem(STORAGE_KEYS.SAVED_CASES, JSON.stringify(next));
  } catch {
    // Ignore quota errors
  }
  return next;
}

export function loadGrandchildVoice(): string | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.GRANDCHILD_VOICE);
    if (raw && isValidAudioDataUrl(raw)) {
      return raw;
    }
  } catch {
    // Ignore storage unavailability
  }
  return null;
}

export function saveGrandchildVoice(dataUrl: string): boolean {
  if (!isValidAudioDataUrl(dataUrl)) return false;
  try {
    window.localStorage.setItem(STORAGE_KEYS.GRANDCHILD_VOICE, dataUrl.trim());
    return true;
  } catch {
    return false;
  }
}

export function deleteGrandchildVoice(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEYS.GRANDCHILD_VOICE);
  } catch {
    // Ignore storage unavailability
  }
}

export function deleteAllLocalData(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEYS.SAVED_CASES);
    window.localStorage.removeItem(STORAGE_KEYS.LAST_TRANSCRIPT);
    window.localStorage.removeItem(STORAGE_KEYS.GRANDCHILD_VOICE);
  } catch {
    // Ignore storage unavailability
  }
}
