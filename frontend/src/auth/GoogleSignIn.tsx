import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { getGoogleClientId, isNativePlatform } from '../config'
import { useI18n } from '../i18n/i18n'
import { useAuth } from './auth'
import { NativeSignInCancelledError } from './nativeSession'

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

function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden focusable="false">
      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
      <path fill="#34A853" d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.08.73-2.46 1.16-4.22 1.16-3.24 0-5.99-2.19-6.97-5.14H1.02v3.14C3.03 21.14 7.21 24 12 24Z" />
      <path fill="#FBBC05" d="M5.03 14.01c-.25-.73-.39-1.51-.39-2.31s.14-1.58.39-2.31V6.25H1.02C.37 7.55 0 9.01 0 11.7s.37 4.15 1.02 5.45l4.01-3.14Z" />
      <path fill="#EA4335" d="M12 4.75c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.03 2.86 1.02 7.05l4.01 3.14C6.01 6.94 8.76 4.75 12 4.75Z" />
    </svg>
  )
}

function NativeGoogleSignIn({ onDone }: { onDone?: () => void }) {
  const { signInNative } = useAuth()
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clientId = getGoogleClientId()

  const handlePress = async () => {
    if (!clientId) {
      setError(t('login.noClient'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      await signInNative()
      onDone?.()
    } catch (err) {
      if (err instanceof NativeSignInCancelledError) {
        return
      }
      if (err instanceof ApiError && err.status === 403) setError(t('login.disabled'))
      else if (err instanceof ApiError && err.status === 401) setError(t('login.unverified'))
      else setError(err instanceof ApiError ? err.message : t('login.failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="google-signin native-google-signin">
      <button
        type="button"
        className="btn native-google-btn"
        onClick={() => void handlePress()}
        disabled={busy}
        aria-busy={busy}
      >
        <GoogleMark />
        <span>{busy ? t('login.signingIn') : t('login.continueGoogle')}</span>
      </button>
      {!clientId && !error && (
        <div className="notice notice-error" role="alert">
          <span>{t('login.noClient')}</span>
        </div>
      )}
      {error && (
        <div className="notice notice-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-sm btn-soft" onClick={() => { setError(null); void handlePress() }}>
            {t('common.retry')}
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * "Continue with Google". On Android native, triggers Credential Manager / native account selection and swaps the
 * returned Google ID token at `/auth/google/native`. On web, renders Google Identity Services' own button cleanly.
 */
export function GoogleSignIn({ onDone, width = 300 }: { onDone?: () => void; width?: number }) {
  const native = isNativePlatform()
  if (native) return <NativeGoogleSignIn onDone={onDone} />
  return <WebGoogleSignIn onDone={onDone} width={width} />
}

function WebGoogleSignIn({ onDone, width = 300 }: { onDone?: () => void; width?: number }) {
  const holder = useRef<HTMLDivElement>(null)
  const { signIn } = useAuth()
  const { t } = useI18n()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const clientId = getGoogleClientId()
    if (!clientId) {
      setError(t('login.noClient'))
      return
    }
    let cancelled = false
    loadGoogleScript()
      .then(() => {
        if (cancelled || !holder.current || !window.google) return
        window.google.accounts.id.initialize({
          client_id: clientId,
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
