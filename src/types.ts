export type LanguageCode = 'en' | 'zh' | 'ms' | 'ta' | 'yue' | 'nan';

export type AppMode =
  | 'home_idle'
  | 'incoming_ringing'
  | 'screening_active'
  | 'put_through_ringing'
  | 'call_connected'
  | 'decoy_split_active'
  | 'simple_decoy_active'
  | 'scam_blocked_interstitial'
  | 'report_loading'
  | 'report_ready'
  | 'simple_mode';

export type CallVerdict = 'SCAM' | 'SAFE';

export type SimpleDecoyTurnPhase = 'recording' | 'thinking' | 'speaking' | 'idle';

export interface SimpleGuardChunkResponse {
  transcript_of_chunk: string;
  risk_score: number;
  scam_type: string;
  red_flags: Array<{ quote: string; why: string }>;
  caller_claims: string[];
}

export interface SimpleDecoyTurnResponse {
  scammer_said: string;
  auntie_reply: string;
  evidence: Array<{ type: EvidenceType; value: string; quote: string }>;
}

export type LiveSessionMode = 'screener' | 'decoy';

export type RiskLevel = 'safe' | 'careful' | 'alert';

export type TranscriptSpeaker = 'CALLER' | 'ASSISTANT' | 'SCAMMER' | 'DECOY AUNTIE';

export interface TranscriptEntry {
  id: string;
  speaker: TranscriptSpeaker;
  text: string;
  timestamp: string;
  isFinal?: boolean;
}

export interface RedFlagItem {
  id: string;
  quote: string;
  why: string;
  scamType: string;
  riskScore: number;
  timestamp: string;
}

export interface PutThroughPayload {
  caller_name: string;
  reason: string;
}

export type EvidenceType =
  | 'claimed_name'
  | 'claimed_agency'
  | 'badge_or_case_number'
  | 'phone_number'
  | 'bank_account'
  | 'payment_method'
  | 'website_or_app'
  | 'amount_requested'
  | 'threat';

export const EVIDENCE_TYPES: readonly EvidenceType[] = [
  'claimed_name',
  'claimed_agency',
  'badge_or_case_number',
  'phone_number',
  'bank_account',
  'payment_method',
  'website_or_app',
  'amount_requested',
  'threat',
] as const;

export interface EvidenceItem {
  id: string;
  type: EvidenceType;
  value: string;
  quote: string;
  timestamp: string;
}

export interface RiskUpdatePayload {
  risk_score: number;
  scam_type: string;
  red_flag_quote: string;
  red_flag_why: string;
  caller_claims: string[];
}

export interface PoliceReportTimelineEntry {
  time: string;
  event: string;
}

export interface PoliceReportScammerDetail {
  type: string;
  value: string;
}

export interface PoliceReportRedFlagQuote {
  quote: string;
  why: string;
}

export interface CallMetadata {
  callerNumber: string;
  callDate: string;
  callTime: string;
  callLengthSeconds: number;
}

export interface PoliceReportDraft {
  verdict?: CallVerdict;
  summary: string;
  scam_type: string;
  claimed_identity?: string;
  timeline: PoliceReportTimelineEntry[];
  scammer_details: PoliceReportScammerDetail[];
  red_flags: string[];
  red_flag_quotes?: PoliceReportRedFlagQuote[];
  money_lost: boolean;
  recommended_actions: string[];
  family_message: string;
}

export type FactCheckVerdict = 'FALSE' | 'UNVERIFIED' | 'TRUE';

export interface FactCheckSource {
  title: string;
  url: string;
}

export interface FactCheckResult {
  id: string;
  claim: string;
  verdict: FactCheckVerdict;
  explanation: string;
  sources: FactCheckSource[];
  checkedAt: string;
}

export interface SavedCaseRecord {
  id: string;
  createdAt: string;
  scamType: string;
  riskScore: number;
  timeWastedSeconds: number;
  callMeta?: CallMetadata;
  callerClaims?: string[];
  transcript: TranscriptEntry[];
  redFlags: RedFlagItem[];
  evidence: EvidenceItem[];
  factChecks?: FactCheckResult[];
  report: PoliceReportDraft;
}
