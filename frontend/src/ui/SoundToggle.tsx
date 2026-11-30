import { Volume2, VolumeX } from 'lucide-react'
import { useI18n } from '../i18n/i18n'
import { useSound } from '../sound/sound'

export function SoundToggle() {
  const { enabled, toggle } = useSound()
  const { t } = useI18n()
  return (
    <button
      type="button"
      className="icon-btn"
      aria-pressed={enabled}
      aria-label={enabled ? t('common.sound.on') : t('common.sound.off')}
      title={enabled ? t('common.sound.on') : t('common.sound.off')}
      onClick={toggle}
    >
      {enabled ? <Volume2 size={22} aria-hidden /> : <VolumeX size={22} aria-hidden />}
    </button>
  )
}
