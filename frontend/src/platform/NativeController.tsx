import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { App as CapApp } from '@capacitor/app'
import { useAuth } from '../auth/auth'
import { useI18n } from '../i18n/i18n'
import { Mascot } from '../ui/Mascot'
import { useToast } from '../ui/primitives'
import {
  attachNativeAppListeners,
  AUTH_REVALIDATE_AFTER_MS,
  consumeTopOverlay,
  decideAndroidBack,
  formatRoute,
  isRootRoute,
  normalizePathname,
  openExternalUrl,
  registerBackOverlay,
  sanitizeBackStack,
  shouldInterceptExternalAnchor,
  shouldRefreshQueryOnResume,
  STALE_REFRESH_AFTER_MS,
  type ActiveSessionGuard,
  type AuthSnapshot,
  type RouteEntry,
} from './nativeLifecycle'

interface ConfirmModalState {
  title: string
  message: string
  confirmLabel: string
  cancelLabel: string
  tone: 'danger' | 'neutral'
  onConfirm: () => void
}

function isEditableElement(el: EventTarget | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

export function NativeController({ enabled }: { enabled: boolean }) {
  const { state, user, isAdmin, revalidate } = useAuth()
  const { t } = useI18n()
  const toast = useToast()
  const queryClient = useQueryClient()
  const location = useLocation()
  const navigate = useNavigate()
  const navigationType = useNavigationType()

  const [confirmModal, setConfirmModal] = useState<ConfirmModalState | null>(null)
  const cancelBtnRef = useRef<HTMLButtonElement>(null)

  const authSnapshot = useMemo<AuthSnapshot>(
    () => ({
      status: state.status,
      isAdmin,
      onboardingCompleted: !!user?.onboarding_completed,
    }),
    [state.status, isAdmin, user?.onboarding_completed],
  )

  const authRef = useRef(authSnapshot)
  authRef.current = authSnapshot

  const locationRef = useRef<RouteEntry>({
    pathname: normalizePathname(location.pathname),
    search: location.search,
  })
  locationRef.current = {
    pathname: normalizePathname(location.pathname),
    search: location.search,
  }

  const stackRef = useRef<RouteEntry[]>([])
  const confirmPopRef = useRef<number | null>(null)

  // Keep the in-app navigation stack synchronized and strictly purged of forbidden or web-only routes.
  useEffect(() => {
    if (!enabled) return
    const current = { pathname: normalizePathname(location.pathname), search: location.search }
    const cleaned = sanitizeBackStack(stackRef.current, authSnapshot)
    const currentKey = formatRoute(current)

    if (confirmPopRef.current !== null) {
      const targetIdx = confirmPopRef.current
      confirmPopRef.current = null
      stackRef.current = cleaned.slice(0, targetIdx + 1)
      return
    }

    if (isRootRoute(current.pathname, authSnapshot)) {
      stackRef.current = [current]
      return
    }

    if (navigationType === 'REPLACE') {
      if (cleaned.length > 0) cleaned[cleaned.length - 1] = current
      else cleaned.push(current)
      stackRef.current = sanitizeBackStack(cleaned, authSnapshot)
      return
    }

    if (navigationType === 'POP') {
      const existingIdx = cleaned.findIndex((item) => formatRoute(item) === currentKey)
      if (existingIdx >= 0) {
        stackRef.current = cleaned.slice(0, existingIdx + 1)
        return
      }
    }

    const last = cleaned[cleaned.length - 1]
    if (!last || formatRoute(last) !== currentKey) {
      cleaned.push(current)
    }
    stackRef.current = sanitizeBackStack(cleaned, authSnapshot)
  }, [enabled, location.pathname, location.search, navigationType, authSnapshot])

  const closeConfirm = useCallback(() => setConfirmModal(null), [])

  // Dismiss an open confirmation modal first if Android Back or Escape is pressed.
  useEffect(() => {
    if (!confirmModal) return
    cancelBtnRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeConfirm()
      }
    }
    window.addEventListener('keydown', onKey)
    const unregisterOverlay = registerBackOverlay(closeConfirm)
    return () => {
      window.removeEventListener('keydown', onKey)
      unregisterOverlay()
    }
  }, [confirmModal, closeConfirm])

  const handleBackPress = useCallback(() => {
    const decision = decideAndroidBack({
      stack: stackRef.current,
      currentRoute: locationRef.current,
      auth: authRef.current,
    })

    if (decision.type === 'consume-overlay') {
      consumeTopOverlay()
      return
    }
    if (decision.type === 'consume-interceptor') {
      return
    }
    if (decision.type === 'confirm-session-leave') {
      const guard: ActiveSessionGuard = decision.guard
      setConfirmModal({
        title: guard.title,
        message: guard.message,
        confirmLabel: guard.confirmLabel,
        cancelLabel: guard.cancelLabel,
        tone: 'danger',
        onConfirm: () => {
          setConfirmModal(null)
          guard.onConfirmLeave()
        },
      })
      return
    }
    if (decision.type === 'navigate') {
      if (typeof decision.stackTopIndex === 'number') {
        confirmPopRef.current = decision.stackTopIndex
      }
      navigate(decision.to, { replace: true })
      return
    }
    setConfirmModal({
      title: t('native.exit.title'),
      message: t('native.exit.message'),
      confirmLabel: t('native.exit.confirm'),
      cancelLabel: t('native.exit.stay'),
      tone: 'neutral',
      onConfirm: () => {
        setConfirmModal(null)
        void CapApp.exitApp().catch(() => {})
      },
    })
  }, [navigate, t])

  const handleForeground = useCallback(
    (elapsedMs: number) => {
      if (authRef.current.status === 'authenticated') {
        void revalidate({ forceServerCheck: elapsedMs >= AUTH_REVALIDATE_AFTER_MS })
      }
      if (elapsedMs >= STALE_REFRESH_AFTER_MS) {
        void queryClient.invalidateQueries({
          predicate: shouldRefreshQueryOnResume,
          refetchType: 'active',
        })
      } else {
        // Speaking Journal feedback runs on the server; refresh active journal observers immediately on resume.
        void queryClient.invalidateQueries({
          queryKey: ['speaking', 'journal'],
          refetchType: 'active',
        })
      }
    },
    [queryClient, revalidate],
  )

  useEffect(() => {
    if (!enabled) return
    return attachNativeAppListeners({
      onBackButton: () => handleBackPress(),
      onForeground: (elapsedMs) => handleForeground(elapsedMs),
    })
  }, [enabled, handleBackPress, handleForeground])

  // Intercept external links and mailto links safely so the Capacitor WebView never traps users on third-party sites.
  useEffect(() => {
    if (!enabled) return
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const target = e.target as Element | null
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!anchor) return
      const externalUrl = shouldInterceptExternalAnchor(anchor)
      if (!externalUrl) return
      e.preventDefault()
      void openExternalUrl(externalUrl).then((opened) => {
        if (!opened) toast.show(t('native.link.unavailable'))
      })
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [enabled, t, toast])

  // Keep focused form inputs and chat composers visible above the soft keyboard and hide bottom tab bars while typing.
  useEffect(() => {
    if (!enabled) return
    let scrollTimer: number | null = null
    const root = document.documentElement

    const syncViewportKeyboard = () => {
      const vv = window.visualViewport
      if (!vv) return
      const capHeight = parseFloat(root.style.getPropertyValue('--cap-keyboard-height') || '0')
      const open = capHeight > 0 || vv.height < window.innerHeight - 120
      root.classList.toggle('is-keyboard-open', open)
    }

    const onFocusIn = (e: FocusEvent) => {
      if (!isEditableElement(e.target)) return
      const targetEl = e.target
      if (scrollTimer !== null) window.clearTimeout(scrollTimer)
      scrollTimer = window.setTimeout(() => {
        if (document.activeElement === targetEl && typeof targetEl.scrollIntoView === 'function') {
          targetEl.scrollIntoView({ block: 'center', behavior: 'smooth' })
        }
      }, 180)
    }

    const onFocusOut = () => {
      window.setTimeout(() => {
        if (!isEditableElement(document.activeElement)) {
          syncViewportKeyboard()
        }
      }, 80)
    }

    const vv = window.visualViewport
    vv?.addEventListener('resize', syncViewportKeyboard)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)

    return () => {
      if (scrollTimer !== null) window.clearTimeout(scrollTimer)
      vv?.removeEventListener('resize', syncViewportKeyboard)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', onFocusOut)
      root.classList.remove('is-keyboard-open')
    }
  }, [enabled])

  if (!confirmModal) return null

  return (
    <div
      className="native-confirm-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeConfirm()
      }}
    >
      <div
        className="native-confirm-card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="native-confirm-title"
        aria-describedby="native-confirm-msg"
      >
        <div className="native-confirm-head">
          <Mascot mood={confirmModal.tone === 'danger' ? 'thinking' : 'idle'} size={56} />
          <h2 id="native-confirm-title">{confirmModal.title}</h2>
        </div>
        <p id="native-confirm-msg">{confirmModal.message}</p>
        <div className="native-confirm-actions">
          <button ref={cancelBtnRef} type="button" className="btn btn-soft" onClick={closeConfirm}>
            {confirmModal.cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${confirmModal.tone === 'danger' ? 'btn-danger' : 'btn-go'}`}
            onClick={confirmModal.onConfirm}
          >
            {confirmModal.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
