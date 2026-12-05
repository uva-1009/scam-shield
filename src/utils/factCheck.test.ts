import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClaimFromEvidence,
  extractGroundingSources,
  FactCheckQueue,
  getFalseFactChecks,
  isSafeHttpUrl,
  normalizeClaimKey,
  parseFactCheckJson,
} from './factCheck';
import { formatPoliceReportAsText } from './safety';
import type { FactCheckResult, PoliceReportDraft } from '../types';

test('normalizeClaimKey collapses punctuation and case for deduplication', () => {
  assert.equal(
    normalizeClaimKey('  "I am Inspector Lim from SPF!"  '),
    normalizeClaimKey('i am inspector lim from spf')
  );
});

test('FactCheckQueue never checks the same claim twice and enforces 10-second cooldown', () => {
  const queue = new FactCheckQueue(10_000);
  const added = queue.enqueue([
    'Transfer to the MAS safe account',
    'transfer to the MAS safe account!',
    'Call back on 6123 4567',
  ]);
  assert.equal(added, 2);

  // First check starts immediately at t=0
  assert.equal(queue.getDelayUntilNextMs(0), 0);
  const first = queue.tryStartNext(0);
  assert.equal(first, 'Transfer to the MAS safe account');
  assert.equal(queue.isInFlight(), true);

  // While in flight, cannot start another even after 10s
  assert.equal(queue.getDelayUntilNextMs(15_000), null);
  assert.equal(queue.tryStartNext(15_000), null);

  // Finish first check at t=2000ms -> must wait 8000ms (until t=10000ms)
  queue.finishCurrent();
  assert.equal(queue.getDelayUntilNextMs(2_000), 8_000);
  assert.equal(queue.tryStartNext(9_999), null);

  // At t=10000ms -> second claim starts cleanly
  assert.equal(queue.getDelayUntilNextMs(10_000), 0);
  const second = queue.tryStartNext(10_000);
  assert.equal(second, 'Call back on 6123 4567');

  // Re-enqueuing an already-checked claim is ignored
  assert.equal(queue.enqueue(['Transfer to the MAS safe account']), 0);
  queue.finishCurrent();
  assert.equal(queue.pendingCount(), 0);
});

test('isSafeHttpUrl accepts http/https and rejects javascript/data/relative URLs', () => {
  assert.equal(isSafeHttpUrl('https://www.police.gov.sg/media-room/scam-alerts'), true);
  assert.equal(isSafeHttpUrl('http://scamshield.gov.sg'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeHttpUrl('/relative/path'), false);
  assert.equal(isSafeHttpUrl(''), false);
});

test('extractGroundingSources prefers groundingChunks, deduplicates URLs, and filters unsafe links', () => {
  const chunks = [
    { web: { uri: 'https://www.mas.gov.sg/scam-alert', title: 'MAS Scam Advisory' } },
    { web: { uri: 'https://www.mas.gov.sg/scam-alert', title: 'Duplicate' } },
    { web: { uri: 'javascript:alert(1)', title: 'Bad link' } },
    { web: { uri: 'https://www.scamshield.gov.sg/', title: 'ScamShield' } },
  ];
  const sources = extractGroundingSources(chunks, [
    { title: 'Fallback', url: 'https://example.com' },
  ]);
  assert.equal(sources.length, 2);
  assert.equal(sources[0].url, 'https://www.mas.gov.sg/scam-alert');
  assert.equal(sources[1].url, 'https://www.scamshield.gov.sg/');
});

test('parseFactCheckJson parses markdown-fenced JSON and normalizes verdict', () => {
  const raw = '```json\n{"claim":"MAS safe account","verdict":"false","explanation":"MAS never maintains safe accounts for citizens.","sources":[{"title":"MAS","url":"https://www.mas.gov.sg"}]}\n```';
  const parsed = parseFactCheckJson(raw, 'Fallback claim');
  assert.equal(parsed.verdict, 'FALSE');
  assert.equal(parsed.claim, 'MAS safe account');
  assert.equal(parsed.sources.length, 1);
  assert.equal(parsed.sources[0].url, 'https://www.mas.gov.sg');
});

test('buildClaimFromEvidence formats decoy evidence clearly', () => {
  assert.equal(
    buildClaimFromEvidence({ type: 'phone_number', value: '6123 4567' }),
    'Caller gave callback or PayNow number: 6123 4567'
  );
});

test('FALSE fact-check results are included as evidence in police report text', () => {
  const checks: FactCheckResult[] = [
    {
      id: 'fc-1',
      claim: 'Transfer to the MAS safe account',
      verdict: 'FALSE',
      explanation: 'MAS does not operate safe accounts and never asks citizens to transfer money.',
      sources: [{ title: 'MAS Advisory', url: 'https://www.mas.gov.sg' }],
      checkedAt: '00:20',
    },
    {
      id: 'fc-2',
      claim: 'Calling from DBS branch',
      verdict: 'UNVERIFIED',
      explanation: 'Could not verify the caller identity over the phone.',
      sources: [],
      checkedAt: '00:35',
    },
  ];
  assert.equal(getFalseFactChecks(checks).length, 1);

  const report: PoliceReportDraft = {
    summary: 'Caller impersonated MAS.',
    scam_type: 'Government Official Impersonation',
    timeline: [],
    scammer_details: [],
    red_flags: [],
    money_lost: false,
    recommended_actions: [],
    family_message: 'I am safe.',
  };

  const text = formatPoliceReportAsText(report, {
    generatedAt: '2026-12-05',
    timeWastedSeconds: 60,
    evidence: [],
    factChecks: checks,
  });
  assert.equal(text.includes('FACT-CHECK EVIDENCE (FALSE CLAIMS)'), true);
  assert.equal(text.includes('Transfer to the MAS safe account'), true);
  assert.equal(text.includes('https://www.mas.gov.sg'), true);
  assert.equal(text.includes('Calling from DBS branch'), false);
});
