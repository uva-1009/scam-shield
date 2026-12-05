import type {
  EvidenceType,
  FactCheckResult,
  FactCheckSource,
  FactCheckVerdict,
} from '../types.ts';

export const FACT_CHECK_INTERVAL_MS = 10_000;

/**
 * Normalizes a caller claim string for case/punctuation-insensitive deduplication
 * so the background fact-check agent never checks the same claim twice.
 */
export function normalizeClaimKey(rawClaim: string): string {
  return rawClaim
    .toLowerCase()
    .replace(/["'“”‘’`]/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fff\u0b80-\u0bff]+/g, ' ')
    .trim();
}

/**
 * Validates that a URL is an explicit http: or https: URL.
 * Rejects javascript:, data:, vbscript:, relative paths, and malformed strings.
 */
export function isSafeHttpUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeVerdict(raw: unknown): FactCheckVerdict {
  const upper = String(raw ?? '')
    .trim()
    .toUpperCase();
  if (upper === 'FALSE') return 'FALSE';
  if (upper === 'TRUE') return 'TRUE';
  return 'UNVERIFIED';
}

function getHostnameLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return 'Official source';
  }
}

/**
 * Extracts clickable source links from Gemini Search groundingMetadata.groundingChunks
 * first (authoritative grounding links), optionally appending validated fallback sources
 * if no grounding chunks were returned. Deduplicates by URL and blocks unsafe schemes.
 */
export function extractGroundingSources(
  groundingChunks: unknown,
  fallbackSources?: unknown
): FactCheckSource[] {
  const seen = new Set<string>();
  const out: FactCheckSource[] = [];

  const addSource = (rawUrl: unknown, rawTitle: unknown) => {
    if (!isSafeHttpUrl(rawUrl)) return;
    const url = String(rawUrl).trim();
    if (seen.has(url)) return;
    seen.add(url);
    const title = String(rawTitle ?? '').trim() || getHostnameLabel(url);
    out.push({ title: title.slice(0, 140), url });
  };

  if (Array.isArray(groundingChunks)) {
    for (const chunk of groundingChunks) {
      if (!chunk || typeof chunk !== 'object') continue;
      const web = (chunk as { web?: { uri?: unknown; title?: unknown } }).web;
      if (web) {
        addSource(web.uri, web.title);
      }
    }
  }

  if (out.length === 0 && Array.isArray(fallbackSources)) {
    for (const src of fallbackSources) {
      if (!src || typeof src !== 'object') continue;
      const item = src as { url?: unknown; uri?: unknown; title?: unknown };
      addSource(item.url ?? item.uri, item.title);
    }
  }

  return out.slice(0, 5);
}

/**
 * Parses a Gemini fact-check JSON string (handling plain JSON or ```json fenced output)
 * into a safe, normalized structure.
 */
export function parseFactCheckJson(
  rawText: string,
  fallbackClaim: string
): {
  claim: string;
  verdict: FactCheckVerdict;
  explanation: string;
  sources: FactCheckSource[];
} {
  let cleaned = (rawText ?? '').trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  let parsed: Record<string, unknown> = {};
  try {
    const obj = JSON.parse(cleaned);
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      parsed = obj as Record<string, unknown>;
    }
  } catch {
    // Fall back safely if model returned non-JSON prose
    const fallbackExplanation = (rawText ?? '')
      .replace(/```[\s\S]*?```/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 260);
    return {
      claim: fallbackClaim,
      verdict: 'UNVERIFIED',
      explanation:
        fallbackExplanation ||
        'Could not verify this claim automatically. Hang up and call 1799 to check.',
      sources: [],
    };
  }

  const claim = String(parsed.claim ?? fallbackClaim).trim() || fallbackClaim;
  const verdict = normalizeVerdict(parsed.verdict);
  const explanation =
    String(parsed.explanation ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 320) ||
    'Could not confirm this claim against official Singapore sources. Hang up and call 1799.';
  const sources = extractGroundingSources([], parsed.sources);

  return { claim, verdict, explanation, sources };
}

