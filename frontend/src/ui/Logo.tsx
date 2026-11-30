import { Link } from 'react-router-dom'
import { Mascot } from './Mascot'

export function Logo({ compact = false, to = '/' }: { compact?: boolean; to?: string }) {
  return (
    <Link to={to} className="logo" aria-label="LingoTrack">
      <Mascot size={compact ? 34 : 44} />
      <span>LingoTrack</span>
    </Link>
  )
}
