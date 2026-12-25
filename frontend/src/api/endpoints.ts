import { request, requestEventStream } from './client'
import type * as T from './types'

export const auth = {
  me: () => request<T.UserProfile>('/auth/me', { quiet401: true }),
  google: (credential: string) =>
    request<T.UserProfile>('/auth/google', { method: 'POST', body: { credential }, quiet401: true, skipAuthRefresh: true }),
  googleNative: (credential: string) =>
    request<T.NativeAuthResponse>('/auth/google/native', { method: 'POST', body: { credential }, quiet401: true, skipAuthRefresh: true }),
  refreshNative: (refresh_token: string) =>
    request<T.NativeAuthResponse>('/auth/native/refresh', { method: 'POST', body: { refresh_token }, quiet401: true, skipAuthRefresh: true }),
  logout: (refresh_token?: string | null) =>
    request<void>('/auth/logout', {
      method: 'POST',
      ...(refresh_token ? { body: { refresh_token } } : {}),
      quiet401: true,
      skipAuthRefresh: true,
    }),
}

export const languages = { list: () => request<T.LanguageOut[]>('/languages') }

export const onboarding = {
  status: () => request<T.OnboardingStatus>('/onboarding'),
  complete: (body: { interface_language: string; learning_language: string; level?: T.Level }) =>
    request<T.LearningSettings>('/onboarding', { method: 'POST', body }),
  changeLanguages: (body: { interface_language: string; learning_language: string; level?: T.Level | null }) =>
    request<T.LearningSettings>('/onboarding/languages', { method: 'PUT', body }),
}

export const learn = {
  courses: () => request<T.CourseOut[]>('/courses'),
  course: (id: string) => request<T.CourseDetail>(`/courses/${id}`),
  unit: (id: string) => request<T.UnitDetail>(`/units/${id}`),
  questions: (unitId: string, challenge?: boolean) =>
    request<T.QuestionOut[]>(`/units/${unitId}/questions`, { query: { challenge } }),
  start: (unitId: string) => request<T.UnitProgressItem>(`/units/${unitId}/start`, { method: 'POST' }),
  complete: (unitId: string) => request<T.UnitProgressItem>(`/units/${unitId}/complete`, { method: 'POST' }),
  answer: (questionId: string, submissionId: string, answer: T.AnswerPayload) =>
    request<T.AnswerResult>(`/questions/${questionId}/answer`, {
      method: 'POST',
      body: { submission_id: submissionId, answer },
    }),
  challenge: (unitId: string, attemptId: string, answers: { question_id: string; answer: T.AnswerPayload }[]) =>
    request<T.ChallengeResult>(`/units/${unitId}/challenge`, {
      method: 'POST',
      body: { attempt_id: attemptId, answers },
    }),
  getCheckpoint: (unitId: string) => request<T.CheckpointStateOut>(`/units/${unitId}/checkpoint`),
  saveCheckpoint: (unitId: string, body: T.CheckpointSaveRequest) =>
    request<T.CheckpointSyncOut>(`/units/${unitId}/checkpoint`, { method: 'PUT', body }),
  resetCheckpoint: (unitId: string, baseVersion: number) =>
    request<T.CheckpointSyncOut>(`/units/${unitId}/checkpoint`, {
      method: 'DELETE',
      query: { base_version: baseVersion },
    }),
  progress: (courseId?: string) => request<T.ProgressOut>('/progress', { query: { course_id: courseId } }),
}

export const vocabulary = {
  list: (q: { q?: string; status?: T.MasteryStatus; limit?: number; offset?: number }) =>
    request<T.VocabularyPage>('/vocabulary', { query: q }),
}

export const dashboard = { get: () => request<T.DashboardOut>('/dashboard') }
export const revision = { get: () => request<T.RevisionOut>('/revision') }
export const practice = {
  index: () => request<T.PracticeIndex>('/practice'),
  set: (category: string, limit?: number) => request<T.PracticeSet>(`/practice/${category}`, { query: { limit } }),
}
export const translations = {
  get: (language: string, keys?: string[]) =>
    request<T.TranslationsOut>('/translations', { method: 'POST', body: { language, keys } }),
}
export const achievements = { list: () => request<T.AchievementList>('/achievements') }
export const settings = {
  get: () => request<T.SettingsOut>('/settings'),
  update: (body: { daily_goal_xp?: number; notifications_enabled?: boolean }) =>
    request<T.SettingsOut>('/settings/preferences', { method: 'PUT', body }),
}
export const speaking = {
  scenarios: () => request<T.ScenarioList>('/speaking/scenarios'),
  options: () => request<T.SpeakingOptions>('/speaking/options'),
  adventure: () => request<T.SpeakingAdventure>('/speaking/adventure'),
  session: (scenario: string, language?: string, level?: T.Level, extra: { character?: string; quest?: string } = {}) =>
    request<T.SpeakingSessionOut>('/speaking/session', {
      method: 'POST',
      body: { scenario, ...(language ? { language } : {}), ...(level ? { level } : {}), ...(extra.character ? { character: extra.character } : {}), ...(extra.quest ? { quest: extra.quest } : {}) },
    }),
  /** The review, run by a team of agents on the server and streamed as each one finishes (events: start, agent, complete). */
  reviewStream: (body: T.SpeakingFeedbackRequest, onEvent: (name: string, data: unknown) => void, signal?: AbortSignal) =>
    requestEventStream('/speaking/review', body, onEvent, signal),
  feedback: (body: T.SpeakingFeedbackRequest) => request<T.SpeakingFeedback>('/speaking/feedback', { method: 'POST', body }),
  createJournal: (body: T.SpeakingJournalCreateRequest) =>
    request<T.SpeakingJournalEntry>('/speaking/journal', { method: 'POST', body }),
  journalList: (q: { limit?: number; offset?: number } = {}) =>
    request<T.SpeakingJournalListOut>('/speaking/journal', { query: q }),
  journalEntry: (id: string) => request<T.SpeakingJournalEntry>(`/speaking/journal/${id}`),
  retryJournal: (id: string) =>
    request<T.SpeakingJournalEntry>(`/speaking/journal/${id}/retry`, { method: 'POST' }),
}

