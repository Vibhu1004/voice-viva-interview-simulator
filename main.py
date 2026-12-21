"""Stateful Voice Viva & Technical Interview Simulator - Simplified FastAPI backend.

Contains: resume parser, CandidateProfile extraction, interview stage machine,
Gemini Live WebSocket voice bridge (with barge-in), and the post-interview evaluator.
"""
import asyncio
import io
import json
import logging
import os
import time
import uuid
from collections import deque
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from google import genai
from google.genai import errors as genai_errors, types
from pydantic import BaseModel
from pypdf import PdfReader

import prompts

load_dotenv()
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("viva")

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
TEXT_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]
LIVE_MODEL = os.getenv("LIVE_MODEL", "gemini-2.5-flash-native-audio-preview-12-2025")
VOICE_NAME = os.getenv("VOICE_NAME", "Puck")

MAX_UPLOAD_BYTES = 5 * 1024 * 1024
MIC_MIME = "audio/pcm;rate=16000"

# How long the candidate must stay silent before their answer counts as finished.
ANSWER_SILENCE_MS = int(os.getenv("ANSWER_SILENCE_MS", "2000"))
PROFILE_TIMEOUT_S = 45.0
SCORECARD_TIMEOUT_S = 90.0
LIVE_CONNECT_TIMEOUT_S = 15.0
LIVE_CONNECT_ATTEMPTS = 3
LIVE_MAX_SILENT_DROPS = 3  # give up after this many drops in a row without hearing from Gemini

_client: Optional[genai.Client] = None
_live_client: Optional[genai.Client] = None


def _require_api_key() -> str:
    if not GEMINI_API_KEY:
        raise HTTPException(status_code=500, detail="GEMINI_API_KEY is not set.")
    return GEMINI_API_KEY


def get_client() -> genai.Client:
    global _client
    if _client is None:
        _client = genai.Client(api_key=_require_api_key())
    return _client


def get_live_client() -> genai.Client:
    global _live_client
    if _live_client is None:
        _live_client = genai.Client(api_key=_require_api_key(), http_options={
            "api_version": "v1alpha",
            # Check the connection more often, so a dead one is replaced sooner.
            "async_client_args": {"ping_interval": 10, "ping_timeout": 20},
        })
    return _live_client


def describe_error(exc: BaseException) -> str:
    if isinstance(exc, TimeoutError):  # usually has an empty or cryptic message
        return "Gemini took too long to respond. Check your internet connection and try again."
    return f"{type(exc).__name__}: {exc}"


class Project(BaseModel):
    name: str
    claimed_architecture: str
    key_metrics: list[str]


class Experience(BaseModel):
    role: str
    company: str
    duration: str
    responsibilities: list[str]


class ProbeTarget(BaseModel):
    topic: str
    claim: str
    what_to_test: str


class CandidateProfile(BaseModel):
    candidate_name: str
    headline: str
    warmup_highlight: str
    skills: list[str]
    projects: list[Project]
    experience: list[Experience]
    probe_targets: list[ProbeTarget]
    fundamentals_topics: list[str]
    scenario_seeds: list[str]


class Recommendation(str, Enum):
    STRONG_HIRE = "Strong Hire"
    LEAN_HIRE = "Lean Hire"
    NEEDS_PREP = "Needs Prep"
    NO_HIRE_ENDED_EARLY = "No Hire — Ended Early"


class DimensionScore(BaseModel):
    score: int
    summary: str


class QuestionReview(BaseModel):
    question: str
    stage: str
    score: int
    candidate_answer_summary: str
    did_well: str
    what_was_missing: str
    stronger_answer_example: str


class Scorecard(BaseModel):
    overall_score: int
    recommendation: Recommendation
    ended_early: bool = False
    early_termination_reason: str = ""
    headline_summary: str
    technical_depth: DimensionScore
    resume_authenticity: DimensionScore
    communication_clarity: DimensionScore
    tradeoff_reasoning: DimensionScore
    strengths: list[str]
    focus_areas: list[str]
    unverified_resume_claims: list[str]
    study_topics: list[str]
    question_review: list[QuestionReview]


