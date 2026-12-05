import type {
  EvidenceItem,
  FactCheckResult,
  PoliceReportDraft,
  PutThroughPayload,
  RedFlagItem,
  TranscriptEntry,
} from '../types';

export const PREVIEW_FACT_CHECKS: FactCheckResult[] = [
  {
    id: 'pv-fc1',
    claim: 'Transfer $12,000 to the MAS safe account',
    verdict: 'FALSE',
    explanation:
      'The Monetary Authority of Singapore (MAS) does not operate any "safe accounts" and never asks citizens to transfer money over the phone.',
    sources: [
      {
        title: 'ScamShield — Government Official Impersonation Scams',
        url: 'https://www.scamshield.gov.sg/i-want-protection-from-scams/learn-to-recognise-scams/government-official-impersonation-scams/',
      },
      {
        title: 'MAS — Advisory on Scammers Impersonating MAS Officers',
        url: 'https://www.mas.gov.sg/regulation/anti-money-laundering/scam-alerts',
      },
    ],
    checkedAt: '00:22',
  },
  {
    id: 'pv-fc2',
    claim: 'Inspector Tan Wei Ming from SPF Anti-Scam Division, badge SPF-88412',
    verdict: 'UNVERIFIED',
    explanation:
      'An officer identity cannot be verified over an incoming call; Singapore Police advise hanging up and calling 1799 to verify.',
    sources: [
      {
        title: 'Singapore Police Force — Scam Alerts',
        url: 'https://www.police.gov.sg/media-room/scam-alerts',
      },
    ],
    checkedAt: '00:35',
  },
];

export const PREVIEW_PUT_THROUGH: PutThroughPayload = {
  caller_name: 'Wei Ling (granddaughter)',
  reason: 'wants to visit on Sunday',
};

export const PREVIEW_SCREENING_TRANSCRIPT: TranscriptEntry[] = [
  {
    id: 'pv-s1',
    speaker: 'ASSISTANT',
    text: "Hello, this is Madam Tan's assistant. May I know who is calling and what it is about?",
    timestamp: '00:02',
  },
  {
    id: 'pv-s2',
    speaker: 'CALLER',
    text: 'This is Inspector Tan Wei Ming from Singapore Police Force Anti-Scam Division, badge SPF-88412. Madam Tan has an urgent case.',
    timestamp: '00:14',
  },
  {
    id: 'pv-s3',
    speaker: 'ASSISTANT',
    text: 'I see. Could you share which police station you are calling from and what this case is regarding?',
    timestamp: '00:25',
  },
];

export const PREVIEW_SCREENING_FLAGS: RedFlagItem[] = [
  {
    id: 'pv-srf1',
    quote: 'This is Inspector Tan Wei Ming from Singapore Police Force Anti-Scam Division.',
    why: 'Scammers frequently claim to be Singapore Police Force officers to create fear.',
    scamType: 'Government Official Impersonation',
    riskScore: 45,
    timestamp: '00:14',
  },
];

export const PREVIEW_ALERT_FLAGS: RedFlagItem[] = [
  {
    id: 'pv-rf1',
    quote: 'Do not tell your family or you will be arrested today.',
    why: 'Real Singapore Police never threaten arrest over the phone or ask you to keep a call secret from your family.',
    scamType: 'Government Official Impersonation',
    riskScore: 88,
    timestamp: '00:34',
  },
  {
    id: 'pv-rf2',
    quote: 'Transfer $12,000 via PayNow to our government safe account and read me the SMS OTP.',
    why: 'No police officer or bank will ever ask you to transfer money to a safe account or give your SMS OTP.',
    scamType: 'Government Official Impersonation',
    riskScore: 95,
    timestamp: '00:58',
  },
];

export const PREVIEW_DECOY_TRANSCRIPT: TranscriptEntry[] = [
  {
    id: 'pv-d0',
    speaker: 'SCAMMER',
    text: 'This is Inspector Tan Wei Ming from Singapore Police Force, badge SPF-88412. Your bank account is linked to money laundering. Transfer $12,000 now and do not tell your family!',
    timestamp: '00:34',
  },
  {
    id: 'pv-d1',
    speaker: 'DECOY AUNTIE',
    text: 'Hello? Hello? You say you are from police ah? Wait ah boy, let Ah Ma find my reading glasses first. You say your badge number is eight-eight-what? Say slowly, my ear not so good.',
    timestamp: '01:02',
  },
  {
    id: 'pv-d2',
    speaker: 'SCAMMER',
    text: 'Listen carefully Auntie! Badge SPF-88412, case SG-2026-991. Send $12,000 to PayNow 8123 4567 right now or officers are coming to your flat!',
    timestamp: '01:36',
  },
  {
    id: 'pv-d3',
    speaker: 'DECOY AUNTIE',
    text: 'Alamak, wait ah, my kettle is whistling in the kitchen! Before I go, what website you say I must check? You spell out slowly for Ah Ma.',
    timestamp: '02:08',
  },
];

