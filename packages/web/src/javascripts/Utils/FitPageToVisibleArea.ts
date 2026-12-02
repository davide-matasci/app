import { runningBuild } from './CheckForNewVersion'

/**
 * Sizing the app to the visible part of the screen on iOS and iPadOS (Safari and the Home Screen app).
 *
 * Everywhere else the browser does this by itself: the page is as tall as the window ("height: 100%") and
 * the window shrinks when a keyboard appears. On iOS the keyboard is drawn over the page instead, and iOS
 * scrolls the whole page to keep the caret in view, often without scrolling it back. So here the page is
 * given the height the keyboard leaves visible, and is kept from scrolling.
 *
 * What iOS reports about the visible height (visualViewport) can't be trusted blindly: it can stay stale
 * after switching apps, and with a hardware keyboard the space of the shortcut bar is sometimes reported
 * only for an instant at each keypress. The rules in visibleArea() are what keeps the layout stable despite
 * that; every display bug fixed here has a case in FitPageToVisibleArea.spec.ts.
 */

/** Anything covering more of the window than this is an on-screen keyboard, less is the shortcut bar. */
const SHORTCUT_BAR_MAX_HEIGHT = 120
/** Differences smaller than this are rounding or animation noise, not a bar. */
const SHORTCUT_BAR_MIN_HEIGHT = 20
/**
 * On an iPad, an on-screen keyboard covers more than this; the area wrongly reported as covered while typing
 * on a hardware keyboard is smaller (238 seen). A larger report is always believed.
 */
const PHANTOM_KEYBOARD_MAX_HEIGHT = 300
/** The space the shortcut bar needs when iOS never reported it (it floats about 65px above the bottom). */
const SHORTCUT_BAR_DEFAULT_HEIGHT = 70

export type VisibleAreaInput = {
  /** window.innerHeight: the height of the app's window */
  windowHeight: number
  /** visualViewport.height: what iOS says is visible right now */
  viewportHeight: number
  /** Whether focus is somewhere a keyboard can type into */
  isEditing: boolean
  /** The height last seen for the hardware keyboard's shortcut bar, 0 if never seen */
  shortcutBarHeight: number
  /** Whether the last key pressed came from a hardware keyboard */
  isHardwareKeyboard?: boolean
}

export type VisibleArea = {
  /** The height to give the page, or undefined to leave it to the browser (100% of the window) */
  height: number | undefined
  /** Whether a keyboard or the shortcut bar covers the bottom of the window */
  isBottomCovered: boolean
  shortcutBarHeight: number
}

export function visibleArea({
  windowHeight,
  viewportHeight,
  isEditing,
  shortcutBarHeight,
  isHardwareKeyboard = false,
}: VisibleAreaInput): VisibleArea {
  // Nothing to type into: no keyboard and no shortcut bar can be showing, whatever iOS reports. A stale
  // report can therefore never leave the app squeezed outside a text field.
  if (!isEditing) {
    return { height: undefined, isBottomCovered: false, shortcutBarHeight }
  }

  const covered = windowHeight - viewportHeight

  // Typing on a hardware keyboard: there is no on-screen keyboard, only the shortcut bar. Nothing iPadOS
  // reports then can be used (seen on a device: 238 of 1000 covered on and off with only the bar showing;
  // bar-sized values that were artefacts of the window height changing for an instant). So a fixed space is
  // reserved for the bar, short of a report large enough that it can only be a real keyboard (the
  // detection of hardware typing can be wrong).
  if (isHardwareKeyboard && covered <= PHANTOM_KEYBOARD_MAX_HEIGHT) {
    return { height: windowHeight - SHORTCUT_BAR_DEFAULT_HEIGHT, isBottomCovered: true, shortcutBarHeight }
  }

  if (covered > SHORTCUT_BAR_MAX_HEIGHT) {
    return { height: viewportHeight, isBottomCovered: true, shortcutBarHeight }
  }

  // No on-screen keyboard. The shortcut bar's space, once seen, stays reserved while typing even when iOS
  // stops reporting it: following each report made the app shrink and grow back at every keypress.
  const barHeight = covered >= SHORTCUT_BAR_MIN_HEIGHT ? covered : shortcutBarHeight
  if (barHeight <= 0) {
    return { height: undefined, isBottomCovered: false, shortcutBarHeight: 0 }
  }
  return { height: windowHeight - barHeight, isBottomCovered: true, shortcutBarHeight: barHeight }
}