class Stage(str, Enum):
    WARMUP = "WARMUP"
    RESUME_DEEP_DIVE = "RESUME_DEEP_DIVE"
    CORE_FUNDAMENTALS = "CORE_FUNDAMENTALS"
    SCENARIO_TRADEOFFS = "SCENARIO_TRADEOFFS"
    DEBRIEF = "DEBRIEF"


@dataclass
class InterviewState:
    session_id: str
    profile: CandidateProfile
    target_role: str
    difficulty: str
    current_stage: Stage = Stage.WARMUP
    completed_interviewer_turns: int = 0
    candidate_spoke_in_current_turn: bool = False
    # A turn is one candidate answer plus the interviewer's reply to it (turn 0 is the greeting).
    turn: int = 0
    interviewer_spoke_in_current_turn: bool = False
    pending_stage: Optional[tuple[Stage, str]] = None  # applied once the candidate has answered
    redirect: str = ""  # stage prompt that replaces the reply being held back right now
    resume_handle: Optional[str] = None
    transcript: list[dict] = field(default_factory=list)
    started_at: float = field(default_factory=time.time)
    scorecard: Optional[dict] = None
    end_requested: bool = False
    finalized: bool = False
    connected: bool = False

    def opening_directive(self) -> str:
        name = self.profile.candidate_name.strip()
        greet = f"the candidate, whose first name is {name}" if name else "the candidate"
        highlight = self.profile.warmup_highlight.strip() or "one concrete thing from their resume"
        return (
            f"CONTROL: Begin the interview now. Greet {greet} warmly in one short sentence and mention this highlight "
            f"from their resume: {highlight}. Then ask exactly one focused, easy opener about it. "
            "Use at most three sentences in total."
        )

    def end_turn(self) -> None:
        if self.interviewer_spoke_in_current_turn:
            self.turn += 1
            self.interviewer_spoke_in_current_turn = False

    def add_transcript(self, role: str, text: str, source: str = "voice") -> dict:
        """Store text and return the matching client message.

        Transcription of speech can arrive after the interviewer has started replying, so voice
        fragments are matched to their turn instead of being appended at the end.
        """
        turn = self.turn
        if source == "text" and self.interviewer_spoke_in_current_turn:
            turn += 1  # a typed reply answers what the interviewer is saying right now
        entry = None
        if source == "voice":
            entry = next(
                (t for t in reversed(self.transcript)
                 if t["turn"] == turn and t["role"] == role and t["source"] == source),
                None,
            )
        if entry:
            entry["text"] += text
        else:
            entry = {
                "id": uuid.uuid4().hex, "turn": turn, "role": role, "text": text,
                "stage": self.current_stage.value, "source": source,
            }
            self.transcript.append(entry)
            self.transcript.sort(key=lambda t: (t["turn"], t["role"] == "interviewer"))
        return {"type": "transcript", "id": entry["id"], "turn": turn, "role": role, "text": text, "source": source}

    def snapshot(self) -> dict:
        now = time.time()
        return {
            "type": "state",
            "current_stage": self.current_stage.value,
            "current_topic": self.current_stage.value,
            "elapsed_seconds": int(now - self.started_at),
        }


SESSIONS: dict[str, InterviewState] = {}

def extract_text(filename: str, data: bytes) -> str:
    name = (filename or "").lower()
    if name.endswith(".pdf"):
        try:
            reader = PdfReader(io.BytesIO(data))
            return "\n".join((page.extract_text() or "") for page in reader.pages).strip()
        except Exception as exc:
            raise HTTPException(status_code=422, detail=f"Could not read this PDF: {exc}")
    if name.endswith(".txt"):
        return data.decode("utf-8", errors="ignore").strip()
    raise HTTPException(status_code=415, detail="Upload a PDF or TXT resume.")


def _basic_local_profile(resume_text: str) -> CandidateProfile:
    lines = [line.strip() for line in resume_text.splitlines() if line.strip()]
    name = lines[0] if lines else "Candidate"
    return CandidateProfile(
        candidate_name=name if len(name) < 40 else "Candidate",
        headline="Software Engineer",
        warmup_highlight="experience listed on their resume",
        skills=["Python", "System Design"],
        projects=[],
        experience=[],
        probe_targets=[ProbeTarget(topic="Core Project", claim="Built systems", what_to_test="Architecture")],
        fundamentals_topics=["Concurrency", "Data consistency"],
        scenario_seeds=["High latency spikes during peak traffic."],
    )