const EVIDENCE_CLAIM_PREFIX: Record<EvidenceType, string> = {
  claimed_name: 'Caller claims to be',
  claimed_agency: 'Caller claims to represent',
  badge_or_case_number: 'Caller quoted badge or case number',
  phone_number: 'Caller gave callback or PayNow number',
  bank_account: 'Caller asked to transfer to bank account',
  payment_method: 'Caller demanded payment via',
  website_or_app: 'Caller asked to use website or app',
  amount_requested: 'Caller demanded transfer of',
  threat: 'Caller threatened',
};

/**
 * Formats a Decoy `log_evidence` item into a concise, searchable caller claim.
 */
export function buildClaimFromEvidence(ev: {
  type: EvidenceType;
  value: string;
  quote?: string;
}): string {
  const val = (ev.value ?? '').trim();
  if (!val) return '';
  const prefix = EVIDENCE_CLAIM_PREFIX[ev.type] ?? 'Caller claimed';
  return `${prefix}: ${val}`.slice(0, 220);
}

export function getFalseFactChecks(factChecks: readonly FactCheckResult[]): FactCheckResult[] {
  return factChecks.filter((fc) => fc.verdict === 'FALSE');
}

/**
 * Pure, deterministic throttle + deduplication queue for the background fact-check agent:
 * - Never checks the same normalized claim twice.
 * - Runs at most one check every `minIntervalMs` (default 10,000ms).
 * - Runs at most one in-flight request at a time.
 */
export class FactCheckQueue {
  private readonly minIntervalMs: number;
  private readonly seenKeys = new Set<string>();
  private readonly pending: string[] = [];
  private lastStartedAtMs: number | null = null;
  private inFlight = false;

  constructor(minIntervalMs = FACT_CHECK_INTERVAL_MS) {
    this.minIntervalMs = Math.max(0, minIntervalMs);
  }

  /**
   * Marks claims as already checked (for example, preloaded preview items)
   * without enqueuing them for network requests.
   */
  markSeen(claims: readonly string[]): void {
    for (const raw of claims) {
      const key = normalizeClaimKey(raw);
      if (key) this.seenKeys.add(key);
    }
  }

  /**
   * Enqueues unique, non-trivial claims. Returns the number of newly queued claims.
   */
  enqueue(claims: readonly string[]): number {
    let added = 0;
    for (const raw of claims) {
      const trimmed = raw.trim();
      if (trimmed.length < 4) continue;
      const key = normalizeClaimKey(trimmed);
      if (!key || this.seenKeys.has(key)) continue;
      this.seenKeys.add(key);
      this.pending.push(trimmed.slice(0, 260));
      added += 1;
    }
    return added;
  }

  /**
   * Returns how many milliseconds to wait before the next claim may start,
   * 0 if a claim can start immediately, or null if nothing is queued or one is in flight.
   */
  getDelayUntilNextMs(nowMs: number): number | null {
    if (this.inFlight || this.pending.length === 0) return null;
    if (this.lastStartedAtMs === null) return 0;
    const elapsed = nowMs - this.lastStartedAtMs;
    return elapsed >= this.minIntervalMs ? 0 : this.minIntervalMs - elapsed;
  }

  /**
   * Dequeues the next claim if and only if no request is in flight and the
   * 10-second interval has elapsed.
   */
  tryStartNext(nowMs: number): string | null {
    const delay = this.getDelayUntilNextMs(nowMs);
    if (delay !== 0) return null;
    const next = this.pending.shift() ?? null;
    if (next !== null) {
      this.inFlight = true;
      this.lastStartedAtMs = nowMs;
    }
    return next;
  }

  finishCurrent(): void {
    this.inFlight = false;
  }

  isInFlight(): boolean {
    return this.inFlight;
  }

  pendingCount(): number {
    return this.pending.length;
  }

  reset(): void {
    this.seenKeys.clear();
    this.pending.length = 0;
    this.lastStartedAtMs = null;
    this.inFlight = false;
  }
}
