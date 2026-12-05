# Scam Shield — One-Device Call Screener Architecture Plan

Transform **Scam Shield** from a passive speakerphone monitor into a one-device **Call Screener** where the laptop pretends to be **Ah Ma's phone**. The person at the laptop speaks into the microphone as the caller while Gemini answers first as Madam Tan's assistant — either putting genuine callers through to a green ringing screen or automatically handing suspected scammers over to **Decoy Auntie** in a calm split-screen experience.

## User Review & Critical Decisions

> [!IMPORTANT]
> All Phase 1 product choices are locked in below and will be built end-to-end alongside every requirement from your brief.

- **Two Distinct Voices (Confirmed)**: Use a calm, polite assistant voice (`Zephyr`) during Call Screening and switch to a warmer, older-sounding voice (`Kore`) when automatically handing off to **Decoy Auntie**, making the handover sound like an assistant passing the handset to Ah Ma.
- **Genuine Caller Answer Flow (Confirmed)**: Pressing **Answer** on the green ringing screen opens a connected call screen showing the caller's name, reason, and live duration with an **End Call** button to return home.
- **Split-Screen End Trap Placement (Confirmed)**: Place the **End trap** button inside the left **"What the scammer hears"** panel so the right **"Ah Ma's phone"** panel remains completely calm and requires zero action from the elderly user.
- **Preserved Features**: Keep the 6-language picker (`localStorage`), Simple Mode fallback on Live connection trouble, structured Police Report Draft, English family WhatsApp message, local-only text persistence with **Delete all**, and the ScamShield non-affiliation footer disclaimer. Remove all speakerphone setup instructions from the UI.

## 1. Overview & Core Concept

- **What It Does**: Simulates an AI-protected phone for an elderly Singaporean on a single laptop or tablet. An unknown caller triggers a realistic ringing screen, Gemini answers out loud to screen the call using your exact Guard scoring rubric, and the call automatically branches into either a safe **Put Through** ring for genuine callers or an automatic **Decoy Auntie** split-screen trap for scammers.
- **Target Audience / Persona**: Hackathon demo audiences, families, and elderly Singaporeans experiencing how proactive AI call screening eliminates the burden of spotting scams under pressure.
- **Key Value**: Ah Ma never even has to pick up a scam call or press a panic button — suspicious calls reaching risk score 70+ are silently intercepted and handed to Decoy Auntie while Ah Ma's screen displays a calm reassurance card in her chosen language.

## 2. User Experience & Visual Design

- **Key User Flows**:
  1. **Home Screen ("Ah Ma's phone")**: Centered phone-style device frame titled **Ah Ma's phone** with the status line *"Gemini is screening unknown callers"* and a giant high-contrast button **Simulate incoming call from +65 8XXX XXXX** (80px+ tall, 24px+ typography). No speakerphone setup instructions anywhere on screen.
  2. **Incoming Ring -> Answered by Gemini (Screener)**: Clicking the simulate button shows an incoming call ringing screen (`+65 8XXX XXXX`) with a subtle chime and transitions smoothly to **Answered by Gemini**, opening the live audio Screener session. The caller hears Madam Tan's assistant greet politely out loud while the live transcript (`CALLER` and `ASSISTANT`) and live safety meter update in real time.
  3. **Branch A — Genuine Caller (`put_through`)**: If the caller is genuine (family, clinic, friend) and risk stays below 40, the assistant says *"Okay, let me put you through"* and invokes `put_through(caller_name, reason)`. The screener session ends cleanly and **Ah Ma's phone** displays a bright green ringing screen: `"[caller_name] is calling: [reason]"` with a huge green **Answer** button. Tapping **Answer** transitions to a calm **Connected Call** screen with a live call timer and **End Call** button.
  4. **Branch B — Automatic Scam Trap (`risk_score >= 70`)**: The moment risk hits 70+, no manual handover button is shown. The app automatically closes the Screener session, opens a fresh **Decoy Auntie** Live session with the sanitized transcript so far, and transitions immediately to the **Split-Screen Trap View**:
     - **Left Panel — "What the scammer hears"**: Purple **TRAP ACTIVE** banner, running `Scammer time wasted: MM:SS` timer, live transcript (`SCAMMER` and `DECOY AUNTIE`), **Evidence collected** cards (`log_evidence`), and the giant **End trap** button.
     - **Right Panel — "Ah Ma's phone"**: Calm phone-style frame displaying *"A scam call was blocked. Gemini is keeping the scammer busy. You don't need to do anything."* in the user's chosen language, followed by the risk meter and red flag cards.
  5. **Police Report Draft**: Clicking **End trap** stops the decoy session and generates the existing structured Police Report Draft with Copy, Download as text, `police.gov.sg`, `1799`, and the English WhatsApp family share button.
  6. **Fallback Error Handling**: If Live audio or microphone setup fails, show *"Live mode is having trouble"* with the **Use simple mode** button intact.
