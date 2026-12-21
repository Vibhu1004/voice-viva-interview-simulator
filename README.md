# Stateful Voice Viva & Technical Interview Simulator

A voice-first technical interview that reads your resume, questions you out loud about your own claims, and ends with a scored report.

- **Backend:** FastAPI + WebSockets, `google-genai` SDK (Gemini Live API for voice, Gemini 2.5 Flash for resume parsing and scoring)
- **Frontend:** React + TypeScript + Tailwind (Vite)

## How it works

1. `POST /api/upload-resume` parses a PDF or TXT resume (`pypdf`) and uses Gemini structured output to build a `CandidateProfile` (skills, projects, experience, 4 to 6 `probe_targets`).
2. The browser opens `ws://.../ws/interview/{session_id}`. Mic audio (16 kHz PCM16) streams to Gemini Live. Voice audio (24 kHz PCM16), live transcripts, and stage updates stream back.
3. A backend **state machine** owns the interview: `WARMUP`, `RESUME_DEEP_DIVE`, `CORE_FUNDAMENTALS`, `SCENARIO_TRADEOFFS`, `DEBRIEF`. After each answer the voice agent calls a `record_assessment` function; the backend updates `topics_covered`, `follow_up_depth` (max 2 per topic), and `running_scores`, then returns a directive (follow up, hint, pivot, or advance stage). The agent never decides stage changes itself.
4. **Barge-in** works two ways: the Live API interrupts generation when you speak (the server sends `interrupt`), and the browser also cuts playback locally within about 130 ms of detecting your voice.
5. On `DEBRIEF` or **End and evaluate**, the full transcript and profile go to Gemini, which returns a JSON scorecard (overall score, hiring recommendation, four dimensions, question-by-question review).

## Requirements

- Python 3.10 or newer
- Node.js 18 or newer
- A Gemini API key from https://aistudio.google.com/apikey
- Chrome or Edge recommended. Use headphones so the interviewer does not hear itself.

## Run it

Terminal 1, backend:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate          # Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
cp .env.example .env               # Windows: copy .env.example .env
# open .env and paste your GEMINI_API_KEY
uvicorn main:app --reload --port 8000
```

Terminal 2, frontend:

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173, upload a resume, click **Analyze resume**, then **Start interview** and allow microphone access. Microphone access only works on `localhost` or HTTPS.

## Optional settings

The only required variable is `GEMINI_API_KEY`. You can add these to `.env` if a model name changes:

```
LIVE_MODEL=gemini-2.5-flash-native-audio-preview-09-2025
TEXT_MODEL=gemini-2.5-flash
VOICE_NAME=Puck
ANSWER_SILENCE_MS=2000   # silence that ends your answer; raise it if the interviewer cuts you off
```

## Project layout

```
backend/
  main.py            FastAPI app, PDF parsing, state machine, Live voice bridge, evaluator
  prompts.py         Resume analyzer, voice interviewer, and scorecard prompts
  requirements.txt
  .env.example
frontend/
  src/hooks/useInterview.ts     WebSocket, mic capture, barge-in, state
  src/lib/audio.ts              AudioWorklet mic capture, gapless PCM player
  src/components/               UploadPanel, InterviewRoom, Visualizer, StageTracker, ScorecardView
```

## Troubleshooting

- **"GEMINI_API_KEY is not set"**: the backend was started without `.env`. Run `uvicorn` from inside `backend/`.
- **Live connection fails immediately**: preview Live model names change. Check the current native-audio model in the Gemini docs and set `LIVE_MODEL`.
- **Interviewer keeps interrupting itself**: echo. Use headphones.
- **"Very little text was found"**: the PDF is a scan. Export a text-based PDF or upload a TXT.
- Sessions are held in memory, so restarting the backend discards them.
