import { WebApplicationGroup } from '@/Application/WebApplicationGroup'
import { WebApplication } from '@/Application/WebApplication'
import { Component } from 'react'
import ApplicationView from '@/Components/ApplicationView/ApplicationView'
import { WebOrDesktopDevice } from '@/Application/Device/WebOrDesktopDevice'
import { ApplicationGroupEvent, ApplicationGroupEventData, DeinitSource } from '@standardnotes/snjs'
import { getPlatformString, isDesktopApplication } from '@/Utils'
import { c } from 'ttag'
import DeallocateHandler from '../DeallocateHandler/DeallocateHandler'
import { IS_CHROME } from '../../Constants/Constants'

type Props = {
  server: string
  device: WebOrDesktopDevice
  enableUnfinished: boolean
  websocketUrl: string
  onDestroy: () => void
}

type State = {
  activeApplication?: WebApplication
  dealloced?: boolean
  deallocSource?: DeinitSource
  deviceDestroyed?: boolean
}

const renderDialog = (message: string) => {
  return (
    <div className="flex h-full w-full items-center justify-center bg-passive-5" role="alert">
      <div
        className={
          'challenge-modal shadow-overlay-light relative flex max-w-125 flex-col items-center rounded border border-solid border-border bg-default p-6'
        }
      >
        <div className="text-base lg:text-xs">{message}</div>
      </div>
    </div>
  )
}

class ApplicationGroupView extends Component<Props, State> {
  applicationObserverRemover?: () => void
  private group?: WebApplicationGroup
  private application?: WebApplication

  constructor(props: Props) {
    super(props)

    if (props.device.isDeviceDestroyed()) {
      this.state = {
        deviceDestroyed: true,
      }

      return
    }

    this.group = new WebApplicationGroup(props.server, props.device, props.websocketUrl)

    window.mainApplicationGroup = this.group

    this.applicationObserverRemover = this.group.addEventObserver((event, data) => {
      if (event === ApplicationGroupEvent.PrimaryApplicationSet) {
        const castData = data as ApplicationGroupEventData[ApplicationGroupEvent.PrimaryApplicationSet]

        this.application = castData.application as WebApplication
        this.setState({ activeApplication: this.application })
      } else if (event === ApplicationGroupEvent.DeviceWillRestart) {
        const castData = data as ApplicationGroupEventData[ApplicationGroupEvent.DeviceWillRestart]

        this.setState({ dealloced: true, deallocSource: castData.source })
      }
    })

    this.state = {}

    this.group.initialize().catch(console.error)

    const platformString = getPlatformString()
    if (!document.body.classList.contains(platformString)) {
      document.body.classList.add(platformString)
    }
    if (IS_CHROME) {
      document.body.classList.add('chromium')
    }
    document.addEventListener('keydown', preventSelectAllOutsideEditableFields)
    if (isAppleTouchDevice() && isHomeScreenWebApp()) {
      fitPageToVisibleArea()
      reviveTextFieldOnReturn()
    }
    if (isIPadHomeScreenWebApp()) {
      // iPadOS draws its window controls over the top-left corner of windowed (not full-screen) apps
      const updateWindowControls = () =>
        document.body.classList.toggle('ipad-window-controls', !isWindowFullScreenWidth())
      updateWindowControls()
      window.addEventListener('resize', updateWindowControls)
    }
  }

  deinit() {
    this.application = undefined

    this.applicationObserverRemover?.()
    ;(this.applicationObserverRemover as unknown) = undefined

    this.group?.deinit()
    ;(this.group as unknown) = undefined

    this.setState({ dealloced: true, activeApplication: undefined })

    const onDestroy = this.props.onDestroy

    onDestroy()
  }

  override render() {
    if (this.state.deviceDestroyed) {
      const message = isDesktopApplication()
        ? c('B5.SecuritySync.Protections.Error')
            .t`Secure memory has destroyed this application instance. Restart the app to continue.`
        : c('B5.SecuritySync.Protections.Error')
            .t`Secure memory has destroyed this application instance. Close this browser tab and open a new one to continue.`

      return renderDialog(message)
    }

    if (this.state.dealloced) {
      const message =
        this.state.deallocSource === DeinitSource.Lock
          ? c('B1.Account.Session.Status').t`Locking workspace...`
          : c('B1.Account.Session.Status').t`Switching workspace...`
      return renderDialog(message)
    }

    if (!this.group || !this.state.activeApplication || this.state.activeApplication.dealloced) {
      return null
    }

    return (
      <div
        id={this.state.activeApplication.identifier}
        className={'h-full'}
        key={this.state.activeApplication.ephemeralIdentifier}
      >
        <DeallocateHandler application={this.state.activeApplication}>
          <ApplicationView
            key={this.state.activeApplication.ephemeralIdentifier}
            mainApplicationGroup={this.group}
            application={this.state.activeApplication}
          />
        </DeallocateHandler>
      </div>
    )
  }
}

export default ApplicationGroupView