- **Visual Identity & Theme**:
  - *Aesthetic Direction*: High-contrast, elderly-accessible utility design combining a clean tactile smartphone bezel motif for **Ah Ma's phone** with a crisp two-column demonstration split during active traps.
  - *Color Palette & Mood*: Warm chalk canvas (`#FAF9F5`), deep charcoal ink (`#111827`), emerald green (`#047857` / `#ECFDF5`) for genuine put-through calls and calm protection cues, amber (`#B45309`) for careful risk, crimson (`#991B1B`) strictly for risk-meter & red-flag evidence cards, and royal plum (`#581C87`) for the left-side **TRAP ACTIVE** scammer panel.
  - *Typography & Hierarchy*: `Plus Jakarta Sans` + `Noto Sans SC` + `Noto Sans Tamil` with a strict 24px minimum readable floor, `IBM Plex Mono` (`tabular-nums`) for phone numbers, scores, and call/trap timers, and 80px+ button heights throughout.
  - *Component Styling & Layout*: Phone-style rounded device frame (`rounded-[40px]`, subtle earpiece speaker bar and clean border) centered on laptop/tablet for Idle, Ringing, Screening, Put-Through, and Connected states; expands into a balanced 12-column (`lg:grid-cols-12`) split layout during the active Decoy Trap, stacking cleanly on narrower tablets.
- **Interactive Feedback & Motion**: Smooth ringing pulse indicator during incoming calls (respecting `prefers-reduced-motion`), inner-container transcript scrolling so headers never jump off-screen, synthesized soft ring tone when simulating an incoming call or putting a genuine caller through, and zero dead controls.

## 3. Key Product Decisions & Trade-Offs

- **Screener Instruction Layering Over `prompts/guard.md`**
  - *Chosen Approach*: Prepend the Call Screener assistant instruction explicitly above the loaded contents of `prompts/guard.md` when starting a Screener session, noting that the Screener speaks politely aloud (superseding the old silent-listener line) while keeping every Singapore scam pattern, scoring rule, and `update_risk` threshold intact.
  - *Why*: Preserves your exact `prompts/guard.md` file verbatim while cleanly enabling spoken two-way screening and the new `put_through(caller_name, reason)` tool.
  - *Alternatives Considered*: Editing `prompts/guard.md` directly would alter the verbatim prompt file you just provided.