async def extract_profile(resume_text: str, target_role: str, difficulty: str) -> CandidateProfile:
    content = f"TARGET ROLE: {target_role or 'Software Engineer'}\nDIFFICULTY: {difficulty}\n\nRESUME TEXT:\n{resume_text[:30000]}"
    cfg = types.GenerateContentConfig(
        system_instruction=prompts.RESUME_ANALYZER_PROMPT,
        response_mime_type="application/json",
        response_schema=CandidateProfile,
        temperature=0.2,
    )
    client = get_client()
    for model_name in TEXT_MODELS:
        try:
            resp = await asyncio.wait_for(
                client.aio.models.generate_content(model=model_name, contents=content, config=cfg),
                timeout=PROFILE_TIMEOUT_S,
            )
            log.info("Profile extraction succeeded using model: %s", model_name)
            if isinstance(resp.parsed, CandidateProfile):
                return resp.parsed
            return CandidateProfile.model_validate_json(resp.text)
        except Exception as exc:
            log.warning("Profile extraction with model %s failed: %s", model_name, describe_error(exc))
    return _basic_local_profile(resume_text)


def _fallback_scorecard(reason: str) -> Scorecard:
    zero = DimensionScore(score=0, summary="Not enough evidence.")
    return Scorecard(
        overall_score=0,
        recommendation=Recommendation.NEEDS_PREP,
        headline_summary=reason,
        technical_depth=zero,
        resume_authenticity=zero,
        communication_clarity=zero,
        tradeoff_reasoning=zero,
        strengths=[],
        focus_areas=["Complete a full interview."],
        unverified_resume_claims=[],
        study_topics=["Core fundamentals"],
        question_review=[],
    )


async def evaluate_session(st: InterviewState) -> Scorecard:
    lines = [f"{t['role'].upper()}: {t['text'].strip()}" for t in st.transcript]
    content = f"TARGET ROLE: {st.target_role}\nDIFFICULTY: {st.difficulty}\n\nTRANSCRIPT:\n" + "\n".join(lines)
    cfg = types.GenerateContentConfig(
        system_instruction=prompts.SCORECARD_PROMPT,
        response_mime_type="application/json",
        response_schema=Scorecard,
        temperature=0.3,
    )
    last_err = "Evaluation failed."
    client = get_client()
    for model_name in TEXT_MODELS:
        try:
            resp = await asyncio.wait_for(
                client.aio.models.generate_content(model=model_name, contents=content, config=cfg),
                timeout=SCORECARD_TIMEOUT_S,
            )
            log.info("Scorecard evaluation succeeded using model: %s", model_name)
            if isinstance(resp.parsed, Scorecard):
                return resp.parsed
            return Scorecard.model_validate_json(resp.text)
        except Exception as exc:
            last_err = f"Evaluation failed: {describe_error(exc)}"
            log.warning("Scorecard evaluation with model %s failed: %s", model_name, last_err)
    return _fallback_scorecard(last_err)


async def safe_send(ws: WebSocket, payload: dict) -> bool:
    try:
        await ws.send_json(payload)
        return True
    except Exception:
        return False


async def finalize(ws: WebSocket, st: InterviewState) -> None:
    if st.finalized:
        return
    st.finalized = True
    await safe_send(ws, {"type": "status", "status": "evaluating"})
    card = await evaluate_session(st)
    st.scorecard = card.model_dump(mode="json")
    await safe_send(ws, {"type": "scorecard", "data": st.scorecard})

app = FastAPI(title="Voice Viva")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def health() -> dict:
    return {"ok": True, "has_key": bool(GEMINI_API_KEY), "live_model": LIVE_MODEL, "text_models": TEXT_MODELS}


@app.post("/api/sessions/{session_id}/evaluate")
async def evaluate_session_endpoint(session_id: str) -> dict:
    st = SESSIONS.get(session_id)
    if not st:
        raise HTTPException(status_code=404, detail="Session not found.")
    card = await evaluate_session(st)
    st.scorecard = card.model_dump(mode="json")
    return st.scorecard