function isIPadHomeScreenWebApp(): boolean {
  // iPadOS identifies as "Macintosh" (desktop-class browsing); an iPhone's "like Mac OS X" must not match
  const isIPad =
    /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  return isIPad && isHomeScreenWebApp()
}

/**
 * With a hardware keyboard, after switching to another app and back, iPadOS can leave the text field that
 * was being typed in dead: the caret is shown (not blinking) but keys do nothing, and a tap doesn't help.
 * Opening another note does, as that creates a new field. So when the app comes back to the foreground,
 * the focused field is turned off and on again and its caret put back.
 *
 * Skipped while the on-screen keyboard is showing: taking focus away would close it, and it can't be
 * reopened without a tap.
 */
function reviveTextFieldOnReturn() {
  let timer: ReturnType<typeof setTimeout> | undefined

  const revive = () => {
    const viewport = window.visualViewport
    const isOnScreenKeyboardShowing = viewport ? viewport.height < window.innerHeight - 150 : false
    const field = document.activeElement
    if (isOnScreenKeyboardShowing || !(field instanceof HTMLElement)) {
      return
    }

    if (field instanceof HTMLTextAreaElement || (field instanceof HTMLInputElement && field.type === 'text')) {
      const { selectionStart, selectionEnd } = field
      field.blur()
      requestAnimationFrame(() => {
        field.focus({ preventScroll: true })
        if (selectionStart !== null && selectionEnd !== null) {
          field.setSelectionRange(selectionStart, selectionEnd)
        }
      })
      return
    }

    if (field.isContentEditable && field.getAttribute('contenteditable') === 'true') {
      const selection = window.getSelection()
      const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : undefined
      field.blur()
      field.setAttribute('contenteditable', 'false')
      requestAnimationFrame(() => {
        field.setAttribute('contenteditable', 'true')
        field.focus({ preventScroll: true })
        if (range && field.contains(range.startContainer)) {
          const current = window.getSelection()
          current?.removeAllRanges()
          current?.addRange(range)
        }
      })
    }
  }

  const onReturn = () => {
    if (document.visibilityState !== 'visible') {
      return
    }
    // visibilitychange, pageshow and focus can all fire for one return
    clearTimeout(timer)
    timer = setTimeout(revive, 150)
  }

  document.addEventListener('visibilitychange', onReturn)
  window.addEventListener('pageshow', onReturn)
}

/**
 * Whether a drag by (deltaX, deltaY) can scroll an element under the touch, rather than the page: an
 * ancestor of the target that scrolls in the drag's direction and isn't already at its end in that direction.
 */
function canScrollUnderTouch(target: EventTarget | null, deltaX: number, deltaY: number): boolean {
  const isVertical = Math.abs(deltaY) >= Math.abs(deltaX)
  for (let element = target instanceof Element ? target : null; element; element = element.parentElement) {
    if (element === document.body || element === document.documentElement) {
      return false
    }
    const style = getComputedStyle(element)
    if (isVertical) {
      const scrolls = /(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 1
      if (!scrolls) {
        continue
      }
      const atTop = element.scrollTop <= 0
      const atBottom = element.scrollTop + element.clientHeight >= element.scrollHeight - 1
      if ((deltaY > 0 && !atTop) || (deltaY < 0 && !atBottom)) {
        return true
      }
    } else {
      const scrolls = /(auto|scroll)/.test(style.overflowX) && element.scrollWidth > element.clientWidth + 1
      if (!scrolls) {
        continue
      }
      const atStart = element.scrollLeft <= 0
      const atEnd = element.scrollLeft + element.clientWidth >= element.scrollWidth - 1
      if ((deltaX > 0 && !atStart) || (deltaX < 0 && !atEnd)) {
        return true
      }
    }
  }
  return false
}

function isAppleTouchDevice(): boolean {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  )
}

/**
 * When a text field is focused and the keyboard (or the iPad's shortcut bar) appears, iOS scrolls the page,
 * despite overflow: hidden, to keep the caret visible, and often doesn't scroll it back: the top of the
 * interface ends up off screen. Instead, the app is sized to the area the keyboard leaves visible (the
 * editor scrolls itself to keep the caret in view), and while the keyboard is open a drag can only scroll
 * the area under the finger (the note, a list), never the page. As a fallback, the page is put back at the
 * top when the keyboard opens or closes, or once anything else moved it and it has stopped moving. Nothing
 * changes while the page is pinch-zoomed.
 */
