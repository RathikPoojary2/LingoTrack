import { useEffect, useState } from 'react'
import { achievements } from '../../api/endpoints'
import type { AchievementItem } from '../../api/types'

/**
 * Detects badges the SERVER has newly confirmed. The app remembers which badges were already earned (a baseline taken when the
 * learner enters the app) and, when a lesson or practice session ends, asks GET /achievements again: anything earned now that was
 * not in the baseline is new. The baseline moves forward on every check, so a badge is celebrated once, however many times the
 * results screen re-renders or a request is retried. Nothing here awards anything: it only reads.
 */
let owner: string | null = null
let baseline: Set<string> | null = null
let pending: Promise<void> | null = null

const earnedCodes = (items: AchievementItem[]) => new Set(items.filter((a) => a.earned).map((a) => a.code))

/** Take the baseline for this learner (idempotent). */
export function beginAchievementWatch(userId: string): Promise<void> {
  if (owner !== userId) {
    owner = userId
    baseline = null
    pending = null
  }
  if (baseline) return Promise.resolve()
  pending ??= achievements
    .list()
    .then((l) => { baseline ??= earnedCodes(l.achievements) })
    .catch(() => { pending = null }) // offline: the next check simply has no baseline and reports nothing
  return pending
}

/** Badges earned since the last check. Empty if the baseline could not be taken (never guesses). */
export async function collectNewAchievements(): Promise<AchievementItem[]> {
  if (pending) await pending
  try {
    const l = await achievements.list()
    const now = l.achievements.filter((a) => a.earned)
    if (!baseline) { baseline = earnedCodes(l.achievements); return [] }
    const fresh = now.filter((a) => !baseline!.has(a.code))
    for (const a of fresh) baseline.add(a.code)
    return fresh
  } catch {
    return []
  }
}

export function resetAchievementWatch() {
  owner = null
  baseline = null
  pending = null
}

/** Runs the check once when `ready` turns true (e.g. the results screen is showing) and returns the badges to celebrate. */
export function useNewAchievements(ready: boolean): { fresh: AchievementItem[]; dismiss: () => void } {
  const [fresh, setFresh] = useState<AchievementItem[]>([])
  useEffect(() => {
    if (!ready) return
    void collectNewAchievements().then((items) => { if (items.length) setFresh((cur) => [...cur, ...items.filter((i) => !cur.some((c) => c.code === i.code))]) })
  }, [ready])
  return { fresh, dismiss: () => setFresh([]) }
}
