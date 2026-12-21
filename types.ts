export type StageId =
  | 'WARMUP'
  | 'RESUME_DEEP_DIVE'
  | 'CORE_FUNDAMENTALS'
  | 'SCENARIO_TRADEOFFS'
  | 'DEBRIEF'
  | 'EARLY_TERMINATION';

export interface ProbeTarget { topic: string; claim: string; what_to_test: string }
export interface Project { name: string; claimed_architecture: string; key_metrics: string[] }
export interface Experience { role: string; company: string; duration: string; responsibilities: string[] }

export interface CandidateProfile {
  candidate_name: string;
  headline: string;
  warmup_highlight: string;
  skills: string[];
  projects: Project[];
  experience: Experience[];
  probe_targets: ProbeTarget[];
  fundamentals_topics: string[];
  scenario_seeds: string[];
}

export interface UploadResult {
  session_id: string;
  target_role: string;
  difficulty: string;
  profile: CandidateProfile;
}

export interface InterviewState {
  current_stage: StageId;
  current_topic: string;
  topics_covered: { stage: StageId; topic: string; quality: number; follow_ups: number; gap: string }[];
  follow_up_depth: number;
  max_follow_ups: number;
  running_scores: Record<string, number>;
  gaps: string[];
  consecutive_poor_answers?: number;
  credibility_flag?: boolean;
  ended_early?: boolean;
  early_termination_reason?: string;
  pace_mode?: 'standard' | 'accelerated' | 'terminated';
  elapsed_seconds: number;
  stage_elapsed_seconds: number;
  stage_budget_seconds: number;
}

export interface TranscriptEntry {
  id: string;
  role: 'interviewer' | 'candidate';
  text: string;
  source?: 'voice' | 'text';
  turn: number; // 0 is the greeting, then one per candidate answer and its reply
}

export interface DimensionScore { score: number; summary: string }
export interface QuestionReview {
  question: string;
  stage: string;
  score: number;
  candidate_answer_summary: string;
  did_well: string;
  what_was_missing: string;
  stronger_answer_example: string;
}
export interface Scorecard {
  overall_score: number;
  recommendation: 'Strong Hire' | 'Lean Hire' | 'Needs Prep' | 'No Hire — Ended Early';
  ended_early: boolean;
  early_termination_reason: string;
  headline_summary: string;
  technical_depth: DimensionScore;
  resume_authenticity: DimensionScore;
  communication_clarity: DimensionScore;
  tradeoff_reasoning: DimensionScore;
  strengths: string[];
  focus_areas: string[];
  unverified_resume_claims: string[];
  study_topics: string[];
  question_review: QuestionReview[];
}
