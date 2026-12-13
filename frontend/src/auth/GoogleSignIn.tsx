import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { GOOGLE_CLIENT_ID } from '../config'
import { useI18n } from '../i18n/i18n'
import { useAuth } from './auth'

interface GoogleId {
  initialize: (config: { client_id: string; callback: (res: { credential?: string }) => void; ux_mode?: string }) => void
  renderButton: (el: HTMLElement, options: Record<string, unknown>) => void
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } }
  }
}

const SCRIPT_SRC = 'https://accounts.google.com/gsi/client'
let scriptPromise: Promise<void> | null = null

function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve()
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const el = document.createElement('script')
    el.src = SCRIPT_SRC
    el.async = true
    el.defer = true
    el.onload = () => resolve()
    el.onerror = () => {
      scriptPromise = null
      reject(new Error('Google sign-in could not be loaded'))
    }
    document.head.appendChild(el)
  })
  return scriptPromise
}

/**
 * "Continue with Google". Google's own button produces an ID token; the backend verifies it server-side and sets the
 * HttpOnly session cookie. The frontend never sees a password, a session token or a Google secret.
 */
export function GoogleSignIn({ onDone, width = 300 }: { onDone?: () => void; width?: number }) {
  const holder = useRef<HTMLDivElement>(null)
  const { signIn } = useAuth()
  const { t } = useI18n()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) {
      setError(t('login.noClient'))
      return
    }
    let cancelled = false
    loadGoogleScript()
      .then(() => {
        if (cancelled || !holder.current || !window.google) return
        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: async (res) => {
            if (!res.credential) {
              setError(t('login.unverified'))
              return
            }
            setBusy(true)
            setError(null)
            try {
              await signIn(res.credential)
              onDone?.()
            } catch (err) {
              if (err instanceof ApiError && err.status === 403) setError(t('login.disabled'))
              else if (err instanceof ApiError && err.status === 401) setError(t('login.unverified'))
              else setError(err instanceof ApiError ? err.message : t('login.failed'))
            } finally {
              setBusy(false)
            }
          },
        })
        const available = holder.current.parentElement?.clientWidth ?? (window.innerWidth - 64)
        const buttonWidth = Math.max(200, Math.min(width, available || width))
        window.google.accounts.id.renderButton(holder.current, {
          theme: 'outline',
          size: 'large',
          shape: 'pill',
          text: 'continue_with',
          logo_alignment: 'left',
          width: buttonWidth,
        })
        setReady(true)
      })
      .catch(() => {
        if (!cancelled) setError(t('login.noScript'))
      })
    return () => {
      cancelled = true
    }
  }, [signIn, onDone, width, attempt, t])

  return (
    <div className="google-signin">
      <div ref={holder} className="google-signin-btn" style={{ minHeight: 44 }} aria-busy={busy} />
      {!ready && !error && <p className="muted small" role="status">{t('login.loading')}</p>}
      {busy && <p className="muted small" role="status">{t('login.signingIn')}</p>}
      {error && (
        <div className="notice notice-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-sm btn-soft" onClick={() => { setError(null); setAttempt((n) => n + 1) }}>
            {t('common.retry')}
          </button>
        </div>
      )}
    </div>
  )
}
