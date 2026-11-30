import { useQuery } from '@tanstack/react-query'
import { learn } from '../../api/endpoints'
import { sceneForSection, type SceneKind } from '../../ui/scenes'

/** Which illustrated environment belongs to a section (decoration only). Uses the same cached course tree as the map. */
export function useSectionScene(sectionId: string | undefined): { kind: SceneKind; slug: string | null } {
  const courses = useQuery({ queryKey: ['courses'], queryFn: learn.courses, staleTime: 60_000 })
  const courseId = courses.data?.[0]?.id
  const course = useQuery({ queryKey: ['course', courseId], queryFn: () => learn.course(courseId as string), enabled: !!courseId, staleTime: 60_000 })
  const slug = course.data?.sections.find((s) => s.id === sectionId)?.slug ?? null
  return { kind: slug ? sceneForSection(slug) : 'portal', slug }
}