@app.post("/api/upload-resume")
async def upload_resume(
    file: UploadFile = File(...),
    target_role: str = Form(""),
    difficulty: str = Form("mid"),
) -> dict:
    data = await file.read()
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Resume too large.")
    text = extract_text(file.filename or "", data)
    profile = await extract_profile(text, target_role, difficulty)
    session_id = uuid.uuid4().hex
    SESSIONS[session_id] = InterviewState(
        session_id=session_id,
        profile=profile,
        target_role=target_role.strip() or "Software Engineer",
        difficulty=difficulty.lower().strip(),
    )
    return {
        "session_id": session_id,
        "target_role": SESSIONS[session_id].target_role,
        "difficulty": SESSIONS[session_id].difficulty,
        "profile": profile.model_dump(mode="json"),
    }


@app.get("/api/sessions/{session_id}/scorecard")
async def get_scorecard(session_id: str) -> dict:
    st = SESSIONS.get(session_id)
    if not st or st.scorecard is None:
        raise HTTPException(status_code=404, detail="Scorecard not found.")
    return st.scorecard


def build_live_config(st: InterviewState) -> types.LiveConnectConfig:
    return types.LiveConnectConfig(
        response_modalities=[types.Modality.AUDIO],
        system_instruction=prompts.build_interviewer_prompt(st.profile.model_dump(mode="json"), st.target_role, st.difficulty),
        speech_config=types.SpeechConfig(
            voice_config=types.VoiceConfig(prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=VOICE_NAME))
        ),
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
        # The default detector treats a short thinking pause as the end of the answer.
        realtime_input_config=types.RealtimeInputConfig(
            automatic_activity_detection=types.AutomaticActivityDetection(
                end_of_speech_sensitivity=types.EndSensitivity.END_SENSITIVITY_LOW,
                silence_duration_ms=ANSWER_SILENCE_MS,
            )
        ),
        # Gemini closes Live connections after about 10 minutes; these let the interview carry on.
        session_resumption=types.SessionResumptionConfig(handle=st.resume_handle),
        context_window_compression=types.ContextWindowCompressionConfig(sliding_window=types.SlidingWindow()),
    )


@asynccontextmanager
async def open_live_session(st: InterviewState):
    """Connect to Gemini Live, retrying because the handshake occasionally times out."""
    for attempt in range(1, LIVE_CONNECT_ATTEMPTS + 1):
        cm = get_live_client().aio.live.connect(model=LIVE_MODEL, config=build_live_config(st))
        try:
            session = await asyncio.wait_for(cm.__aenter__(), timeout=LIVE_CONNECT_TIMEOUT_S)
            break
        except (OSError, genai_errors.ServerError) as exc:  # TimeoutError is an OSError
            log.warning("Live connect attempt %d/%d failed: %s", attempt, LIVE_CONNECT_ATTEMPTS, describe_error(exc))
            if attempt == LIVE_CONNECT_ATTEMPTS:
                raise
            await asyncio.sleep(attempt)
    try:
        yield session
    finally:
        try:
            await cm.__aexit__(None, None, None)
        except Exception as exc:
            log.warning("Closing the live session failed: %s", describe_error(exc))


class Outbox:
    """Candidate replies waiting to be sent to Gemini.

    Keeps reading from the browser independent of sending: if a slow Gemini connection blocked the
    reader, the browser connection would time out as well. Also holds replies while reconnecting.
    """

    MAX_ITEMS = 1400  # mic chunks are ~21 ms, so about 30 s of speech

    def __init__(self) -> None:
        self.items: deque[dict] = deque()
        self.ready = asyncio.Event()

    def put(self, item: dict) -> None:
        if len(self.items) >= self.MAX_ITEMS and "audio" in self.items[0]:
            self.items.popleft()
        self.items.append(item)
        self.ready.set()

    async def send_to(self, session: Any) -> None:
        while True:
            while self.items:
                item = self.items.popleft()
                try:
                    await session.send_realtime_input(**item)
                except Exception as exc:
                    # The receiving side sees the same failure and reconnects; resend after that.
                    self.items.appendleft(item)
                    log.warning("Sending to Gemini failed: %s", describe_error(exc))
                    return
            self.ready.clear()
            await self.ready.wait()


