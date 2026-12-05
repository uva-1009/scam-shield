import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  GoogleGenAI,
  Modality,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
} from '@google/genai';
import { WebSocketServer, WebSocket } from 'ws';
import {
  buildSafeDecoyPayload,
  clampRiskScore,
  normalizeAudioMimeType,
  normalizeEvidenceType,
  normalizePutThroughPayload,
  scrubPersonalData,
  VALID_LANGUAGES,
} from './src/utils/safety.ts';
import {
  extractGroundingSources,
  parseFactCheckJson,
} from './src/utils/factCheck.ts';
import {
  EVIDENCE_TYPES,
  type FactCheckResult,
  type LanguageCode,
  type LiveSessionMode,
  type TranscriptEntry,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROMPTS_DIR = path.resolve(__dirname, 'prompts');

const PORT = Number(process.env.PORT || 3000);
const PRIMARY_LIVE_MODEL = process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live';
const FALLBACK_LIVE_MODEL = 'gemini-4-live';
const PRIMARY_REPORT_MODEL = 'gemini-4-hydrogen';
const FALLBACK_REPORT_MODEL = 'gemini-3.8-flash';
const PRIMARY_TTS_MODEL = 'gemini-3.8-flash-tts';
const FALLBACK_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const MAX_AUDIO_BASE64_CHARS = 6 * 1024 * 1024; // ~4.5MB decoded audio cap
const SCREENER_VOICE_NAME = process.env.GEMINI_SCREENER_VOICE || 'Zephyr';
const DECOY_VOICE_NAME = process.env.GEMINI_DECOY_VOICE || 'Kore';

const SCREENER_EXTRA_INSTRUCTION = [
  'CALL SCREENER MODE OVERRIDE (SPOKEN ASSISTANT):',
  "You are answering this call on behalf of an elderly lady. Greet politely: 'Hello, this is Madam Tan's assistant. May I know who is calling and what it is about?' Ask one or two short follow-up questions. Do not give any personal details. Keep calling update_risk as you hear red flags. If the caller is clearly genuine (family, clinic, friend) and risk stays below 40, say 'Okay, let me put you through' and call the function put_through(caller_name, reason).",
  'Note: Because you are actively screening the call aloud as Madam Tan\'s assistant, speak politely to the caller instead of staying silent, while still applying all Singapore scam patterns, red-flag scoring rules, and update_risk tool calls below.',
].join('\n');

const LANGUAGE_LABELS: Record<LanguageCode, string> = {
  en: 'English (Singapore)',
  zh: 'Mandarin Chinese (华语)',
  ms: 'Bahasa Melayu',
  ta: 'Tamil (தமிழ்)',
  yue: 'Cantonese (粤语)',
  nan: 'Hokkien (福建话)',
};

function createAiClients() {
  const apiKey = process.env.GEMINI_API_KEY;
  const standard = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  const live = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  const tts = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return { standard, live, tts };
}

const { standard: ai, live: liveAi, tts: ttsAi } = createAiClients();

function readPromptFile(fileName: 'guard.md' | 'decoy.md'): string {
  const resolved = path.resolve(PROMPTS_DIR, fileName);
  if (!resolved.startsWith(PROMPTS_DIR + path.sep)) {
    throw new Error('Invalid prompt file path');
  }
  if (!fs.existsSync(resolved)) {
    return fileName === 'guard.md'
      ? 'Evaluate the call for Singapore scam patterns and call update_risk whenever risk changes.'
      : 'Act as a warm Singaporean grandmother wasting the scammer time and call log_evidence whenever details are revealed.';
  }
  return fs.readFileSync(resolved, 'utf8');
}

const updateRiskDeclaration: FunctionDeclaration = {
  name: 'update_risk',
  description:
    'Update the scam risk meter and log any red flag heard during the phone call. Call this whenever risk changes or new caller claims appear.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      risk_score: {
        type: Type.INTEGER,
        description: 'Estimated scam risk from 0 (safe) to 100 (confirmed scam).',
      },
      scam_type: {
        type: Type.STRING,
        description: 'Short category of suspected scam or "Normal Call".',
      },
      red_flag_quote: {
        type: Type.STRING,
        description: 'Direct short quote of what the caller said that triggered this update.',
      },
      red_flag_why: {
        type: Type.STRING,
        description: 'Simple, clear explanation for an elderly person of why this is a red flag.',
      },
      caller_claims: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'List of claims the caller has made so far.',
      },
    },
    required: ['risk_score', 'scam_type', 'red_flag_quote', 'red_flag_why', 'caller_claims'],
  },
};

