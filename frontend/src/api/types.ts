// Types mirror the backend's OpenAPI schemas (backend/app/schemas). The backend is the source of truth.

export type Level = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2'
export const LEVELS: Level[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']

export interface UserProfile {
  id: string
  name: string
  email: string
  picture_url: string | null
  role: string
  onboarding_completed: boolean
  created_at: string
  last_active_at: string
}

export interface NativeAuthResponse {
  access_token: string
  token_type: 'bearer'
  expires_in: number
  refresh_token?: string
  refresh_expires_in?: number
  user: UserProfile
}

export interface LanguageBrief {
  code: string
  name: string
  native_name: string
}

export interface LanguageOut extends LanguageBrief {
  flag: string | null
  interface_sentence: string | null
  is_interface_language: boolean
  is_learning_language: boolean
  locale?: string | null
  text_direction?: 'ltr' | 'rtl'
  /** "available" = lessons exist; "coming_soon" = planned but no course yet (cannot be chosen) */
  learning_status?: 'available' | 'coming_soon' | 'not_offered'
  /** "documented" = Google lists the language for voice chat; LingoTrack has not audio-tested it */
  speaking_status?: 'documented' | 'unsupported'
}

export interface LearningSettings {
  interface_language: LanguageBrief
  learning_language: LanguageBrief
  level: Level
  created_at: string
  updated_at: string
}

export interface OnboardingStatus {
  onboarding_completed: boolean
  settings: LearningSettings | null
  recommended_level?: Level
}

export type UnitStatus = 'locked' | 'available' | 'in_progress' | 'completed'

export interface UnitSummary {
  id: string
  slug: string
  title: string
  goal: string | null
  illustration_ref: string | null
  sort_order: number
  is_locked: boolean
  status: UnitStatus
}

export interface SectionOut {
  id: string
  course_id: string
  slug: string
  title: string
  goal: string | null
  sort_order: number
  units: UnitSummary[]
}

export interface CourseOut {
  id: string
  slug: string
  title: string
  description: string | null
  level: string
  language: LanguageBrief
}

export interface CourseDetail extends CourseOut {
  sections: SectionOut[]
}

export interface VocabularyOut {
  id: string
  word: string
  pronunciation: string | null
  image_ref: string | null
  audio_ref: string | null
  meaning: string | null
  meaning_language: string | null
  is_fallback: boolean
}

export interface SentenceOut {
  id: string
  text: string
  audio_ref: string | null
  translation: string | null
  translation_language: string | null
  is_fallback: boolean
}

export interface UnitDetail {
  id: string
  slug: string
  title: string
  goal: string | null
  illustration_ref: string | null
  sort_order: number
  is_locked: boolean
  status: UnitStatus
  section_id: string
  intro: string | null
  pass_threshold_percent: number
  challenge_question_count: number
  vocabulary: VocabularyOut[]
  sentences: SentenceOut[]
}

export type QuestionType =
  | 'multiple_choice'
  | 'image_selection'
  | 'listening'
  | 'drag_drop'
  | 'sentence_ordering'
  | 'fill_blank'
  | 'matching'

export interface OptionOut {
  id: string
  text: string
  image_ref: string | null
  audio_ref: string | null
  side: 'left' | 'right' | null
}

export interface QuestionOut {
  id: string
  type: QuestionType
  prompt: string
  hint: string | null
  prompt_image_ref: string | null
  prompt_audio_ref: string | null
  difficulty: number
  is_challenge: boolean
  text_language_code: string
  is_fallback: boolean
  options: OptionOut[]
}

export interface MatchPair {
  left_id: string
  right_id: string
}

/** Exactly one field is set, matching the question type. */
export interface AnswerPayload {
  option_id?: string | null
  option_ids?: string[] | null
  pairs?: MatchPair[] | null
}

export interface AnswerResult {
  result: 'correct' | 'incorrect'
  explanation: string | null
  xp_awarded: number
  attempt_number: number
}

export interface QuestionResult {
  question_id: string
  result: 'correct' | 'incorrect'
  explanation: string | null
}

export interface NextUnit {
  id: string
  title: string
}

export interface ChallengeResult {
  attempt_number: number
  correct_count: number
  total_count: number
  percent: number
  passed: boolean
  pass_threshold_percent: number
  xp_awarded: number
  next_unit: NextUnit | null
  results: QuestionResult[] | null
}

export interface LastScore {
  correct: number
  total: number
  percent: number
}

export interface UnitProgressItem {
  unit_id: string
  slug: string
  title: string
  section_id: string
  section_title: string
  status: UnitStatus
  is_locked: boolean
  passed: boolean
  attempts_count: number
  last_score: LastScore | null
  challenge_question_count: number
}

export interface CourseProgress {
  course_id: string
  title: string
  level: string
  units_total: number
  units_completed: number
  percent_complete: number
  units: UnitProgressItem[]
}

export interface ProgressOut {
  courses: CourseProgress[]
}

export type CheckpointStage = 'intro' | 'vocab' | 'speak' | 'sentences' | 'practice' | 'challenge'

export interface CheckpointPracticeSummary {
  total: number
  correct: number
  xp: number
}

export interface CheckpointPracticeIn {
  index: number
  xp: number
  correct_ids: string[]
  eliminated_by_question: Record<string, string[]>
  last_submission_id: string | null
}

export interface CheckpointChallengeIn {
  started: boolean
  index: number
  answers: Record<string, AnswerPayload>
}

export interface LessonCheckpointPayload {
  step: CheckpointStage
  vocab_index: number
  speak_started: boolean
  speak_index: number
  practice: CheckpointPracticeIn | null
  practice_summary: CheckpointPracticeSummary | null
  challenge: CheckpointChallengeIn | null
}

export interface CheckpointSaveRequest {
  base_version: number
  checkpoint: LessonCheckpointPayload
}

export interface CheckpointPracticeFeedbackOut {
  question_id: string
  submission_id: string
  answer: AnswerPayload
  result: AnswerResult
}

export interface CheckpointPracticeOut {
  index: number
  xp: number
  correct_ids: string[]
  eliminated_by_question: Record<string, string[]>
  feedback: CheckpointPracticeFeedbackOut | null
}

export interface CheckpointChallengeOut {
  started: boolean
  index: number
  answers: Record<string, AnswerPayload>
}

export interface LessonCheckpointOut {
  step: CheckpointStage
  vocab_index: number
  speak_started: boolean
  speak_index: number
  practice: CheckpointPracticeOut | null
  practice_summary: CheckpointPracticeSummary | null
  challenge: CheckpointChallengeOut | null
}

export interface CheckpointStateOut {
  unit_id: string
  course_id: string
  language_code: string
  version: number
  updated_at: string | null
  passed: boolean
  checkpoint: LessonCheckpointOut | null
}

export interface CheckpointSyncOut extends CheckpointStateOut {
  applied: boolean
  conflict: boolean
}

export type MasteryStatus = 'mastered' | 'learning' | 'needs_review'

export interface VocabularyHistoryItem {
  id: string
  word: string
  pronunciation: string | null
  audio_ref: string | null
  meaning: string | null
  meaning_language: string | null
  is_fallback: boolean
  status: MasteryStatus
  last_reviewed_at: string | null
}

export interface VocabularyPage {
  items: VocabularyHistoryItem[]
  total: number
  limit: number
  offset: number
}

export interface Streak {
  current: number
  longest: number
  active_today: boolean
  last_active_date: string | null
}

export interface DashboardOut {
  as_of_date: string
  welcome: {
    name: string
    picture_url: string | null
    interface_language: LanguageBrief
    learning_language: LanguageBrief
    level: Level
  }
  stats: {
    xp_total: number
    streak: Streak
    daily_goal: { target_xp: number; earned_today_xp: number; met: boolean }
    course_progress: { units_completed: number; units_total: number; percent: number }
  }
  continue_learning: {
    unit_id: string
    unit_title: string
    section_title: string
    status: string
    section_units_completed: number
    section_units_total: number
    section_percent: number
  } | null
  path_preview: { unit_id: string; title: string; section_title: string; status: string; is_locked: boolean }[]
  revision: { due_count: number; needs_review_count: number }
  achievements: {
    earned_count: number
    total_count: number
    recent: { code: string; name: string; icon: string | null; earned_at: string }[]
    next: { code: string; name: string; icon: string | null; current: number; threshold: number; percent: number } | null
  }
}

export interface RevisionOut {
  summary: { needs_review: number; learning: number; mastered: number; total_words: number; due_count: number }
  words: { id: string; word: string; status: MasteryStatus; last_reviewed_at: string | null }[]
  questions: QuestionOut[]
}

export type PracticeCategoryKey = 'mixed' | 'vocabulary' | 'translation' | 'grammar' | 'speaking'

export interface PracticeCategory {
  key: PracticeCategoryKey
  available_count: number
  available?: boolean | null
  reason?: string | null
}

export interface PracticeIndex {
  categories: PracticeCategory[]
}

export interface PracticeSet {
  category: Exclude<PracticeCategoryKey, 'speaking'>
  available_count: number
  questions: QuestionOut[]
}

export interface TranslationsOut {
  language: string
  source_language?: 'en'
  version: string
  status: 'complete' | 'partial' | 'fallback'
  translations: Record<string, string>
  fallback_keys: string[]
}

export interface AchievementItem {
  code: string
  name: string
  description: string
  icon: string | null
  earned: boolean
  earned_at: string | null
  current: number
  threshold: number
  percent: number
}

export interface AchievementList {
  earned_count: number
  total_count: number
  achievements: AchievementItem[]
}

export interface SettingsOut {
  account: { name: string; email: string; picture_url: string | null }
  interface_language: LanguageBrief
  learning_language: LanguageBrief
  level: Level
  daily_goal_xp: number
  notifications_enabled: boolean
}

export interface ScenarioList {
  available: boolean
  scenarios: { id: string; title: string; description: string }[]
}

export interface SpeakingSessionOut {
  token: string
  websocket_url: string
  model: string
  setup_message: Record<string, unknown>
  scenario: { id: string; title: string; description: string }
  audio: { input: string; output: string }
  expires_at: string
  new_session_expires_at: string
  language?: SpeakingLanguage | null
  level?: Level | null
  start_cue?: string
  character?: SpeakingCharacter | null
  quest?: SpeakingQuest | null
}

export interface SpeakingCharacter {
  id: string
  name: string
  title: string
  description: string
  personality: string
  style: string
  topics: string[]
  scenarios: string[]
  min_level: Level
  max_level: Level
  voice: string
  avatar: string
}

export interface SpeakingQuest {
  id: string
  location_id: string
  title: string
  description: string
  level: Level
  character_id: string
  scenario: string
  objectives: string[]
  completion: string
  vocabulary_topics: string[]
  hints: string[]
  reward: { xp: number; awarded: boolean }
  min_learner_turns: number
}

export interface SpeakingLocation {
  id: string
  name: string
  tagline: string
  description: string
  level_from: Level
  level_to: Level
  order: number
  recommended: boolean
  quests: SpeakingQuest[]
}

export interface SpeakingAdventure {
  learner_level: Level
  recommended_location: string
  locations: SpeakingLocation[]
  characters: SpeakingCharacter[]
  default_character: string
  progress_tracking: boolean
}

export interface SpeakingCapabilities {
  status: 'documented' | 'unsupported'
  input_recognition: 'documented' | 'unsupported'
  audio_output: 'documented' | 'unsupported'
  text_transcript: 'documented' | 'unsupported'
  verified_by_lingotrack: boolean // true only after a real audio test; false for every language today
  note: string
}

export interface SpeakingLanguage {
  code: string
  name: string
  native_name: string
  flag: string | null
  script: string | null
  text_direction?: 'ltr' | 'rtl'
  supported: boolean
  is_saved_learning_language: boolean
  is_interface_language: boolean
  capabilities: SpeakingCapabilities
}

export interface SpeakingOptions {
  available: boolean
  languages: SpeakingLanguage[]
  scenarios: { id: string; title: string; description: string }[]
  levels: Level[]
  defaults: { language: string; level: Level; scenario: string }
  fallback_language: string
  provider_doc_url: string
  language_is_chosen_by_instruction: boolean
}

export interface SpeakingTurn {
  speaker: 'learner' | 'tutor'
  text: string
}

export interface SpeakingFeedbackRequest {
  language: string
  level: Level
  scenario: string
  duration_seconds: number
  turns: SpeakingTurn[]
  character?: string
  quest?: string
}

/** One short exercise built from the learner's own mistakes: say `target` out loud. */
export interface SpeakingPracticeItem {
  kind: 'say'
  prompt: string
  target: string
  hint: string
}

export type ReviewAgentName = 'analyst' | 'quest' | 'practice' | 'coach'
export interface ReviewAgentEvent {
  agent: ReviewAgentName
  status: 'done' | 'failed' | 'skipped'
  note: string
  data: Record<string, unknown> | null
}

export interface SpeakingNextActivity {
  kind: 'quest' | 'retry-quest' | 'free' | 'practice'
  quest_id: string | null
}

export type SpeakingJournalStatus = 'pending' | 'processing' | 'completed' | 'failed'

export interface SpeakingJournalAgentStates {
  planned: ReviewAgentName[]
  state: Partial<Record<ReviewAgentName, 'working' | 'done' | 'skipped' | 'failed'>>
  parts: Record<string, unknown>
  next_activity: SpeakingNextActivity | null
}

export interface SpeakingJournalCreateRequest {
  client_session_id: string
  language: string
  level: Level
  scenario: string
  duration_seconds: number
  turns: SpeakingTurn[]
  character?: string
  quest?: string
  finished_at?: string
}

export interface SpeakingJournalEntry {
  id: string
  client_session_id: string
  language_code: string
  language_name: string
  level: Level
  scenario: string
  mode: 'free' | 'quest'
  character_id: string | null
  quest_id: string | null
  duration_seconds: number
  learner_turns: number
  turns: SpeakingTurn[]
  status: SpeakingJournalStatus
  agent_states: SpeakingJournalAgentStates | null
  feedback: SpeakingFeedback | null
  error_message: string | null
  finished_at: string
  created_at: string
  updated_at: string
}

export interface SpeakingJournalListOut {
  items: SpeakingJournalEntry[]
  total: number
}

export interface SpeakingFeedback {
  available: boolean
  learner_turns: number
  duration_seconds: number
  summary: {
    useful_phrases: { text: string; meaning: string }[]
    corrections: { original: string; better: string; explanation: string; category?: string; example?: string }[]
    improved_sentences: string[]
    next_practice: string
    vocabulary_used?: string[]
    new_vocabulary?: { text: string; meaning: string }[]
    fluency?: string
    comprehension?: string
    objectives?: { text: string; met: boolean; evidence: string }[]
    quest_completed?: boolean | null
    focus_areas?: { category: string; count: number }[]
    practice?: SpeakingPracticeItem[]
  } | null
  next_activity?: SpeakingNextActivity | null
  pronunciation: null // never scored: it cannot be assessed reliably from this pipeline
  note: string
}

// ---- admin ----
export interface AdminUserItem {
  id: string
  name: string
  email: string
  role: string
  status: string
  onboarding_completed: boolean
  interface_language: LanguageBrief | null
  learning_language: LanguageBrief | null
  level: string | null
  xp_total: number
  current_streak: number
  longest_streak: number
  units_completed: number
  created_at: string
  last_active_at: string
}

export interface AdminUserDetail extends AdminUserItem {
  daily_goal_xp: number | null
  words_encountered: number
  words_mastered: number
  answers_total: number
  achievements_earned: number
  course_progress: { units_completed: number; units_total: number; percent: number } | null
}

export interface Page<T> {
  items: T[]
  total: number
  limit: number
  offset: number
}

export interface AdminLanguage extends LanguageOut {
  is_active: boolean
  sort_order: number
  interface_users: number
  learning_users: number
}

export interface AdminCourse {
  id: string
  slug: string
  language_code: string
  level: string
  title: string
  description: string | null
  is_published: boolean
  sections_count: number
  units_count: number
  created_at: string
  updated_at: string
}

export interface AdminVocabulary {
  id: string
  unit_id: string
  word: string
  pronunciation: string | null
  image_ref: string | null
  audio_ref: string | null
  sort_order: number
  meanings: Record<string, string>
}

export interface AdminUnit {
  id: string
  section_id: string
  slug: string
  title: string
  goal: string | null
  intro: string | null
  illustration_ref: string | null
  sort_order: number
  pass_threshold_percent: number
  is_published: boolean
  vocabulary_count: number
  sentences_count: number
  questions_total: number
  questions_published: number
}

export interface AdminSection {
  id: string
  course_id: string
  slug: string
  title: string
  goal: string | null
  sort_order: number
  is_published: boolean
  units: AdminUnit[]
}

export interface AdminCourseTree extends AdminCourse {
  sections: AdminSection[]
}

export interface AdminQuestion {
  id: string
  unit_id: string
  unit_slug: string
  type: QuestionType
  prompt: string
  hint: string | null
  explanation: string | null
  difficulty: number
  is_challenge: boolean
  is_published: boolean
  prompt_image_ref: string | null
  prompt_audio_ref: string | null
  text_language_code: string
  sort_order: number
  options: {
    id: string
    text: string
    is_correct: boolean
    correct_position: number | null
    side: string | null
    match_key: string | null
    image_ref: string | null
    audio_ref: string | null
  }[]
  vocabulary_ids: string[]
  answers_count: number
}

export interface DayCount {
  date: string
  count: number
}

export interface Overview {
  users_total: number
  learners: number
  admins: number
  disabled_users: number
  active_users_30d: number
  languages_active: number
  courses_total: number
  courses_published: number
  units_total: number
  units_published: number
  vocabulary_total: number
  questions_total: number
  questions_published: number
}

export interface Analytics {
  days: number
  from_date: string
  to_date: string
  new_users: DayCount[]
  active_users: DayCount[]
  active_summary: { daily: number; weekly: number; monthly: number }
  popular_learning_languages: { language_code: string; name: string; learners: number }[]
  unit_completion: { unit_id: string; title: string; course_slug: string; started: number; passed: number; completion_rate_percent: number }[]
  course_completion: { course_id: string; title: string; learners_started: number; learners_completed: number; completion_rate_percent: number }[]
  practice: { answers_total: number; correct_answers: number; accuracy_percent: number; learners: number; answers_per_day: DayCount[] }
  exercise_performance: { type: string; answers: number; correct: number; accuracy_percent: number }[]
  hardest_questions: { question_id: string; type: string; prompt: string; answers: number; accuracy_percent: number }[]
}

/* ---------- Email automation (mirrors backend/app/schemas/email.py) ---------- */
export interface EmailPreferences {
  achievements: boolean
  reminders: boolean
  decided: boolean // the learner has changed a setting (learning emails are on by default)
  unsubscribed: boolean
  notifications_enabled: boolean
}

export interface AdminEmailTemplate {
  name: string
  event_type: string
  category: string
  active: boolean
}

export interface AdminEmailDelivery {
  id: string
  event_type: string
  template: string
  category: string
  user_id: string | null
  recipient: string
  status: string
  attempts: number
  subject: string | null
  last_error: string | null
  provider_message_id: string | null
  created_at: string
  updated_at: string
  accepted_at: string | null
  delivered_at: string | null
  next_attempt_at: string | null
}

export interface AdminEmailOverview {
  provider: {
    name: string
    configured: boolean
    sender: string | null
    webhook_secret_set: boolean
    confirms_delivery: boolean // false for SMTP: it can report "accepted" but never "delivered" or "bounced"
    app_base_url: string
  }
  totals: Record<string, number>
  total: number
  templates: AdminEmailTemplate[]
  recent: AdminEmailDelivery[]
  suppressed_addresses: number
}

export interface AdminEmailPage {
  items: AdminEmailDelivery[]
  total: number
}

export interface AdminEmailPreview {
  template: string
  sample: boolean
  subject: string
  html: string
  text: string
}

export type AssistantAction = 'explain' | 'translate' | 'grammar' | 'pronunciation' | 'examples' | 'ask'
export type AssistantPage = 'lesson' | 'vocabulary' | 'revision' | 'practice' | 'speaking' | 'history' | 'other'

export interface AssistantRequest {
  selected_text?: string // none = a plain chat message
  action: AssistantAction
  question?: string
  text_language?: string
  context?: { page: AssistantPage; title?: string; objective?: string; surrounding?: string }
  history?: { role: 'user' | 'assistant'; text: string }[]
}

export interface AssistantAnswer {
  action: AssistantAction
  answer: string
  text_language: string
  answer_language: string
  speak: { text: string; language: string } | null
}