async def pump_client_to_gemini(ws: WebSocket, outbox: Outbox, st: InterviewState) -> str:
    while True:
        try:
            msg = await ws.receive()
        except (WebSocketDisconnect, RuntimeError):
            msg = {"type": "websocket.disconnect"}

        if msg["type"] == "websocket.disconnect":
            st.connected = False
            return "client_disconnected"
        if msg.get("bytes"):
            if st.transcript:  # nothing worth sending before the greeting
                outbox.put({"audio": types.Blob(data=msg["bytes"], mime_type=MIC_MIME)})
        elif msg.get("text"):
            try:
                payload = json.loads(msg["text"])
            except json.JSONDecodeError:
                continue
            if payload.get("type") == "ping":
                await safe_send(ws, {"type": "pong"})
            elif payload.get("type") == "end":
                st.end_requested = True
                return "client_end"
            elif payload.get("type") == "text":
                text = str(payload.get("text") or "").strip()
                if text:
                    await safe_send(ws, st.add_transcript("candidate", text, source="text"))
                    st.candidate_spoke_in_current_turn = True
                    outbox.put({"text": text})


async def discard_client_messages(ws: WebSocket) -> None:
    """Keep reading while scoring, otherwise leftover mic audio blocks the connection until it times out."""
    try:
        while (await ws.receive())["type"] != "websocket.disconnect":
            pass
    except (WebSocketDisconnect, RuntimeError):
        pass


# Completed question/answer exchanges after which the next reply moves to a new stage.
STAGE_PLAN = {
    1: (Stage.RESUME_DEEP_DIVE, "move to the resume deep dive: ask one sharp why or how question about a probe target."),
    3: (Stage.CORE_FUNDAMENTALS, "move to core fundamentals: ask one direct fundamentals question tied to their stack."),
    6: (Stage.SCENARIO_TRADEOFFS, "move to scenario trade-offs: present a production scenario and ask how they would investigate."),
    8: (Stage.DEBRIEF, "wrap up: thank the candidate and summarize strengths and focus areas. Do not ask any question."),
}


async def start_pending_stage(ws: WebSocket, session: Any, st: InterviewState) -> None:
    """Swap the reply Gemini has just begun for one that opens the next stage.

    Gemini ignores instructions added quietly as context and answers direct ones at once. Sending
    them between turns made it ask a second question while the candidate was answering the first.
    """
    st.current_stage, instruction = st.pending_stage
    st.pending_stage = None
    st.redirect = (
        "CONTROL: Discard the reply you were starting. React to the candidate's last answer in a few words, "
        f"then {instruction}"
    )
    await safe_send(ws, st.snapshot())
    await session.send_realtime_input(text=st.redirect)


async def pump_gemini_to_client(ws: WebSocket, session: Any, st: InterviewState) -> str:
    """Relay one Gemini connection. Returns "reconnect" when Gemini asks us to move to a new one."""
    going_away = False
    while True:
        async for resp in session.receive():
            update = resp.session_resumption_update
            if update and update.resumable and update.new_handle:
                st.resume_handle = update.new_handle
            if resp.go_away:
                log.info("Gemini will close this connection in %s", resp.go_away.time_left)
                going_away = True
            sc = resp.server_content
            if sc:
                if sc.interrupted:
                    st.redirect = ""
                    st.end_turn()
                    await safe_send(ws, {"type": "interrupt"})
                # Handled before the reply so the transcript keeps answer and reply in order.
                if sc.input_transcription and sc.input_transcription.text:
                    st.candidate_spoke_in_current_turn = True
                    await safe_send(ws, st.add_transcript("candidate", sc.input_transcription.text))
                has_output = sc.model_turn or (sc.output_transcription and sc.output_transcription.text)
                if has_output and st.pending_stage and st.candidate_spoke_in_current_turn:
                    await start_pending_stage(ws, session, st)
                if sc.model_turn and not st.redirect:
                    for part in sc.model_turn.parts or []:
                        if part.inline_data and part.inline_data.data:
                            st.interviewer_spoke_in_current_turn = True
                            try:
                                await ws.send_bytes(part.inline_data.data)
                            except Exception:
                                st.connected = False
                                return "client_disconnected"
                if sc.output_transcription and sc.output_transcription.text and not st.redirect:
                    st.interviewer_spoke_in_current_turn = True
                    await safe_send(ws, st.add_transcript("interviewer", sc.output_transcription.text))
                if sc.turn_complete:
                    st.redirect = ""
                    # An interrupted reply was already closed above and does not count as an exchange.
                    replied = st.interviewer_spoke_in_current_turn
                    st.end_turn()
                    if replied and st.candidate_spoke_in_current_turn:
                        st.candidate_spoke_in_current_turn = False
                        if st.current_stage == Stage.DEBRIEF:
                            return "debrief_complete"
                        st.completed_interviewer_turns += 1
                        st.pending_stage = STAGE_PLAN.get(st.completed_interviewer_turns)
            # Switch only between turns, so nobody is cut off. If Gemini closes first, run_live() resumes.
            mid_turn = st.interviewer_spoke_in_current_turn or st.candidate_spoke_in_current_turn
            if going_away and st.resume_handle and not mid_turn:
                return "reconnect"


