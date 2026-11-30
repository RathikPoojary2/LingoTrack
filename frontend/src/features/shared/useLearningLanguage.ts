import { useQuery } from '@tanstack/react-query'
import { settings } from '../../api/endpoints'

/** The learner's learning-language code (for text-to-speech and the lang attribute). Falls back to German, the MVP course. */
export function useLearningLanguage(): string {
  const q = useQuery({ queryKey: ['settings'], queryFn: settings.get, staleTime: 60_000 })
  return q.data?.learning_language.code ?? 'de'
}