/**
 * The window's height, ignoring values that don't last. Seen on a device: at each keypress on a hardware
 * keyboard, window.innerHeight read 859 instead of 1000 for a moment (and 901, 708, 694 at other times),
 * and everything computed from it jumped. A new height is only adopted once it has been read unchanged for
 * SETTLE_TIME; a change of width (rotation, a resized window) is adopted at once.
 */
const SETTLE_TIME = 400
export function settledWindowHeight(initialWidth: number, initialHeight: number) {
  let width = initialWidth
  let height = initialHeight
  let pending: { height: number; since: number } | undefined

  return (currentWidth: number, currentHeight: number, now: number): number => {
    if (currentWidth !== width) {
      width = currentWidth
      height = currentHeight
      pending = undefined
    } else if (currentHeight === height) {
      pending = undefined
    } else if (!pending || pending.height !== currentHeight) {
      pending = { height: currentHeight, since: now }
    } else if (now - pending.since >= SETTLE_TIME) {
      height = currentHeight
      pending = undefined
    }
    return height
  }
}

/** Room kept between the caret and the area iOS believes covered, so that a new line still fits above it. */
const CARET_MARGIN = 48

/**
 * How far the text has to scroll up so that the caret stays above the part of the window iOS believes is
 * covered. Seen in a screen recording: with a hardware keyboard iPadOS treats the bottom 238 px as covered
 * although nothing is there, and at each key typed below that line it scrolls the whole page up by as much
 * to "reveal" the caret. A page can't refuse that scroll, only undo it afterwards, which shows as a jump. So
 * the caret is never left in that zone: the note's text scrolls instead, and iOS finds nothing to reveal.
 */
export function caretScrollNeeded(caretBottom: number, windowHeight: number, believedCovered: number): number {
  if (believedCovered <= 0) {
    return 0
  }
  return Math.max(0, Math.ceil(caretBottom - (windowHeight - believedCovered - CARET_MARGIN)))
}

export function isAppleTouchDevice(): boolean {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    // iPadOS identifies as "Macintosh" (desktop-class browsing)
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  )
}

/**
 * Whether typing currently comes from a hardware keyboard, which the page isn't told directly. (Not by
 * event.code: checked on a device, the on-screen keyboard's keys carry "KeyJ" like physical ones.)
 *
 * - A physical key is held for a moment: its keyup comes tens of milliseconds after its keydown. The
 *   on-screen keyboard sends both at once, when the finger lifts.
 * - Arrow keys, Escape, Control, Option and Command only exist on a hardware keyboard.
 *
 * The answer follows the last key and is remembered between launches. iPad only: an iPhone shows no
 * floating shortcut bar. A wrong "hardware" here can't hide the caret behind a real keyboard: visibleArea
 * believes any report too large to be the phantom one.
 */
function hardwareKeyboardDetector(): {
  isInUse: () => boolean
  lastHold: () => string
  onChange: (listener: () => void) => void
} {
  const STORAGE_KEY = 'hardware_keyboard_typing'
  const HELD_AT_LEAST = 30
  const INSTANT_AT_MOST = 10
  const isIPad =
    /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  let isInUse = false
  try {
    isInUse = isIPad && localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    // Found out again at the first key
  }
  const listeners: (() => void)[] = []
  const set = (value: boolean) => {
    if (value === isInUse) {
      return
    }
    isInUse = value
    try {
      localStorage.setItem(STORAGE_KEY, value ? '1' : '0')
    } catch {
      // Not remembered, then
    }
    listeners.forEach((listener) => listener())
  }

  let lastHold = '-'
  if (isIPad) {
    const pressedAt = new Map<string, number>()
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.ctrlKey || event.altKey || event.metaKey || /^(Arrow|Escape|Control|Alt|Meta)/.test(event.key)) {
          set(true)
        }
        if (!event.repeat) {
          pressedAt.set(event.code || event.key, event.timeStamp)
        }
      },
      true,
    )
    document.addEventListener(
      'keyup',
      (event) => {
        const id = event.code || event.key
        const downAt = pressedAt.get(id)
        pressedAt.delete(id)
        if (downAt === undefined) {
          return
        }
        const held = event.timeStamp - downAt
        lastHold = `${Math.round(held)}ms`
        if (held >= HELD_AT_LEAST) {
          set(true)
        } else if (held <= INSTANT_AT_MOST) {
          set(false)
        }
      },
      true,
    )
  }

  return { isInUse: () => isInUse, lastHold: () => lastHold, onChange: (listener) => listeners.push(listener) }
}

