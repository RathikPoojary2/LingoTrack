import { useMemo } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { admin } from '../../api/endpoints'
import type { AdminCourse, AdminCourseTree, AdminLanguage, AdminUnit } from '../../api/types'

export interface LanguageStatus {
  language: AdminLanguage
  courses: AdminCourse[]
  trees: AdminCourseTree[]
  unitsTotal: number
  unitsPublished: number
  questionsTotal: number
  questionsPublished: number
  vocabulary: number
  /** none: a learning language with no course; draft: courses exist but none is published; partial: published with draft units or questions; complete */
  state: 'not-learning' | 'none' | 'draft' | 'partial' | 'complete'
}

/**
 * Everything the portal needs to describe languages and course content, from the existing admin endpoints only
 * (languages, courses, one course tree per course). Nothing is invented: a count is the sum of what the server returned.
 */
export function useCatalog() {
  const languages = useQuery({ queryKey: ['admin', 'languages'], queryFn: admin.languages })
  const courses = useQuery({ queryKey: ['admin', 'courses'], queryFn: admin.courses })
  const treeQueries = useQueries({
    queries: (courses.data ?? []).map((c) => ({ queryKey: ['admin', 'course', c.id], queryFn: () => admin.courseTree(c.id) })),
  })
  const loadingTrees = treeQueries.some((q) => q.isPending)
  const trees = useMemo(() => treeQueries.map((q) => q.data).filter((t): t is AdminCourseTree => !!t), [treeQueries])

  const status = useMemo<LanguageStatus[]>(() => {
    return (languages.data ?? []).map((language) => {
      const lc = (courses.data ?? []).filter((c) => c.language_code === language.code)
      const lt = trees.filter((t) => t.language_code === language.code)
      const units: AdminUnit[] = lt.flatMap((t) => t.sections.flatMap((s) => s.units))
      const unitsTotal = units.length
      const unitsPublished = units.filter((u) => u.is_published).length
      const questionsTotal = units.reduce((a, u) => a + u.questions_total, 0)
      const questionsPublished = units.reduce((a, u) => a + u.questions_published, 0)
      const vocabulary = units.reduce((a, u) => a + u.vocabulary_count, 0)
      let state: LanguageStatus['state']
      if (!language.is_learning_language) state = 'not-learning'
      else if (lc.length === 0) state = 'none'
      else if (!lc.some((c) => c.is_published)) state = 'draft'
      else state = unitsPublished === unitsTotal && questionsPublished === questionsTotal && unitsTotal > 0 ? 'complete' : 'partial'
      return { language, courses: lc, trees: lt, unitsTotal, unitsPublished, questionsTotal, questionsPublished, vocabulary, state }
    })
  }, [languages.data, courses.data, trees])

  return { languages, courses, trees, status, loadingTrees, isError: languages.isError || courses.isError, error: languages.error ?? courses.error }
}

export const STATE_LABEL: Record<LanguageStatus['state'], string> = {
  'not-learning': 'Interface only',
  none: 'No course yet',
  draft: 'Course in draft',
  partial: 'Partly published',
  complete: 'Fully published',
}