function fitPageToVisibleArea() {
  const viewport = window.visualViewport
  if (!viewport) {
    return
  }
  const isZoomed = () => Math.abs(viewport.scale - 1) > 0.01
  const scrollToTop = () => {
    if (!isZoomed() && (window.scrollY !== 0 || window.scrollX !== 0)) {
      window.scrollTo(0, 0)
    }
  }

  let isTouching = false
  let settleTimer: ReturnType<typeof setTimeout> | undefined
  const scrollToTopWhenSettled = () => {
    clearTimeout(settleTimer)
    settleTimer = setTimeout(() => {
      if (!isTouching) {
        scrollToTop()
      }
    }, 150)
  }

  /**
   * With a hardware keyboard, iPadOS shows a small shortcut bar at the bottom while a text field has focus,
   * and reports the space it takes unreliably: sometimes steadily, sometimes only for an instant at each
   * keypress, which made the whole app shrink and grow back on every key. So once that space has been seen
   * it stays reserved until the field loses focus or an on-screen keyboard takes over.
   */
  const SHORTCUT_BAR_MAX_HEIGHT = 120
  let reservedForShortcutBar = 0
  const isEditingText = () => {
    const element = document.activeElement
    return element instanceof HTMLElement && (element.isContentEditable || /^(INPUT|TEXTAREA)$/.test(element.tagName))
  }
  const visibleHeight = () => {
    const covered = window.innerHeight - viewport.height
    if (covered > SHORTCUT_BAR_MAX_HEIGHT || !isEditingText()) {
      reservedForShortcutBar = 0
      return viewport.height
    }
    reservedForShortcutBar = Math.max(reservedForShortcutBar, covered)
    return window.innerHeight - reservedForShortcutBar
  }

  // The keyboard (or the iPad's shortcut bar) takes part of the screen: only then can iOS move the page.
  const isKeyboardOpen = () => visibleHeight() < window.innerHeight - 40

  const onResize = () => {
    if (isZoomed()) {
      return
    }
    const rootStyle = document.documentElement.style
    rootStyle.setProperty('--visible-height', `${Math.round(visibleHeight())}px`)
    // The keyboard covers the home indicator: the space kept free for it at the bottom (of the editor, of
    // lists) would be an empty band above the keyboard, cutting off the last line.
    if (isKeyboardOpen()) {
      rootStyle.setProperty('--safe-area-inset-bottom', '0px')
    } else {
      rootStyle.removeProperty('--safe-area-inset-bottom')
    }
    scrollToTop()
  }

  /**
   * iPadOS doesn't always announce the final size: after switching apps or moving focus, a resize event
   * can arrive with an in-between size (as if an on-screen keyboard were coming up) and none follows when
   * it settles, which left the app squeezed into the top of the screen. So the size is also measured again
   * a few times after anything that can change it.
   */
  let remeasureTimers: ReturnType<typeof setTimeout>[] = []
  const measureNowAndAgain = () => {
    remeasureTimers.forEach(clearTimeout)
    onResize()
    remeasureTimers = [250, 800, 2000].map((delay) => setTimeout(onResize, delay))
  }

  viewport.addEventListener('resize', measureNowAndAgain)
  document.addEventListener('visibilitychange', measureNowAndAgain)
  window.addEventListener('pageshow', measureNowAndAgain)
  window.addEventListener('orientationchange', () => {
    reservedForShortcutBar = 0
    measureNowAndAgain()
  })
  document.addEventListener('focusin', measureNowAndAgain)
  document.addEventListener('focusout', measureNowAndAgain)
  viewport.addEventListener('scroll', scrollToTopWhenSettled)
  window.addEventListener('scroll', scrollToTopWhenSettled, { passive: true })

  let touchStart = { x: 0, y: 0 }
  document.addEventListener(
    'touchstart',
    (event) => {
      isTouching = true
      touchStart = { x: event.touches[0].clientX, y: event.touches[0].clientY }
    },
    { passive: true },
  )
  document.addEventListener(
    'touchmove',
    (event) => {
      if (event.touches.length !== 1 || isZoomed() || !isKeyboardOpen()) {
        return
      }
      const deltaX = event.touches[0].clientX - touchStart.x
      const deltaY = event.touches[0].clientY - touchStart.y
      if (!canScrollUnderTouch(event.target, deltaX, deltaY)) {
        event.preventDefault()
      }
    },
    { passive: false },
  )
  const onTouchEnd = () => {
    isTouching = false
    scrollToTopWhenSettled()
    // A tap is also a chance to correct a stale size
    remeasureTimers.push(setTimeout(onResize, 300))
  }
  document.addEventListener('touchend', onTouchEnd, { passive: true })
  document.addEventListener('touchcancel', onTouchEnd, { passive: true })
  onResize()
}

function isHomeScreenWebApp(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

/**
 * Whether the app window spans the whole screen width. iPadOS shows window controls only on windowed apps.
 * Safari reports the screen size in portrait, so the width is compared with both screen dimensions.
 */
function isWindowFullScreenWidth(): boolean {
  const tolerance = 2
  return [screen.width, screen.height].some((size) => Math.abs(window.innerWidth - size) <= tolerance)
}

/**
 * Cmd/Ctrl+A outside a text field selected the whole interface (buttons, labels, every pane). It now only
 * selects within inputs, text areas and editors, where it's meant for.
 */
function preventSelectAllOutsideEditableFields(event: KeyboardEvent) {
  const isSelectAll = (event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'a'
  if (!isSelectAll) {
    return
  }
  const target = event.target
  const isEditable =
    target instanceof HTMLElement &&
    (target.isContentEditable || target.closest('input, textarea, select, [contenteditable="true"]') !== null)
  if (!isEditable) {
    event.preventDefault()
  }
}
