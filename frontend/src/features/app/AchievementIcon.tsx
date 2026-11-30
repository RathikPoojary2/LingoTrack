import {
  Award, BookOpen, CalendarCheck, Crown, Flag, Flame, Library, Map as MapIcon, Rocket, Sprout, Star, Target, Trophy,
  type LucideIcon,
} from 'lucide-react'

const ICONS: Record<string, LucideIcon> = {
  sprout: Sprout, flame: Flame, target: Target, star: Star, rocket: Rocket, flag: Flag, map: MapIcon,
  fire: Flame, calendar: CalendarCheck, book: BookOpen, library: Library, crown: Crown, trophy: Trophy,
}

/** Maps the backend's icon name to an SVG icon. Unknown names fall back to a generic award. */
export function AchievementIcon({ name, earned, size = 26 }: { name: string | null; earned: boolean; size?: number }) {
  const Icon = (name && ICONS[name]) || Award
  return (
    <span className={`ach-icon ${earned ? 'is-earned' : 'is-locked'}`} aria-hidden>
      <Icon size={size} />
    </span>
  )
}
