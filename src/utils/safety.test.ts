import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMaxRiskDrop,
  buildSafeDecoyPayload,
  buildWhatsAppShareUrl,
  clampRiskScore,
  deriveCallVerdict,
  formatDuration,
  formatPoliceReportAsText,
  getDecoyAutoEndPhase,
  getRiskLevel,
  isValidAudioDataUrl,
  isValidAudioMimeType,
  normalizeAudioMimeType,
  normalizeEvidenceType,
  normalizePutThroughPayload,
  scrubPersonalData,
  shouldAutoHandoverToDecoy,
  shouldStopForSilence,
} from './safety';

test('getRiskLevel classifies 0-39 safe, 40-69 careful, 70-100 alert', () => {
  assert.equal(getRiskLevel(0), 'safe');
  assert.equal(getRiskLevel(39), 'safe');
  assert.equal(getRiskLevel(40), 'careful');
  assert.equal(getRiskLevel(69), 'careful');
  assert.equal(getRiskLevel(70), 'alert');
  assert.equal(getRiskLevel(100), 'alert');
  assert.equal(clampRiskScore(-15), 0);
  assert.equal(clampRiskScore(145), 100);
});

test('applyMaxRiskDrop never drops risk score by more than 10 points at once', () => {
  assert.equal(applyMaxRiskDrop(80, 20), 70);
  assert.equal(applyMaxRiskDrop(70, 62), 62);
  assert.equal(applyMaxRiskDrop(40, 85), 85);
  assert.equal(applyMaxRiskDrop(5, 0), 0);
  assert.equal(applyMaxRiskDrop(95, 120), 100);
});

test('shouldStopForSilence waits for speech then triggers after 1.5s silence or safety cap', () => {
  assert.equal(
    shouldStopForSilence({ nowMs: 3000, turnStartedAtMs: 0, lastSpeechAtMs: null }),
    false
  );
  assert.equal(
    shouldStopForSilence({ nowMs: 4400, turnStartedAtMs: 0, lastSpeechAtMs: 3000 }),
    false
  );
  assert.equal(
    shouldStopForSilence({ nowMs: 4500, turnStartedAtMs: 0, lastSpeechAtMs: 3000 }),
    true
  );
  assert.equal(
    shouldStopForSilence({ nowMs: 20000, turnStartedAtMs: 0, lastSpeechAtMs: null }),
    true
  );
});

test('audio MIME type and data URL validation accept safe audio and reject unsafe schemes', () => {
  assert.equal(isValidAudioMimeType('audio/webm;codecs=opus'), true);
  assert.equal(normalizeAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(isValidAudioMimeType('audio/mp4'), true);
  assert.equal(isValidAudioMimeType('text/html'), false);
  assert.equal(isValidAudioMimeType('application/javascript'), false);

  assert.equal(isValidAudioDataUrl('data:audio/webm;codecs=opus;base64,GkXfo59ChoEB'), true);
  assert.equal(isValidAudioDataUrl('data:audio/mp4;base64,AAAAIGZ0eXA='), true);
  assert.equal(isValidAudioDataUrl('javascript:alert(1)'), false);
  assert.equal(isValidAudioDataUrl('data:text/html;base64,PHNjcmlwdD4='), false);
  assert.equal(isValidAudioDataUrl(''), false);
});

test('shouldAutoHandoverToDecoy triggers once at risk >= 95', () => {
  assert.equal(shouldAutoHandoverToDecoy(70, false), false);
  assert.equal(shouldAutoHandoverToDecoy(94, false), false);
  assert.equal(shouldAutoHandoverToDecoy(95, false), true);
  assert.equal(shouldAutoHandoverToDecoy(100, false), true);
  assert.equal(shouldAutoHandoverToDecoy(95, true), false);
});

test('getDecoyAutoEndPhase transitions stalling -> saying_goodbye -> hangup at 55s and 60s', () => {
  assert.equal(getDecoyAutoEndPhase(0), 'stalling');
  assert.equal(getDecoyAutoEndPhase(54), 'stalling');
  assert.equal(getDecoyAutoEndPhase(55), 'saying_goodbye');
  assert.equal(getDecoyAutoEndPhase(59), 'saying_goodbye');
  assert.equal(getDecoyAutoEndPhase(60), 'hangup');
  assert.equal(getDecoyAutoEndPhase(75), 'hangup');
});

test('deriveCallVerdict classifies explicit verdicts and falls back by risk score', () => {
  assert.equal(deriveCallVerdict('SCAM', 10), 'SCAM');
  assert.equal(deriveCallVerdict('safe', 95), 'SAFE');
  assert.equal(deriveCallVerdict(undefined, 80), 'SCAM');
  assert.equal(deriveCallVerdict(undefined, 25), 'SAFE');
});

test('normalizePutThroughPayload scrubs PII and provides safe defaults', () => {
  const normal = normalizePutThroughPayload({
    caller_name: 'Wei Ling (granddaughter)',
    reason: 'wants to visit on Sunday',
  });
  assert.deepEqual(normal, {
    caller_name: 'Wei Ling (granddaughter)',
    reason: 'wants to visit on Sunday',
  });

  const scrubbed = normalizePutThroughPayload({
    caller_name: 'Clinic S1234567A',
    reason: '',
  });
  assert.equal(scrubbed.caller_name.includes('S1234567A'), false);
  assert.ok(scrubbed.reason.length > 0);
});

test('formatDuration outputs MM:SS with zero padding', () => {
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(7), '00:07');
  assert.equal(formatDuration(222), '03:42');
  assert.equal(formatDuration(-5), '00:00');
});