- **Seamless Automatic Screener-to-Decoy Handover**
  - *Chosen Approach*: Guard against duplicate handovers with a single-flight ref flag; as soon as `risk_score >= 70` arrives in Screener mode, immediately tear down the Screener WebSocket/audio playback, preserve the accumulated transcript, and open the new Decoy Live session with a natural handover kickoff cue (*"Hello? Hello? You say you are from police ah?"* adapted to the caller's agency).
  - *Why*: Prevents overlapping audio voices from the assistant and auntie and makes the phone handover feel effortless and instantaneous.
  - *Alternatives Considered*: Keeping one Live session and swapping instructions mid-session cannot switch between two distinct prebuilt voices cleanly.

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

```
┌─────────────────────────────────────────────────────────────────────────┐
│                     Browser (Scam Shield Call Screener)                 │
│                                                                         │
│  [Home: Ah Ma's Phone] ─▶ [Incoming Ring] ─▶ [Answered by Gemini]       │
│                                                 │                       │
│                 put_through (risk < 40) ◄───────┴──────► risk >= 70     │
│                         │                                    │          │
│                         ▼                                    ▼          │
│         [Green Ringing -> Answer -> Connected]   [Split-Screen Trap]    │
│                                                  ├─ Left: Scammer View  │
│                                                  │  (Timer, Transcript, │
│                                                  │   Evidence, EndTrap) │
│                                                  └─ Right: Ah Ma Phone  │
│                                                     (Calm Blocked Card, │
│                                                      Risk Meter, Flags) │
│                                                              │          │
│                                                              ▼          │
│                                                  [Police Report Draft]  │
└───────────────────────────────┬──────────────────────────────┬──────────┘
                                │ 16kHz PCM / 24kHz Audio      │ POST
                                ▼ WebSocket /ws/live           ▼ /api/*
┌─────────────────────────────────────────────────────────────────────────┐
│                  Express + WebSocket Gemini Proxy                       │
│                                                                         │
│  • mode = "screener":                                                   │
│      Prompt = Screener Assistant Header + prompts/guard.md              │
│      Voice  = "Zephyr" (AUDIO + input/output transcription)             │
│      Tools  = update_risk(...), put_through(caller_name, reason)        │
│                                                                         │
│  • mode = "decoy":                                                      │
│      Prompt = prompts/decoy.md + sanitized transcript (zero user PII)   │
│      Voice  = "Kore" (AUDIO + input/output transcription)               │
│      Tools  = log_evidence(type, value, quote)                          │
│                                                                         │
│  • POST /api/report & /api/analyze-simple (gemini-4-hydrogen / 3.8)     │
└─────────────────────────────────────────────────────────────────────────┘
```

- **Data Model & State**:
  - Expanded app state machine: `home_idle` -> `incoming_ringing` -> `screening_active` -> either (`put_through_ringing` -> `call_connected`) OR (`decoy_split_active` -> `report_loading` -> `report_ready`), plus `simple_mode`.
  - Transcript entries track `CALLER`, `ASSISTANT`, `SCAMMER`, and `DECOY AUNTIE` speaker labels; `putThroughInfo` stores `{ callerName, reason }`.
  - Safety invariant unchanged: zero personal user data ever enters the Decoy session (enforced in client + server sanitizer), and zero audio is stored.
- **Interactive Component & State Mapping**:
  - **Phone Frame Home / Screening / Put-Through / Connected View**: Handles simulating `+65 8XXX XXXX`, ringing transition to Screener, live audio streaming + 24kHz playback of the assistant's voice, green **Answer** button on `put_through`, connected call timer with **End Call**, and Live error fallback to **Simple Mode**.
  - **Split-Screen Trap View**: Left column renders **What the scammer hears** (purple banner, running timer, `SCAMMER` / `DECOY AUNTIE` transcript, Evidence cards, and **End trap**); right column renders **Ah Ma's phone** (localized calm blocked-call card, risk meter, and red flag cards).
  - **Preserved Views**: Top bar with 6-language picker, Simple Mode view, Police Report Draft view, and Footer with local saved cases and **Delete all** remain fully wired.
- **Key Sequences & Integrations**:
  - Both `screener` and `decoy` modes use `gemini-3.8-live` (with automatic `gemini-4-live` fallback) via the server-side `v1beta` `liveAi` client, replying `{ ok: true }` to `update_risk`, `put_through`, and `log_evidence` tool calls.
  - Verification will cover updated unit tests (including `put_through` normalization and automatic 70+ handover decision helper), TypeScript lint, production build, and headless Playwright inspection across the Home phone frame, Green Put-Through ringing screen, and Split-Screen Decoy Trap view.