export const assistant = {
  ask: (body: T.AssistantRequest, signal?: AbortSignal) => request<T.AssistantAnswer>('/assistant/ask', { method: 'POST', body, signal }),
}

export const emailPrefs = {
  get: () => request<T.EmailPreferences>('/settings/email-preferences'),
  update: (body: { achievements?: boolean; reminders?: boolean }) =>
    request<T.EmailPreferences>('/settings/email-preferences', { method: 'PUT', body }),
  unsubscribe: (token: string) =>
    request<{ unsubscribed: boolean }>('/email/unsubscribe', { method: 'POST', body: { token }, quiet401: true }),
}

export const admin = {
  emailOverview: () => request<T.AdminEmailOverview>('/admin/email/overview'),
  emailDeliveries: (q: { status?: string; limit?: number; offset?: number }) =>
    request<T.AdminEmailPage>('/admin/email/deliveries', { query: q }),
  emailRetry: (id: string) => request<T.AdminEmailDelivery>(`/admin/email/deliveries/${id}/retry`, { method: 'POST' }),
  emailPreview: (name: string) => request<T.AdminEmailPreview>(`/admin/email/templates/${name}/preview`),
  overview: () => request<T.Overview>('/admin/overview'),
  analytics: (days: number) => request<T.Analytics>('/admin/analytics', { query: { days } }),
  users: (q: { q?: string; status?: string; role?: string; limit?: number; offset?: number }) =>
    request<T.Page<T.AdminUserItem>>('/admin/users', { query: q }),
  user: (id: string) => request<T.AdminUserDetail>(`/admin/users/${id}`),
  setUserStatus: (id: string, status: 'active' | 'disabled') =>
    request<T.AdminUserDetail>(`/admin/users/${id}/status`, { method: 'PATCH', body: { status } }),
  languages: () => request<T.AdminLanguage[]>('/admin/languages'),
  updateLanguage: (code: string, body: Record<string, unknown>) =>
    request<T.AdminLanguage>(`/admin/languages/${code}`, { method: 'PATCH', body }),
  courses: () => request<T.AdminCourse[]>('/admin/courses'),
  courseTree: (id: string) => request<T.AdminCourseTree>(`/admin/courses/${id}`),
  updateCourse: (id: string, body: Record<string, unknown>) =>
    request<T.AdminCourse>(`/admin/courses/${id}`, { method: 'PUT', body }),
  updateUnit: (id: string, body: Record<string, unknown>) =>
    request<T.AdminUnit>(`/admin/units/${id}`, { method: 'PUT', body }),
  createSection: (courseId: string, body: Record<string, unknown>) =>
    request<T.AdminSection>(`/admin/courses/${courseId}/sections`, { method: 'POST', body }),
  createUnit: (sectionId: string, body: Record<string, unknown>) =>
    request<T.AdminUnit>(`/admin/sections/${sectionId}/units`, { method: 'POST', body }),
  vocabulary: (unitId: string) => request<T.AdminVocabulary[]>(`/admin/units/${unitId}/vocabulary`),
  createWord: (unitId: string, body: Record<string, unknown>) =>
    request<T.AdminVocabulary>(`/admin/units/${unitId}/vocabulary`, { method: 'POST', body }),
  questions: (q: {
    unit_id?: string
    type?: string
    is_published?: boolean
    is_challenge?: boolean
    q?: string
    limit?: number
    offset?: number
  }) => request<T.Page<T.AdminQuestion>>('/admin/questions', { query: q }),
  setQuestionPublished: (id: string, is_published: boolean) =>
    request<T.AdminQuestion>(`/admin/questions/${id}/publish`, { method: 'PATCH', body: { is_published } }),
}