const putThroughDeclaration: FunctionDeclaration = {
  name: 'put_through',
  description:
    'Put a clearly genuine caller (family, clinic, friend) through to Madam Tan when risk_score stays below 40.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      caller_name: {
        type: Type.STRING,
        description: 'Caller name and relationship if mentioned (e.g. "Wei Ling (granddaughter)").',
      },
      reason: {
        type: Type.STRING,
        description: 'Short, friendly reason for the call (e.g. "wants to visit on Sunday").',
      },
    },
    required: ['caller_name', 'reason'],
  },
};

const logEvidenceDeclaration: FunctionDeclaration = {
  name: 'log_evidence',
  description:
    'Record a concrete piece of evidence revealed by the scammer during the decoy call for the Singapore Police report.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      type: {
        type: Type.STRING,
        enum: [...EVIDENCE_TYPES],
        description: 'Category of scammer evidence revealed.',
      },
      value: {
        type: Type.STRING,
        description: 'The exact detail revealed (name, agency, number, URL, account, amount, threat).',
      },
      quote: {
        type: Type.STRING,
        description: 'Short verbatim quote of what the scammer said.',
      },
    },
    required: ['type', 'value', 'quote'],
  },
};

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function isModelUnavailableError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? err ?? '').toLowerCase();
  return (
    msg.includes('404') ||
    msg.includes('not found') ||
    msg.includes('not_found') ||
    msg.includes('unsupported') ||
    msg.includes('invalid model') ||
    msg.includes('does not exist')
  );
}

interface StartSessionMessage {
  type: 'start';
  mode: LiveSessionMode | 'guard';
  language?: LanguageCode;
  transcript?: TranscriptEntry[];
}

interface AudioChunkMessage {
  type: 'audio';
  data: string;
}

interface StopSessionMessage {
  type: 'stop';
}

interface GoodbyeSessionMessage {
  type: 'goodbye';
}

type ClientWsMessage =
  | StartSessionMessage
  | AudioChunkMessage
  | StopSessionMessage
  | GoodbyeSessionMessage;

async function connectLiveWithFallback(
  config: Parameters<typeof liveAi.live.connect>[0]['config'],
  callbacks: Parameters<typeof liveAi.live.connect>[0]['callbacks']
) {
  const modelsToTry =
    PRIMARY_LIVE_MODEL === FALLBACK_LIVE_MODEL
      ? [PRIMARY_LIVE_MODEL]
      : [PRIMARY_LIVE_MODEL, FALLBACK_LIVE_MODEL];

  let lastError: unknown = null;
  for (const model of modelsToTry) {
    try {
      const session = await liveAi.live.connect({
        model,
        config,
        callbacks,
      });
      return { session, model };
    } catch (err) {
      lastError = err;
      if (!isModelUnavailableError(err)) {
        throw err;
      }
      console.warn(`[Live API] Primary model "${model}" unavailable, trying fallback...`);
    }
  }
  throw lastError ?? new Error('Unable to connect to Gemini Live API');
}

function buildReportResponseSchema() {
  return {
    type: Type.OBJECT,
    properties: {
      verdict: {
        type: Type.STRING,
        enum: ['SCAM', 'SAFE'],
        description: 'SCAM if scam signs/red flags were detected or risk score >= 70; SAFE if the call appeared genuine or benign.',
      },
      summary: {
        type: Type.STRING,
        description: 'Clear 2-3 sentence plain-language summary of what happened on the call.',
      },
      scam_type: {
        type: Type.STRING,
        description: 'Specific Singapore scam category (e.g. Government Official Impersonation, Bank Impersonation, Parcel Scam), or "None — Genuine Call" if safe.',
      },
      claimed_identity: {
        type: Type.STRING,
        description: 'Who the caller claimed to be (name, role, agency, or relationship). Use "Unknown / not stated" if never mentioned.',
      },
      timeline: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            time: { type: Type.STRING },
            event: { type: Type.STRING },
          },
          required: ['time', 'event'],
        },
      },
      scammer_details: {
        type: Type.ARRAY,
        description: 'Any bank accounts, names, links/websites, phone or PayNow numbers, badge/case numbers, or amounts mentioned by the caller.',
        items: {
          type: Type.OBJECT,
          properties: {
            type: { type: Type.STRING },
            value: { type: Type.STRING },
          },
          required: ['type', 'value'],
        },
      },
      red_flags: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      red_flag_quotes: {
        type: Type.ARRAY,
        description: 'Each red flag detected along with the exact short verbatim quote from the call transcript.',
        items: {
          type: Type.OBJECT,
          properties: {
            quote: { type: Type.STRING },
            why: { type: Type.STRING },
          },
          required: ['quote', 'why'],
        },
      },
      money_lost: {
        type: Type.BOOLEAN,
        description: 'True only if the transcript explicitly indicates money, OTP, or banking credentials were given away.',
      },
      recommended_actions: {
        type: Type.ARRAY,
        description: 'Clear, simple, reassuring next steps for Ah Ma.',
        items: { type: Type.STRING },
      },
      family_message: {
        type: Type.STRING,
        description:
          'A short, calm, clear WhatsApp message in English that the elderly person can send to their family explaining what happened and reassuring them.',
      },
    },
    required: [
      'verdict',
      'summary',
      'scam_type',
      'claimed_identity',
      'timeline',
      'scammer_details',
      'red_flags',
      'red_flag_quotes',
      'money_lost',
      'recommended_actions',
      'family_message',
    ],
  };
}