function isEditingText(): boolean {
  const element = document.activeElement
  if (!(element instanceof HTMLElement)) {
    return false
  }
  // An iframe (an editor plugin) may hold a text field of its own
  return element.isContentEditable || /^(INPUT|TEXTAREA|IFRAME)$/.test(element.tagName)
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

/**
 * Keeps the page sized to the visible area (see the top of this file) and in place: while the bottom is
 * covered a drag can only scroll what is under the finger (the note, a list), never the page, and the page
 * is put back at the top if anything moved it anyway. Nothing changes while the page is pinch-zoomed.
 */
export function fitPageToVisibleArea(): void {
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

  const hardwareKeyboard = hardwareKeyboardDetector()
  const readout = layoutReadout(
    viewport,
    () => `${hardwareKeyboard.lastHold()} → ${hardwareKeyboard.isInUse() ? 'hardware' : 'on-screen'}`,
  )
  let shortcutBarHeight = 0
  let isBottomCovered = false
  const windowHeightNow = settledWindowHeight(window.innerWidth, window.innerHeight)
  const caretZone = caretKeptClear(
    () => hardwareKeyboard.isInUse() && !isZoomed(),
    () => windowHeightNow(window.innerWidth, window.innerHeight, performance.now()),
  )
  let largeCoverSince: number | undefined
  const measure = () => {
    if (isZoomed()) {
      return
    }
    const now = performance.now()
    const windowHeight = windowHeightNow(window.innerWidth, window.innerHeight, now)
    let viewportHeight = viewport.height
    // While typing on a hardware keyboard, a keyboard-sized report must last before it is believed (a real
    // on-screen keyboard stays; a wrong report is gone the next moment)
    if (hardwareKeyboard.isInUse() && windowHeight - viewportHeight > PHANTOM_KEYBOARD_MAX_HEIGHT) {
      largeCoverSince ??= now
      if (now - largeCoverSince < SETTLE_TIME) {
        viewportHeight = windowHeight
      }
    } else {
      largeCoverSince = undefined
    }
    const believedNow = windowHeight - viewport.height
    if (
      hardwareKeyboard.isInUse() &&
      believedNow > SHORTCUT_BAR_MAX_HEIGHT &&
      believedNow <= PHANTOM_KEYBOARD_MAX_HEIGHT
    ) {
      caretZone.setBelievedCovered(believedNow)
    }
    const area = visibleArea({
      windowHeight,
      viewportHeight,
      isEditing: isEditingText(),
      shortcutBarHeight,
      isHardwareKeyboard: hardwareKeyboard.isInUse(),
    })
    shortcutBarHeight = area.shortcutBarHeight
    isBottomCovered = area.isBottomCovered
    readout.record(
      `${window.innerHeight}/${Math.round(viewport.height)}${isEditingText() ? 'e' : ''}${
        hardwareKeyboard.isInUse() ? 'h' : ''
      }→${area.height ?? 'full'}`,
    )

    const rootStyle = document.documentElement.style
    if (area.height === undefined) {
      rootStyle.removeProperty('--visible-height')
    } else {
      rootStyle.setProperty('--visible-height', `${Math.round(area.height)}px`)
    }
    // What covers the bottom also covers the home indicator: the space kept free for it (under the editor,
    // under lists) would be an empty band cutting off the last line.
    if (area.isBottomCovered) {
      rootStyle.setProperty('--safe-area-inset-bottom', '0px')
    } else {
      rootStyle.removeProperty('--safe-area-inset-bottom')
    }
    scrollToTop()
  }

  // iOS doesn't always announce the final size (after switching apps or moving focus, a resize event can
  // carry an in-between size and none follows), so it is measured again a few times after any change.
  let remeasureTimers: ReturnType<typeof setTimeout>[] = []
  const measureNowAndAgain = () => {
    remeasureTimers.forEach(clearTimeout)
    measure()
    remeasureTimers = [250, 800, 2000].map((delay) => setTimeout(measure, delay))
  }

  hardwareKeyboard.onChange(measureNowAndAgain)
  hardwareKeyboard.onChange(caretZone.update)
  document.addEventListener('selectionchange', caretZone.update)
  document.addEventListener('focusin', caretZone.update)
  document.addEventListener('focusout', caretZone.update)
  viewport.addEventListener('resize', measureNowAndAgain)
  window.addEventListener('resize', measureNowAndAgain)
  document.addEventListener('visibilitychange', measureNowAndAgain)
  window.addEventListener('pageshow', measureNowAndAgain)
  window.addEventListener('orientationchange', () => {
    shortcutBarHeight = 0
    measureNowAndAgain()
  })
  document.addEventListener('focusin', measureNowAndAgain)
  document.addEventListener('focusout', measureNowAndAgain)
  // A finger on the screen may be scrolling: wait until it has stopped. Otherwise (iOS moved the page for
  // a key typed) put the page back at once, so that it is out of place for a frame at most.
  const onPageScrolled = () => (isTouching ? scrollToTopWhenSettled() : scrollToTop())
  viewport.addEventListener('scroll', onPageScrolled)
  window.addEventListener('scroll', onPageScrolled, { passive: true })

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
      if (event.touches.length !== 1 || isZoomed() || !isBottomCovered) {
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
    remeasureTimers.push(setTimeout(measure, 300))
  }
  document.addEventListener('touchend', onTouchEnd, { passive: true })
  document.addEventListener('touchcancel', onTouchEnd, { passive: true })
  measure()
}

/**
 * Keeps the caret of the note being edited above the zone iOS believes covered (see caretScrollNeeded), by
 * scrolling the note's text. The text gets as much extra room at its end, so that its last lines can be
 * scrolled up there too. The size of the zone is what iOS last reported for this window size, remembered
 * between launches so that the first key doesn't jump either.
 */
function caretKeptClear(
  isActive: () => boolean,
  windowHeight: () => number,
): { setBelievedCovered: (height: number) => void; update: () => void } {
  const storageKey = () => `believed_covered_${window.innerWidth}x${window.innerHeight}`
  const remembered = new Map<string, number>()
  const believedCovered = () => {
    const key = storageKey()
    if (!remembered.has(key)) {
      let stored = 0
      try {
        stored = Number(localStorage.getItem(key)) || 0
      } catch {
        // Found out again at the first key
      }
      remembered.set(key, stored)
    }
    return remembered.get(key) ?? 0
  }

  let padded: { element: HTMLElement; original: string } | undefined
  const removeRoom = () => {
    if (padded) {
      padded.element.style.paddingBottom = padded.original
      padded = undefined
    }
  }

  const update = () => {
    const field = document.activeElement
    const covered = isActive() ? believedCovered() : 0
    if (!covered || !(field instanceof HTMLElement) || !field.isContentEditable) {
      removeRoom()
      return
    }

    let scroller: HTMLElement | null = field
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) {
      scroller = scroller.parentElement
    }
    if (!scroller) {
      removeRoom()
      return
    }
    if (padded?.element !== scroller) {
      removeRoom()
      const original = scroller.style.paddingBottom
      const current = parseFloat(getComputedStyle(scroller).paddingBottom) || 0
      scroller.style.paddingBottom = `${current + covered}px`
      padded = { element: scroller, original }
    }

    const selection = window.getSelection()
    if (!selection || selection.rangeCount === 0 || !selection.isCollapsed || !field.contains(selection.focusNode)) {
      return
    }
    const rects = selection.getRangeAt(0).getClientRects()
    const node = selection.focusNode
    const element = node instanceof Element ? node : node?.parentElement
    // An empty line has no rectangle for its caret: its element stands in
    const caretBottom = rects.length ? rects[rects.length - 1].bottom : element?.getBoundingClientRect().bottom
    if (caretBottom === undefined) {
      return
    }
    const distance = caretScrollNeeded(caretBottom, windowHeight(), covered)
    if (distance > 0) {
      scroller.scrollTop += distance
    }
  }

  return {
    setBelievedCovered: (height) => {
      const key = storageKey()
      if (remembered.get(key) === height) {
        return
      }
      remembered.set(key, height)
      try {
        localStorage.setItem(key, String(height))
      } catch {
        // Not remembered, then
      }
      update()
    },
    update,
  }
}