export const PREVIEW_DECOY_EVIDENCE: EvidenceItem[] = [
  {
    id: 'pv-ev1',
    type: 'claimed_name',
    value: 'Inspector Tan Wei Ming',
    quote: 'This is Inspector Tan Wei Ming calling from Singapore Police Force.',
    timestamp: '00:12',
  },
  {
    id: 'pv-ev2',
    type: 'badge_or_case_number',
    value: 'Badge SPF-88412 / Case SG-2026-991',
    quote: 'Badge SPF-88412, case SG-2026-991.',
    timestamp: '01:36',
  },
  {
    id: 'pv-ev3',
    type: 'phone_number',
    value: '8123 4567 (PayNow)',
    quote: 'Send $12,000 to PayNow 8123 4567 right now.',
    timestamp: '01:36',
  },
  {
    id: 'pv-ev4',
    type: 'amount_requested',
    value: 'SGD $12,000',
    quote: 'Transfer $12,000 via PayNow to our government safe account.',
    timestamp: '00:58',
  },
];

export const PREVIEW_CALL_META = {
  callerNumber: '+65 8XXX XXXX',
  callDate: '5 Dec 2026',
  callTime: '2:15 PM',
  callLengthSeconds: 98,
};

export const PREVIEW_REPORT_DRAFT: PoliceReportDraft = {
  verdict: 'SCAM',
  summary:
    'An unknown caller impersonated "Inspector Tan Wei Ming" from the Singapore Police Force Anti-Scam Division, claiming the victim’s bank account was tied to money laundering. Scam Shield switched to Decoy Auntie at 95% risk, stalled the scammer for 60 seconds, and blocked the call automatically. No money or personal details were disclosed.',
  scam_type: 'Government Official Impersonation Scam',
  claimed_identity: 'Inspector Tan Wei Ming, Singapore Police Force Anti-Scam Division (Badge SPF-88412)',
  timeline: [
    {
      time: '00:02',
      event: 'Assistant answered the unknown call (+65 8XXX XXXX) on behalf of Madam Tan.',
    },
    {
      time: '00:14',
      event: 'Caller claimed to be Inspector Tan Wei Ming (SPF Anti-Scam Division, badge SPF-88412).',
    },
    {
      time: '00:34',
      event: 'Caller threatened arrest, demanded secrecy, and asked for $12,000 via PayNow.',
    },
    {
      time: '00:38',
      event: 'Risk reached 95% — Decoy Auntie took over to stall the scammer for 60 seconds.',
    },
    {
      time: '01:38',
      event: 'Decoy Auntie said goodbye and Scam Shield blocked the call automatically.',
    },
  ],
  scammer_details: [
    { type: 'Claimed Name', value: 'Inspector Tan Wei Ming' },
    { type: 'Claimed Agency', value: 'Singapore Police Force Anti-Scam Division' },
    { type: 'Badge / Case No.', value: 'SPF-88412 / SG-2026-991' },
    { type: 'PayNow / Phone Number', value: '8123 4567' },
    { type: 'Bank Account / Amount', value: 'MAS "Safe Account" — SGD $12,000' },
  ],
  red_flags: [
    'Impersonated Singapore Police Force and quoted a fake badge and case number.',
    'Demanded secrecy from family members and threatened imminent arrest.',
    'Requested a $12,000 PayNow transfer to a "government safe account" and SMS OTP.',
  ],
  red_flag_quotes: [
    {
      quote: 'This is Inspector Tan Wei Ming from Singapore Police Force Anti-Scam Division, badge SPF-88412.',
      why: 'Scammers often impersonate Singapore Police officers to frighten victims.',
    },
    {
      quote: 'Do not tell your family or you will be arrested today.',
      why: 'Real police never threaten arrest over the phone or demand secrecy from family.',
    },
    {
      quote: 'Send $12,000 to PayNow 8123 4567 right now or officers are coming to your flat!',
      why: 'Government officers never ask for money transfers, PayNow, or safe accounts.',
    },
  ],
  money_lost: false,
  recommended_actions: [
    'You are safe — no money or personal details were shared.',
    'Block the caller’s number and do not call back any number they gave you.',
    'Tap "Copy police report" to file a report at eservices.police.gov.sg or call 1799 if they call again.',
  ],
  family_message:
    'Hi family, just letting you know a scammer called today pretending to be Singapore Police asking for $12,000 by PayNow. My phone screener stalled them and blocked the call automatically. I am completely safe and did not share any bank details, OTP, or money.',
};

export const PREVIEW_SAFE_REPORT_DRAFT: PoliceReportDraft = {
  verdict: 'SAFE',
  summary:
    'Wei Ling (granddaughter) called to ask about visiting for lunch on Sunday. No scam patterns, pressure tactics, or requests for money or personal details were detected.',
  scam_type: 'None — Genuine Call',
  claimed_identity: 'Wei Ling (Granddaughter)',
  timeline: [
    { time: '00:02', event: 'Assistant greeted the caller politely.' },
    { time: '00:10', event: 'Caller identified herself as Wei Ling wanting to visit on Sunday.' },
    { time: '00:18', event: 'Verified as genuine and put through to Ah Ma.' },
  ],
  scammer_details: [],
  red_flags: [],
  red_flag_quotes: [],
  money_lost: false,
  recommended_actions: [
    'No action needed — this call looked safe and genuine.',
    'If anyone ever asks you for money, OTPs, or bank details in a future call, hang up and call 1799.',
  ],
  family_message:
    'Hi family, Wei Ling just called to plan Sunday lunch. My Scam Shield phone screener verified the call as safe.',
};