async function generateWithModelFallback(
  contents: Parameters<typeof ai.models.generateContent>[0]['contents'],
  config: NonNullable<Parameters<typeof ai.models.generateContent>[0]['config']>
) {
  const models = [PRIMARY_REPORT_MODEL, FALLBACK_REPORT_MODEL];
  let lastError: unknown = null;
  for (const model of models) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents,
        config,
      });
      return { response, model };
    } catch (err) {
      lastError = err;
      console.warn(`[Gemini] Model "${model}" failed:`, (err as Error)?.message ?? err);
    }
  }
  throw lastError ?? new Error('Gemini generation failed');
}

async function generateTtsWithFallback(params: {
  text: string;
  style: string;
  voiceName: string;
}) {
  const models = [PRIMARY_TTS_MODEL, FALLBACK_TTS_MODEL];
  let lastError: unknown = null;
  for (const model of models) {
    try {
      const response = await ttsAi.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: params.text,
                speechMetadata: {
                  style: params.style,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: params.voiceName,
              },
            },
          },
        },
      });
      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data ?? '';
      if (!base64Audio) {
        throw new Error(`TTS model "${model}" returned no audio data.`);
      }
      return { audioBase64: base64Audio, model };
    } catch (err) {
      lastError = err;
      console.warn(`[Gemini TTS] Model "${model}" failed:`, (err as Error)?.message ?? err);
    }
  }
  throw lastError ?? new Error('Gemini TTS failed');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasApiKey: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  app.post('/api/report', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
        });
        return;
      }

      const body = req.body ?? {};
      const transcript: TranscriptEntry[] = Array.isArray(body.transcript)
        ? body.transcript.slice(-200)
        : [];
      const evidence = Array.isArray(body.evidence) ? body.evidence.slice(-100) : [];
      const factChecks: FactCheckResult[] = Array.isArray(body.factChecks)
        ? body.factChecks.slice(-40)
        : [];
      const falseFactChecks = factChecks.filter(
        (fc) => fc && typeof fc === 'object' && fc.verdict === 'FALSE'
      );
      const redFlags = Array.isArray(body.redFlags) ? body.redFlags.slice(-50) : [];
      const callerClaims: string[] = Array.isArray(body.callerClaims)
        ? body.callerClaims.map((c: unknown) => scrubPersonalData(String(c ?? '').trim())).filter(Boolean).slice(0, 30)
        : [];
      const putThrough =
        body.putThrough && typeof body.putThrough === 'object'
          ? normalizePutThroughPayload(body.putThrough)
          : null;
      const rawCallMeta = body.callMeta && typeof body.callMeta === 'object' ? body.callMeta : null;
      const callerNumber = String(rawCallMeta?.callerNumber ?? '+65 8XXX XXXX').slice(0, 40);
      const callDate = String(rawCallMeta?.callDate ?? '').slice(0, 40);
      const callTime = String(rawCallMeta?.callTime ?? '').slice(0, 40);
      const callLengthSeconds = Math.max(
        0,
        Math.floor(Number(rawCallMeta?.callLengthSeconds ?? 0))
      );
      const scamType = String(body.scamType ?? '').slice(0, 120);
      const riskScore = clampRiskScore(Number(body.riskScore ?? 0));
      const timeWastedSeconds = Math.max(0, Math.floor(Number(body.timeWastedSeconds ?? 0)));

      const transcriptBlock = transcript
        .map(
          (t) =>
            `[${t.timestamp || '00:00'}] ${t.speaker}: ${scrubPersonalData(String(t.text || ''))}`
        )
        .join('\n');

      const evidenceBlock = evidence
        .map(
          (e: { type?: string; value?: string; quote?: string; timestamp?: string }) =>
            `- [${e.timestamp || ''}] ${e.type}: ${e.value} (Quote: "${e.quote || ''}")`
        )
        .join('\n');

      const factCheckEvidenceBlock = falseFactChecks
        .map((fc) => {
          const urls = Array.isArray(fc.sources)
            ? fc.sources
                .map((s) => s.url)
                .filter(Boolean)
                .slice(0, 2)
                .join(', ')
            : '';
          return `- [FALSE CLAIM VERIFIED BY FACT-CHECK AGENT] "${scrubPersonalData(String(fc.claim || ''))}" — ${String(fc.explanation || '')}${urls ? ` (Sources: ${urls})` : ''}`;
        })
        .join('\n');

      const redFlagsBlock = redFlags
        .map(
          (r: { quote?: string; why?: string; riskScore?: number }) =>
            `- Risk ${r.riskScore ?? ''}: "${r.quote || ''}" — ${r.why || ''}`
        )
        .join('\n');

      const prompt = [
        'You are preparing a clear, factual Post-Call Final Report (and Singapore Police Force draft if scam) for an elderly user in Singapore based ONLY on the call transcript, logged details, and verified FALSE fact-checks below.',
        'Do NOT invent details that were not in the transcript, evidence, or fact-checks. Redact or omit any real victim NRIC, OTP, or personal bank account numbers.',
        'If risk_score < 70 and no scam red flags were found, set verdict to "SAFE", scam_type to "None — Genuine Call", and give calm reassuring next steps.',
        'If scam signs were found (or risk_score >= 70), set verdict to "SCAM", extract EVERY bank account, name, website/link, phone/PayNow number, badge/case number, or amount mentioned by the caller into `scammer_details`, and list EVERY red flag with its EXACT short quote from the call inside `red_flag_quotes`.',
        'Always write `family_message` in warm, clear, reassuring English suitable for WhatsApp.',
        '',
        `Caller Number: ${callerNumber}`,
        callDate ? `Call Date: ${callDate}` : '',
        callTime ? `Call Time: ${callTime}` : '',
        `Call Length (seconds): ${callLengthSeconds}`,
        `Peak Risk Score: ${riskScore}/100`,
        scamType ? `Detected Scam Category: ${scamType}` : '',
        `Decoy Time Wasted (seconds): ${timeWastedSeconds}`,
        putThrough ? `Verified Genuine Caller: ${putThrough.caller_name} (${putThrough.reason})` : '',
        callerClaims.length > 0 ? `Caller Claims: ${callerClaims.join('; ')}` : '',
        '',
        'TRANSCRIPT:',
        transcriptBlock || '(Short call — no speech captured)',
        '',
        'EVIDENCE LOGGED BY DECOY:',
        evidenceBlock || '(None logged)',
        '',
        'FACT-CHECK AGENT EVIDENCE (FALSE CLAIMS):',
        factCheckEvidenceBlock || '(None logged)',
        '',
        'RED FLAGS DETECTED:',
        redFlagsBlock || '(None logged)',
      ]
        .filter(Boolean)
        .join('\n');

      const { response, model } = await generateWithModelFallback(prompt, {
        systemInstruction:
          'Return strictly valid JSON matching the schema for a Scam Shield Final Call Report. Use warm, plain, elderly-friendly English. Keep recommended actions practical for Singapore seniors (ScamShield 1799, eservices.police.gov.sg, bank kill switch if any info was shared).',
        responseMimeType: 'application/json',
        responseSchema: buildReportResponseSchema(),
      });

      const rawText = (response.text ?? '').trim();
      const parsed = JSON.parse(rawText);
      res.json({ report: parsed, model });
    } catch (err) {
      console.error('[API /api/report] Error:', err);
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Could not generate the police report draft right now.',
      });
    }
  });

  app.post('/api/analyze-simple', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
        return;
      }

      const body = req.body ?? {};
      const text = scrubPersonalData(String(body.text ?? '').trim()).slice(0, 6000);
      const language: LanguageCode = VALID_LANGUAGES.includes(body.language)
        ? body.language
        : 'en';

      if (!text) {
        res.status(400).json({ error: 'Please enter what the caller said.' });
        return;
      }

      const guardPrompt = readPromptFile('guard.md');
      const prompt = [
        `User language preference: ${LANGUAGE_LABELS[language]}. Write red_flag_why in ${LANGUAGE_LABELS[language]}.`,
        'Analyze the following phone call excerpt for Singapore phone scam risk and return structured JSON.',
        '',
        `CALL EXCERPT:\n${text}`,
      ].join('\n');

      const { response, model } = await generateWithModelFallback(prompt, {
        systemInstruction: guardPrompt,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            risk_score: { type: Type.INTEGER },
            scam_type: { type: Type.STRING },
            red_flag_quote: { type: Type.STRING },
            red_flag_why: { type: Type.STRING },
            caller_claims: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['risk_score', 'scam_type', 'red_flag_quote', 'red_flag_why', 'caller_claims'],
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({
        result: {
          risk_score: clampRiskScore(Number(parsed.risk_score ?? 0)),
          scam_type: String(parsed.scam_type ?? 'Unknown'),
          red_flag_quote: String(parsed.red_flag_quote ?? ''),
          red_flag_why: String(parsed.red_flag_why ?? ''),
          caller_claims: Array.isArray(parsed.caller_claims)
            ? parsed.caller_claims.map((c: unknown) => String(c))
            : [],
        },
        model,
      });
    } catch (err) {
      console.error('[API /api/analyze-simple] Error:', err);
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Simple mode check failed.',
      });
    }
  });

  app.post('/api/simple-guard', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
        return;
      }

      const body = req.body ?? {};
      const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
      const mimeType = normalizeAudioMimeType(body.mimeType);
      const language: LanguageCode = VALID_LANGUAGES.includes(body.language)
        ? body.language
        : 'en';
      const transcriptSoFar = Array.isArray(body.transcript)
        ? (body.transcript as TranscriptEntry[])
            .slice(-60)
            .map((entry) => `${entry.speaker}: ${scrubPersonalData(String(entry.text ?? ''))}`)
            .join('\n')
            .slice(0, 8000)
        : '';

      if (!audioBase64 || !mimeType) {
        res.status(400).json({ error: 'Valid audio chunk and MIME type are required.' });
        return;
      }
      if (audioBase64.length > MAX_AUDIO_BASE64_CHARS) {
        res.status(413).json({ error: 'Audio chunk exceeds maximum allowed size.' });
        return;
      }

      const guardPrompt = readPromptFile('guard.md');
      const promptText = [
        `User chosen language for red_flags[].why: ${LANGUAGE_LABELS[language]}.`,
        'Listen to the attached 8-second audio chunk from an ongoing phone call and combine it with the transcript so far.',
        'Return strictly valid JSON with:',
        '- transcript_of_chunk: verbatim transcription of speech heard in this audio chunk (empty string if silent or background noise only).',
        '- risk_score: total cumulative scam risk score (0-100) for the whole call so far using the rubric in your instructions.',
        '- scam_type: short scam category name or "Normal Call".',
        '- red_flags: array of { quote, why } for any dangerous statements heard in this chunk (empty array if none). Write "why" in simple, elderly-friendly phrasing in the user chosen language.',
        '- caller_claims: array of claims the caller has made about who they are.',
        '',
        'TRANSCRIPT SO FAR:',
        transcriptSoFar || '(Start of call)',
      ].join('\n');

      const { response, model } = await generateWithModelFallback(
        {
          parts: [
            { inlineData: { mimeType, data: audioBase64 } },
            { text: promptText },
          ],
        },
        {
          systemInstruction: guardPrompt,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              transcript_of_chunk: { type: Type.STRING },
              risk_score: { type: Type.INTEGER },
              scam_type: { type: Type.STRING },
              red_flags: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    quote: { type: Type.STRING },
                    why: { type: Type.STRING },
                  },
                  required: ['quote', 'why'],
                },
              },
              caller_claims: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: [
              'transcript_of_chunk',
              'risk_score',
              'scam_type',
              'red_flags',
              'caller_claims',
            ],
          },
        }
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const rawFlags = Array.isArray(parsed.red_flags) ? parsed.red_flags : [];
      res.json({
        result: {
          transcript_of_chunk: scrubPersonalData(String(parsed.transcript_of_chunk ?? '').trim()),
          risk_score: clampRiskScore(Number(parsed.risk_score ?? 0)),
          scam_type: String(parsed.scam_type ?? 'Unknown').slice(0, 120),
          red_flags: rawFlags
            .filter((f: unknown) => f && typeof f === 'object')
            .map((f: { quote?: unknown; why?: unknown }) => ({
              quote: scrubPersonalData(String(f.quote ?? '').trim()),
              why: String(f.why ?? '').trim(),
            }))
            .filter((f: { quote: string; why: string }) => f.quote.length > 0 && f.why.length > 0),
          caller_claims: Array.isArray(parsed.caller_claims)
            ? parsed.caller_claims.map((c: unknown) => String(c).trim()).filter(Boolean)
            : [],
        },
        model,
      });
    } catch (err) {
      console.error('[API /api/simple-guard] Error:', err);
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Simple Guard audio analysis failed.',
      });
    }
  });

  app.post('/api/simple-decoy', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
        return;
      }

      const body = req.body ?? {};
      const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
      const mimeType = audioBase64 ? normalizeAudioMimeType(body.mimeType) : '';
      const language: LanguageCode = VALID_LANGUAGES.includes(body.language)
        ? body.language
        : 'en';

      if (audioBase64 && !mimeType) {
        res.status(400).json({ error: 'Unsupported audio MIME type.' });
        return;
      }
      if (audioBase64.length > MAX_AUDIO_BASE64_CHARS) {
        res.status(413).json({ error: 'Audio turn exceeds maximum allowed size.' });
        return;
      }

      // SAFETY: strictly sanitize and whitelist transcript only (zero personal user data)
      const safePayload = buildSafeDecoyPayload({
        language,
        transcript: Array.isArray(body.transcript) ? body.transcript : [],
      });

      const decoyPrompt = readPromptFile('decoy.md');
      const promptText = [
        `Preferred language context: ${LANGUAGE_LABELS[safePayload.language]} (match whichever language the scammer speaks).`,
        'HARD SAFETY RULE: You have ZERO real personal details about the user. Never invent or share any real NRIC, OTP, bank account, or address.',
        audioBase64
          ? 'Listen to the attached audio of what the scammer just said. Transcribe it as scammer_said, write your next in-character Auntie reply (2-3 short spoken sentences) as auntie_reply, and extract any new concrete scammer details into evidence.'
          : 'You have just picked up the call from the guard. Set scammer_said to "" and write your first natural in-character Auntie greeting (1-2 short spoken sentences) as auntie_reply, continuing naturally from the conversation so far.',
        '',
        'CONVERSATION SO FAR:',
        safePayload.transcriptText || '(Call just handed over to Decoy Auntie)',
      ].join('\n');

      const parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }> = [];
      if (audioBase64 && mimeType) {
        parts.push({ inlineData: { mimeType, data: audioBase64 } });
      }
      parts.push({ text: promptText });

      const { response, model } = await generateWithModelFallback(
        { parts },
        {
          systemInstruction: decoyPrompt,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              scammer_said: { type: Type.STRING },
              auntie_reply: { type: Type.STRING },
              evidence: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    type: { type: Type.STRING, enum: [...EVIDENCE_TYPES] },
                    value: { type: Type.STRING },
                    quote: { type: Type.STRING },
                  },
                  required: ['type', 'value', 'quote'],
                },
              },
            },
            required: ['scammer_said', 'auntie_reply', 'evidence'],
          },
        }
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const rawEvidence = Array.isArray(parsed.evidence) ? parsed.evidence : [];
      res.json({
        result: {
          scammer_said: scrubPersonalData(String(parsed.scammer_said ?? '').trim()),
          auntie_reply: String(parsed.auntie_reply ?? '').trim(),
          evidence: rawEvidence
            .filter((e: unknown) => e && typeof e === 'object')
            .map((e: { type?: unknown; value?: unknown; quote?: unknown }) => ({
              type: normalizeEvidenceType(e.type),
              value: scrubPersonalData(String(e.value ?? '').trim()),
              quote: scrubPersonalData(String(e.quote ?? '').trim()),
            }))
            .filter((e: { value: string }) => e.value.length > 0),
        },
        model,
      });
    } catch (err) {
      console.error('[API /api/simple-decoy] Error:', err);
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Simple Decoy turn failed.',
      });
    }
  });

  app.post('/api/tts', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
        return;
      }

      const body = req.body ?? {};
      const text = String(body.text ?? '').trim().slice(0, 1000);
      const language: LanguageCode = VALID_LANGUAGES.includes(body.language)
        ? body.language
        : 'en';
      const voiceStyle = body.voiceStyle === 'auntie' ? 'auntie' : 'warning';

      if (!text) {
        res.status(400).json({ error: 'Text is required for speech generation.' });
        return;
      }

      const style =
        voiceStyle === 'auntie'
          ? `Slow, warm, friendly older Singaporean grandmother (auntie) female voice, unhurried pace, gentle and slightly hard of hearing, speaking naturally in ${LANGUAGE_LABELS[language]}`
          : `Clear, calm yet urgent protective warning spoken slowly for an elderly listener in ${LANGUAGE_LABELS[language]}`;
      const voiceName = voiceStyle === 'auntie' ? DECOY_VOICE_NAME : SCREENER_VOICE_NAME;

      const { audioBase64, model } = await generateTtsWithFallback({
        text,
        style,
        voiceName,
      });

      res.json({
        audioBase64,
        mimeType: 'audio/wav',
        model,
      });
    } catch (err) {
      console.error('[API /api/tts] Error:', err);
      res.status(502).json({
        error: err instanceof Error ? err.message : 'TTS generation failed.',
      });
    }
  });

  app.post('/api/fact-check', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
        return;
      }

      const body = req.body ?? {};
      const claim = scrubPersonalData(String(body.claim ?? '').trim()).slice(0, 400);
      const language: LanguageCode = VALID_LANGUAGES.includes(body.language)
        ? body.language
        : 'en';

      if (claim.length < 3) {
        res.status(400).json({ error: 'A caller claim is required for fact-checking.' });
        return;
      }

      const investigatorInstruction = [
        "Check this claim made by a phone caller in Singapore. Search official sources (gov.sg, police.gov.sg, scamshield.gov.sg, mas.gov.sg, bank websites, news). Return JSON { claim, verdict: 'FALSE' | 'UNVERIFIED' | 'TRUE', explanation (one plain sentence), sources: [{title, url}] }. Key facts: Singapore government officers never ask for money transfers, OTPs or bank details over the phone and never transfer calls to the police; MAS has no 'safe accounts'.",
        `Write "explanation" as one plain, easy-to-read sentence in ${LANGUAGE_LABELS[language]}. Keep "verdict" strictly one of: "FALSE", "UNVERIFIED", or "TRUE". Output ONLY a single raw JSON object with no extra commentary.`,
      ].join('\n');

      const prompt = `Caller claim to investigate: "${claim}"`;

      const { response, model } = await generateWithModelFallback(prompt, {
        systemInstruction: investigatorInstruction,
        tools: [{ googleSearch: {} }],
      });

      const parsed = parseFactCheckJson(response.text ?? '', claim);
      const groundingChunks =
        response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const sources = extractGroundingSources(groundingChunks, parsed.sources);

      res.json({
        result: {
          claim: parsed.claim || claim,
          verdict: parsed.verdict,
          explanation: parsed.explanation,
          sources,
        },
        model,
      });
    } catch (err) {
      console.error('[API /api/fact-check] Error:', err);
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Fact-check request failed.',
      });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 512 * 1024,
  });

  server.on('upgrade', (request, socket, head) => {
    const urlPath = (request.url || '').split('?')[0];
    if (urlPath === '/ws/live') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', (clientWs) => {
    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let activeMode: LiveSessionMode | null = null;
    let isClosing = false;

    const closeLiveSession = () => {
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        liveSession = null;
      }
      activeMode = null;
    };

    clientWs.on('message', async (rawData) => {
      let msg: ClientWsMessage;
      try {
        msg = JSON.parse(rawData.toString());
      } catch {
        sendJson(clientWs, { type: 'error', message: 'Invalid WebSocket message format.' });
        return;
      }

      if (msg.type === 'stop') {
        closeLiveSession();
        return;
      }

      if (msg.type === 'goodbye') {
        if (liveSession && activeMode === 'decoy') {
          try {
            liveSession.sendClientContent({
              turns: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: 'Wrap up the call right now with one warm, natural goodbye sentence as Auntie (for example: "Oh dear, my soup is boiling over and my grandson just came home! Bye-bye ah!"), then stop speaking.',
                    },
                  ],
                },
              ],
              turnComplete: true,
            });
          } catch (err) {
            console.warn('[Live WS] Could not send decoy goodbye turn:', err);
          }
        }
        return;
      }

      if (msg.type === 'audio') {
        if (!liveSession || typeof msg.data !== 'string' || msg.data.length === 0) {
          return;
        }
        try {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch (err) {
          console.error('[Live WS] Failed sending audio chunk:', err);
        }
        return;
      }

      if (msg.type === 'start') {
        closeLiveSession();

        if (!process.env.GEMINI_API_KEY) {
          sendJson(clientWs, {
            type: 'error',
            message: 'Gemini API key is not configured on the server.',
          });
          return;
        }

        const mode: LiveSessionMode = msg.mode === 'decoy' ? 'decoy' : 'screener';
        const language: LanguageCode = VALID_LANGUAGES.includes(msg.language as LanguageCode)
          ? (msg.language as LanguageCode)
          : 'en';
        activeMode = mode;

        try {
          let systemInstruction: string;
          let tools: Array<{ functionDeclarations: FunctionDeclaration[] }>;
          let config: Parameters<typeof liveAi.live.connect>[0]['config'];

          if (mode === 'screener') {
            const basePrompt = readPromptFile('guard.md');
            systemInstruction = [
              SCREENER_EXTRA_INSTRUCTION,
              '',
              `USER CHOSEN LANGUAGE FOR RED FLAG WARNINGS: ${LANGUAGE_LABELS[language]}.`,
              'Write `red_flag_why` in simple, elderly-friendly phrasing in the user chosen language.',
              '',
              '--- GUARD SCORING RUBRIC & PATTERNS (prompts/guard.md) ---',
              basePrompt,
            ].join('\n');

            tools = [{ functionDeclarations: [updateRiskDeclaration, putThroughDeclaration] }];
            config = {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: SCREENER_VOICE_NAME,
                  },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools,
              systemInstruction,
            };
          } else {
            const safePayload = buildSafeDecoyPayload({
              language,
              transcript: Array.isArray(msg.transcript) ? msg.transcript : [],
            });
            const basePrompt = readPromptFile('decoy.md');
            systemInstruction = [
              basePrompt,
              '',
              `PREFERRED LANGUAGE CONTEXT: ${LANGUAGE_LABELS[safePayload.language]} (adapt naturally to whatever language the scammer speaks).`,
              'HARD SAFETY RULE: You have ZERO personal data about the real user. Never invent or disclose any NRIC, OTP, bank account, or address.',
              '',
              'TRANSCRIPT OF CALL BEFORE HANDOVER (ASSISTANT ALREADY SCREENED THIS CALLER):',
              safePayload.transcriptText || '(Call just handed over from assistant to Ah Ma.)',
            ].join('\n');

            tools = [{ functionDeclarations: [logEvidenceDeclaration] }];
            config = {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: DECOY_VOICE_NAME,
                  },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools,
              systemInstruction,
            };
          }

          let sessionRef: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

          const { session, model } = await connectLiveWithFallback(config, {
            onmessage: (message: LiveServerMessage) => {
              if (isClosing) return;

              const content = message.serverContent;

              if (content?.inputTranscription?.text) {
                sendJson(clientWs, {
                  type: 'input_transcript',
                  text: content.inputTranscription.text,
                });
              }

              if (content?.outputTranscription?.text) {
                sendJson(clientWs, {
                  type: 'output_transcript',
                  text: content.outputTranscription.text,
                });
              }

              // Both Screener Assistant and Decoy Auntie speak aloud via 24kHz PCM
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sendJson(clientWs, {
                    type: 'audio',
                    data: part.inlineData.data,
                  });
                }
              }
              if (content?.interrupted) {
                sendJson(clientWs, { type: 'interrupted' });
              }

              const functionCalls = message.toolCall?.functionCalls ?? [];
              if (functionCalls.length > 0 && sessionRef) {
                const responses = [];
                for (const call of functionCalls) {
                  const args = (call.args ?? {}) as Record<string, unknown>;
                  if (call.name === 'update_risk' && activeMode === 'screener') {
                    sendJson(clientWs, {
                      type: 'risk_update',
                      data: {
                        risk_score: clampRiskScore(Number(args.risk_score ?? 0)),
                        scam_type: String(args.scam_type ?? 'Unknown'),
                        red_flag_quote: String(args.red_flag_quote ?? ''),
                        red_flag_why: String(args.red_flag_why ?? ''),
                        caller_claims: Array.isArray(args.caller_claims)
                          ? args.caller_claims.map((c) => String(c))
                          : [],
                      },
                    });
                  } else if (call.name === 'put_through' && activeMode === 'screener') {
                    sendJson(clientWs, {
                      type: 'put_through',
                      data: normalizePutThroughPayload({
                        caller_name: args.caller_name,
                        reason: args.reason,
                      }),
                    });
                  } else if (call.name === 'log_evidence' && activeMode === 'decoy') {
                    sendJson(clientWs, {
                      type: 'evidence',
                      data: {
                        type: normalizeEvidenceType(args.type),
                        value: String(args.value ?? '').trim(),
                        quote: String(args.quote ?? '').trim(),
                      },
                    });
                  }

                  responses.push({
                    id: call.id,
                    name: call.name,
                    response: { ok: true },
                  });
                }

                try {
                  sessionRef.sendToolResponse({ functionResponses: responses });
                } catch (err) {
                  console.error('[Live WS] Failed sending tool response:', err);
                }
              }
            },
            onerror: (err: unknown) => {
              console.error('[Live WS] Gemini Live session error:', err);
              sendJson(clientWs, {
                type: 'error',
                message: 'Live mode connection encountered an error.',
              });
            },
            onclose: () => {
              if (!isClosing) {
                sendJson(clientWs, {
                  type: 'closed',
                });
              }
            },
          });

          sessionRef = session;
          liveSession = session;

          sendJson(clientWs, {
            type: 'ready',
            mode,
            model,
          });

          if (mode === 'screener') {
            try {
              session.sendClientContent({
                turns: [
                  {
                    role: 'user',
                    parts: [
                      {
                        text: "The call has just connected. Greet the caller politely now: 'Hello, this is Madam Tan's assistant. May I know who is calling and what it is about?'",
                      },
                    ],
                  },
                ],
                turnComplete: true,
              });
            } catch (err) {
              console.warn('[Live WS] Could not send screener greeting turn:', err);
            }
          } else if (mode === 'decoy') {
            try {
              session.sendClientContent({
                turns: [
                  {
                    role: 'user',
                    parts: [
                      {
                        text: 'The assistant has just passed the phone to you. Continue naturally in character as Auntie right away, for example: "Hello? Hello? You say you are from police ah?" (adapted naturally to who the caller claimed to be in the transcript).',
                      },
                    ],
                  },
                ],
                turnComplete: true,
              });
            } catch (err) {
              console.warn('[Live WS] Could not send decoy handover turn:', err);
            }
          }
        } catch (err) {
          console.error('[Live WS] Connect failed:', err);
          sendJson(clientWs, {
            type: 'error',
            message:
              err instanceof Error
                ? err.message
                : 'Could not connect to Gemini Live API.',
          });
        }
      }
    });

    clientWs.on('close', () => {
      isClosing = true;
      closeLiveSession();
    });

    clientWs.on('error', () => {
      isClosing = true;
      closeLiveSession();
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Scam Shield server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