/**
 * A readout of what iOS reports and what the app made of it, to diagnose display problems on the device
 * itself (there is no console there). Hidden until toggled with a four-finger tap or Ctrl+Alt+Shift+D; the
 * choice is remembered. A screenshot of it shows the state at that moment and the last reports.
 */
function layoutReadout(viewport: VisualViewport, describeKeyboard: () => string): { record: (report: string) => void } {
  const STORAGE_KEY = 'layout_readout'
  const reports: string[] = []
  let lastKey = '-'
  document.addEventListener(
    'keydown',
    (event) => {
      lastKey = `code "${event.code}" keyCode ${event.keyCode} key ${event.key.length === 1 ? 'char' : event.key}`
    },
    true,
  )
  let element: HTMLElement | undefined
  let timer: ReturnType<typeof setInterval> | undefined

  const render = () => {
    if (!element) {
      return
    }
    const root = document.documentElement
    const rootStyle = getComputedStyle(root)
    const active = document.activeElement
    const main = document.querySelector('.main-ui-view')?.getBoundingClientRect()
    const build = runningBuild()
    element.textContent = [
      build ? `build ${build.commit.slice(0, 7)}  ${build.date}` : 'build unknown',
      `inner ${window.innerWidth}x${window.innerHeight}  client ${root.clientHeight}  screen ${screen.width}x${screen.height}`,
      `vv h ${viewport.height.toFixed(1)}  top ${viewport.offsetTop.toFixed(1)}  page ${viewport.pageTop.toFixed(
        1,
      )}  scale ${viewport.scale.toFixed(2)}`,
      `scrollY ${window.scrollY}  body ${Math.round(document.body.getBoundingClientRect().height)}  main ${
        main ? `${Math.round(main.top)}..${Math.round(main.bottom)}` : '-'
      }`,
      `--visible ${root.style.getPropertyValue('--visible-height') || 'unset'}  safe-bottom ${rootStyle
        .getPropertyValue('--safe-area-inset-bottom')
        .trim()}`,
      `last key ${lastKey}  held ${describeKeyboard()}`,
      `focus ${active ? active.tagName.toLowerCase() : '-'}${
        active instanceof HTMLElement && active.isContentEditable ? ' (editable)' : ''
      }  standalone ${window.matchMedia('(display-mode: standalone)').matches}`,
      `reports (window/visible, e = editing, h = hardware keyboard): ${reports.join('  ')}`,
    ].join('\n')
  }

  const show = (visible: boolean) => {
    try {
      localStorage.setItem(STORAGE_KEY, visible ? '1' : '0')
    } catch {
      // Not remembered, then
    }
    clearInterval(timer)
    element?.remove()
    element = undefined
    if (!visible) {
      return
    }
    element = document.createElement('pre')
    element.style.cssText =
      'position:fixed;top:70px;left:8px;right:8px;z-index:2147483647;margin:0;padding:6px 8px;border-radius:6px;' +
      'background:rgba(0,0,0,.85);color:#7CFC00;font:11px/1.35 ui-monospace,Menlo,monospace;white-space:pre-wrap;' +
      'pointer-events:none'
    document.body.append(element)
    timer = setInterval(render, 500)
    render()
  }

  document.addEventListener(
    'touchstart',
    (event) => {
      if (event.touches.length === 4) {
        show(!element)
      }
    },
    { passive: true },
  )
  document.addEventListener('keydown', (event) => {
    if (event.ctrlKey && event.altKey && event.shiftKey && event.code === 'KeyD') {
      event.preventDefault()
      show(!element)
    }
  })

  let wasVisible = false
  try {
    wasVisible = localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    // Starts hidden
  }
  if (wasVisible) {
    show(true)
  }

  return {
    record: (report) => {
      const seconds = ((performance.now() / 1000) % 100).toFixed(1)
      if (!reports.length || !reports[reports.length - 1].endsWith(report)) {
        reports.push(`${seconds}s ${report}`)
        reports.splice(0, Math.max(0, reports.length - 8))
      }
      render()
    },
  }
}
