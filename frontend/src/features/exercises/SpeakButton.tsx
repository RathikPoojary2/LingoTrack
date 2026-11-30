import { Volume2 } from 'lucide-react'
import { useI18n } from '../../i18n/i18n'
import { mediaUrl, useSpeak } from './helpers'

/** Plays the clip when the content has an audio URL, otherwise reads the text with the device voice. */
export function SpeakButton({ text, lang, audioRef, label }: { text: string; lang: string; audioRef?: string | null; label?: string }) {
  const { supported, speak } = useSpeak()
  const { t } = useI18n()
  const url = mediaUrl(audioRef)
  if (!url && !supported) return null
  return (
    <button
      type="button"
      className="icon-btn speak-btn"
      aria-label={label ?? t('lesson.listen', { text })}
      title={url ? t('lesson.listen.title.audio') : t('lesson.listen.title.voice')}
      onClick={() => {
        if (url) void new Audio(url).play().catch(() => speak(text, lang))
        else speak(text, lang)
      }}
    >
      <Volume2 size={22} aria-hidden />
    </button>
  )
}
