import { ART_ASPECT, artUrl, useArt } from './characterArt'
import { CharacterAvatar, type AvatarState } from './CharacterAvatar'

/**
 * A character's picture: the generated 3D image when its file exists, otherwise the temporary portrait. The picture reacts only to REAL session
 * state passed in by the caller. A still image cannot move its mouth, so for `speaking` it gets a glowing frame that pulses only while the tutor's
 * audio is actually playing; `listening` lights a teal ring, `thinking` shows three dots, `disconnected` greys it out.
 */
export function CharacterPortrait({
  avatar, state = 'idle', size = 180, label, bare = false, fill = false,
}: {
  avatar: string
  state?: AvatarState
  /** The width in pixels; the height follows the portrait ratio of the images. */
  size?: number
  label?: string
  /** Fills its container's width with no frame, so neighbouring portraits can blend into one scene. */
  bare?: boolean
  /** Covers its whole container (which must be positioned), cropping to the face area. */
  fill?: boolean
}) {
  const art = useArt(avatar)
  const url = artUrl(avatar)
  if (art !== 'ready' || !url) return <CharacterAvatar avatar={avatar} state={state} size={size} label={label} />
  return (
    <span
      className={`cp cp-${state} ${bare ? 'cp-bare' : ''} ${fill ? 'cp-fill' : ''}`}
      style={fill ? undefined : bare ? { aspectRatio: `${1 / ART_ASPECT}` } : { width: size, height: Math.round(size * ART_ASPECT) }}
      data-art="image" data-state={state} data-avatar={avatar}
    >
      <img src={url} alt={label ?? ''} aria-hidden={label ? undefined : true} width={size} height={Math.round(size * ART_ASPECT)} decoding="async" draggable={false} />
      <span className="cp-dots" aria-hidden><i /><i /><i /></span>
    </span>
  )
}
