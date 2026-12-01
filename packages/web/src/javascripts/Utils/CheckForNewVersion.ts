import { addToast, dismissToast, ToastType } from '@standardnotes/toast'
import { c } from 'ttag'

/**
 * The build this page was loaded from, as written into index.html when the site is published
 * (scripts/fork-pages-prepare.mjs). Undefined in any other build.
 */
export function runningBuild(): { commit: string; date: string } | undefined {
  const commit = document.querySelector<HTMLMetaElement>('meta[name="build-commit"]')?.content
  const date = document.querySelector<HTMLMetaElement>('meta[name="build-date"]')?.content
  return commit ? { commit, date: date ?? '' } : undefined
}

const CHECK_INTERVAL = 15 * 60 * 1000

/**
 * A page that stays open keeps running the version it was loaded with: a Home Screen app on iOS can go
 * days without loading the site again. So the site is asked which build it currently serves (version.json,
 * published next to the app), when the app comes back to the foreground and every 15 minutes, and a
 * notice with an Update button is shown once it differs from the running one.
 */
export function checkForNewVersion(): void {
  const running = runningBuild()
  if (!running) {
    return
  }

  let lastCheck = 0
  let announcedCommit: string | undefined
  let toastId: string | undefined

  const check = async () => {
    if (document.visibilityState !== 'visible' || Date.now() - lastCheck < 60 * 1000) {
      return
    }
    lastCheck = Date.now()
    try {
      const response = await fetch(new URL(`version.json?t=${Date.now()}`, document.baseURI), { cache: 'no-store' })
      if (!response.ok) {
        return
      }
      const published = (await response.json()) as { commit?: string }
      if (!published.commit || published.commit === running.commit || published.commit === announcedCommit) {
        return
      }
      announcedCommit = published.commit
      if (toastId) {
        dismissToast(toastId)
      }
      toastId = addToast({
        type: ToastType.Regular,
        message: c('B1.App.Update.Info').t`A new version of the app is available.`,
        autoClose: false,
        actions: [
          {
            label: c('B1.App.Update.Action').t`Update`,
            handler: () => window.location.reload(),
          },
        ],
      })
    } catch {
      // Offline, or the site can't be reached: checked again later
    }
  }

  document.addEventListener('visibilitychange', () => void check())
  window.addEventListener('pageshow', () => void check())
  setInterval(() => void check(), CHECK_INTERVAL)
  void check()
}