test('scrubPersonalData redacts Singapore NRIC, OTPs, and long bank/card numbers', () => {
  const raw = 'My NRIC is S1234567A, my SMS OTP is 482910, card 4111 2222 3333 4444, Blk 123 Ang Mo Kio Ave 6 560123';
  const scrubbed = scrubPersonalData(raw);
  assert.equal(scrubbed.includes('S1234567A'), false);
  assert.equal(scrubbed.includes('482910'), false);
  assert.equal(scrubbed.includes('4111 2222 3333 4444'), false);
  assert.equal(scrubbed.includes('560123'), false);
  assert.ok(scrubbed.includes('[NRIC REDACTED]'));
  assert.ok(scrubbed.includes('[OTP REDACTED]'));
  assert.ok(scrubbed.includes('[ACCOUNT REDACTED]'));
  assert.ok(scrubbed.includes('[ADDRESS REDACTED]'));
});

test('buildSafeDecoyPayload strips all personal user fields and keeps ASSISTANT + CALLER labels', () => {
  const payload = buildSafeDecoyPayload({
    language: 'zh',
    transcript: [
      {
        id: '0',
        speaker: 'ASSISTANT',
        text: "Hello, this is Madam Tan's assistant. May I know who is calling?",
        timestamp: '00:02',
      },
      {
        id: '1',
        speaker: 'CALLER',
        text: 'Hello, I am Officer Lim. Tell me your NRIC S7654321Z and OTP 991234.',
        timestamp: '00:10',
      },
    ],
    realName: 'Tan Ah Kow',
    nric: 'S7654321Z',
    bankAccount: '123-456789-0',
    address: 'Blk 45 Bedok North',
    otp: '991234',
  });

  assert.deepEqual(Object.keys(payload).sort(), ['language', 'mode', 'transcriptText']);
  assert.equal(payload.mode, 'decoy');
  assert.equal(payload.language, 'zh');
  assert.equal(payload.transcriptText.includes('S7654321Z'), false);
  assert.equal(payload.transcriptText.includes('991234'), false);
  assert.ok(payload.transcriptText.includes("ASSISTANT: Hello, this is Madam Tan's assistant."));
  assert.ok(payload.transcriptText.includes('CALLER: Hello, I am Officer Lim.'));
});

test('normalizeEvidenceType accepts the 9 required evidence categories', () => {
  assert.equal(normalizeEvidenceType('claimed_name'), 'claimed_name');
  assert.equal(normalizeEvidenceType('badge_or_case_number'), 'badge_or_case_number');
  assert.equal(normalizeEvidenceType('bank_account'), 'bank_account');
  assert.equal(normalizeEvidenceType('website_or_app'), 'website_or_app');
  assert.equal(normalizeEvidenceType('unknown_field'), 'threat');
});

test('buildWhatsAppShareUrl encodes English family message cleanly', () => {
  const url = buildWhatsAppShareUrl('Hi family, I hung up on a scammer!');
  assert.equal(
    url,
    'https://wa.me/?text=Hi%20family%2C%20I%20hung%20up%20on%20a%20scammer!'
  );
});

test('formatPoliceReportAsText includes verdict, call meta, red flag quotes, transcript, and 1799 helpline', () => {
  const text = formatPoliceReportAsText(
    {
      verdict: 'SCAM',
      summary: 'Impersonated SPF officer.',
      scam_type: 'Government Impersonation',
      claimed_identity: 'Inspector Tan from SPF',
      timeline: [{ time: '00:12', event: 'Caller threatened arrest.' }],
      scammer_details: [{ type: 'Phone Number', value: '8123 4567' }],
      red_flags: ['Demanded secrecy'],
      red_flag_quotes: [
        { quote: 'Do not tell your family', why: 'Real police never demand secrecy.' },
      ],
      money_lost: false,
      recommended_actions: ['Report at police.gov.sg'],
      family_message: 'I am safe.',
    },
    {
      riskScore: 95,
      timeWastedSeconds: 60,
      callMeta: {
        callerNumber: '+65 8XXX XXXX',
        callDate: '5 Dec 2026',
        callTime: '10:58 PM',
        callLengthSeconds: 94,
      },
      transcript: [
        { id: 't1', speaker: 'CALLER', text: 'Do not tell your family.', timestamp: '00:12' },
      ],
    }
  );

  assert.ok(text.includes('Verdict: SCAM (Risk Score: 95/100)'));
  assert.ok(text.includes('Government Impersonation'));
  assert.ok(text.includes('Inspector Tan from SPF'));
  assert.ok(text.includes('+65 8XXX XXXX'));
  assert.ok(text.includes('01:34'));
  assert.ok(text.includes('01:00'));
  assert.ok(text.includes('"Do not tell your family"'));
  assert.ok(text.includes('[00:12] CALLER: Do not tell your family.'));
  assert.ok(text.includes('8123 4567'));
  assert.ok(text.includes('https://eservices.police.gov.sg'));
  assert.ok(text.includes('1799'));
});