def continue_directive(st: InterviewState) -> str:
    """Catch a new Gemini session up when the old one was lost before it could be resumed."""
    lines = "\n".join(f"{t['role'].upper()}: {t['text'].strip()}" for t in st.transcript)
    return (
        f"CONTROL: The connection dropped during the {st.current_stage.value} stage. Transcript so far:\n{lines}\n"
        "Do not greet the candidate again. If they had answered your last question, reply to that answer. "
        "Otherwise say the connection dropped for a moment and repeat your last question."
    )


async def run_live(ws: WebSocket, outbox: Outbox, st: InterviewState) -> str:
    """Keep the interview going across dropped or expired Gemini connections."""
    def progress() -> tuple:
        return st.resume_handle, sum(len(t["text"]) for t in st.transcript)

    await_live_status = True
    silent_drops = 0
    while True:
        before = progress()
        try:
            async with open_live_session(st) as session:
                if await_live_status:
                    await_live_status = False
                    await safe_send(ws, {"type": "status", "status": "live"})
                    await safe_send(ws, st.snapshot())
                if not st.resume_handle:
                    directive = continue_directive(st) if st.transcript else st.opening_directive()
                    await session.send_realtime_input(text=directive)
                elif st.redirect:
                    await session.send_realtime_input(text=st.redirect)
                st.redirect = ""
                sender = asyncio.create_task(outbox.send_to(session))
                try:
                    outcome = await pump_gemini_to_client(ws, session, st)
                finally:
                    sender.cancel()
                    await asyncio.gather(sender, return_exceptions=True)
            if outcome != "reconnect":
                return outcome
            log.info("Moving the interview to a new Gemini connection")
        except Exception as exc:
            silent_drops = silent_drops + 1 if progress() == before else 1
            if silent_drops >= LIVE_MAX_SILENT_DROPS:
                raise
            log.warning("Gemini connection dropped, resuming: %s", describe_error(exc))
            if st.interviewer_spoke_in_current_turn:
                st.end_turn()
                await safe_send(ws, {"type": "interrupt"})


@app.websocket("/ws/interview/{session_id}")
async def interview_ws(ws: WebSocket, session_id: str) -> None:
    await ws.accept()
    st = SESSIONS.get(session_id)
    if not st:
        await safe_send(ws, {"type": "error", "message": "Unknown session."})
        await ws.close()
        return
    if not GEMINI_API_KEY:
        await safe_send(ws, {"type": "error", "message": "API key missing."})
        await ws.close()
        return

    st.connected = True
    outbox = Outbox()
    tasks = [
        asyncio.create_task(pump_client_to_gemini(ws, outbox, st)),
        asyncio.create_task(run_live(ws, outbox, st)),
    ]
    try:
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        outcomes = [task.result() for task in done]
        if "debrief_complete" in outcomes:
            st.end_requested = True
            await safe_send(ws, {"type": "debrief_complete"})
    except Exception as exc:
        log.exception("Live session error")
        if not st.end_requested:
            await safe_send(ws, {"type": "error", "message": describe_error(exc)})
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        st.connected = False
        if st.transcript and not st.finalized:
            drain = asyncio.create_task(discard_client_messages(ws))
            await finalize(ws, st)
            drain.cancel()
            await asyncio.gather(drain, return_exceptions=True)
        try:
            await ws.close()
        except Exception:
            pass
