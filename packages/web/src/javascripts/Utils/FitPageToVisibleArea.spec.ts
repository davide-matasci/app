import { caretScrollNeeded, settledWindowHeight, visibleArea, VisibleAreaInput } from './FitPageToVisibleArea'

const WINDOW = 1024
const BAR = 55

/** Feeds a sequence of iOS reports through visibleArea, carrying the remembered bar as the app does. */
const heightsFor = (reports: Omit<VisibleAreaInput, 'windowHeight' | 'shortcutBarHeight'>[]) => {
  let shortcutBarHeight = 0
  return reports.map((report) => {
    const area = visibleArea({ windowHeight: WINDOW, shortcutBarHeight, ...report })
    shortcutBarHeight = area.shortcutBarHeight
    return area.height
  })
}

describe('visibleArea', () => {
  it('leaves the height to the browser when nothing covers the window', () => {
    expect(
      visibleArea({ windowHeight: WINDOW, viewportHeight: WINDOW, isEditing: true, shortcutBarHeight: 0 }),
    ).toEqual({
      height: undefined,
      isBottomCovered: false,
      shortcutBarHeight: 0,
    })
  })

  it('follows the on-screen keyboard', () => {
    expect(heightsFor([{ viewportHeight: 600, isEditing: true }])).toEqual([600])
  })

  it('does not jump at each keypress when the shortcut bar is only reported for an instant', () => {
    const typing = [WINDOW - BAR, WINDOW, WINDOW - BAR, WINDOW, WINDOW].map((viewportHeight) => ({
      viewportHeight,
      isEditing: true,
    }))
    expect(heightsFor(typing)).toEqual(Array(5).fill(WINDOW - BAR))
  })

  it('reserves the shortcut bar at once in the next field, before iOS reports it again', () => {
    expect(
      heightsFor([
        { viewportHeight: WINDOW - BAR, isEditing: true },
        { viewportHeight: WINDOW, isEditing: false },
        { viewportHeight: WINDOW, isEditing: true },
      ]),
    ).toEqual([WINDOW - BAR, undefined, WINDOW - BAR])
  })

  it('cannot stay squeezed by a stale report once no text field has focus', () => {
    const area = visibleArea({ windowHeight: WINDOW, viewportHeight: 340, isEditing: false, shortcutBarHeight: BAR })
    expect(area.height).toBeUndefined()
    expect(area.isBottomCovered).toBe(false)
  })

  describe('typing on a hardware keyboard', () => {
    const hardware = (viewportHeight: number, shortcutBarHeight = 0) =>
      visibleArea({
        windowHeight: WINDOW,
        viewportHeight,
        isEditing: true,
        shortcutBarHeight,
        isHardwareKeyboard: true,
      })

    it('is not squeezed when iOS reports a keyboard-sized area as covered (238 of 1000 seen on an iPad)', () => {
      expect(hardware(WINDOW - 238).height).toBe(WINDOW - 70)
      expect(hardware(WINDOW - 238, BAR).height).toBe(WINDOW - 70)
    })

    it('keeps the same height whatever iOS reports from one moment to the next', () => {
      let shortcutBarHeight = 0
      const heights = [WINDOW - 238, WINDOW, WINDOW - 238, WINDOW].map((viewportHeight) => {
        const area = hardware(viewportHeight, shortcutBarHeight)
        shortcutBarHeight = area.shortcutBarHeight
        return area.height
      })
      expect(new Set(heights).size).toBe(1)
    })

    it('still makes room for a real on-screen keyboard if the hardware keyboard was wrongly detected', () => {
      // Seen on an iPad: on-screen keyboard covering 498 of 1000 while typing was taken for hardware
      expect(hardware(WINDOW - 498).height).toBe(WINDOW - 498)
      expect(hardware(WINDOW - 498, BAR).height).toBe(WINDOW - 498)
    })

    it('reserves the same space when iOS reports something bar-sized', () => {
      expect(hardware(WINDOW - BAR).height).toBe(WINDOW - 70)
      expect(hardware(WINDOW - 97).height).toBe(WINDOW - 70)
    })

    it('still leaves the height to the browser outside text fields', () => {
      expect(
        visibleArea({
          windowHeight: WINDOW,
          viewportHeight: WINDOW - 238,
          isEditing: false,
          shortcutBarHeight: 0,
          isHardwareKeyboard: true,
        }).height,
      ).toBeUndefined()
    })
  })

  it('ignores rounding noise', () => {
    expect(heightsFor([{ viewportHeight: WINDOW - 3, isEditing: true }])).toEqual([undefined])
  })

  it('goes from the on-screen keyboard back to the full window', () => {
    expect(
      heightsFor([
        { viewportHeight: 600, isEditing: true },
        { viewportHeight: WINDOW, isEditing: true },
      ]),
    ).toEqual([600, undefined])
  })

  it('does not move while typing on a hardware keyboard, replaying what an iPad reported', () => {
    // [time in ms, window.innerHeight, visualViewport.height], with the readout's values: at each key the
    // window height read 859 for a moment and the visible height went between 762 and 1000
    const reports = [
      [0, 1000, 1000],
      [300, 859, 762],
      [600, 1000, 762],
      [2700, 1000, 1000],
      [2800, 1000, 762],
      [3700, 1000, 1000],
      [33100, 859, 762],
      [33400, 1000, 762],
      [75400, 1000, 1000],
    ]
    const windowHeightNow = settledWindowHeight(683, 1000)
    const heights = reports.map(
      ([now, innerHeight, viewportHeight]) =>
        visibleArea({
          windowHeight: windowHeightNow(683, innerHeight, now),
          viewportHeight,
          isEditing: true,
          shortcutBarHeight: 0,
          isHardwareKeyboard: true,
        }).height,
    )
    expect(new Set(heights)).toEqual(new Set([930]))
  })
})

describe('settledWindowHeight', () => {
  it('ignores a height that does not last', () => {
    const heightNow = settledWindowHeight(683, 1000)
    expect(heightNow(683, 859, 0)).toBe(1000)
    expect(heightNow(683, 859, 250)).toBe(1000)
    expect(heightNow(683, 1000, 300)).toBe(1000)
  })

  it('adopts a height that lasts', () => {
    const heightNow = settledWindowHeight(683, 1000)
    heightNow(683, 800, 0)
    expect(heightNow(683, 800, 250)).toBe(1000)
    expect(heightNow(683, 800, 800)).toBe(800)
  })

  it('adopts a new size at once when the width changes too', () => {
    const heightNow = settledWindowHeight(683, 1000)
    expect(heightNow(1376, 1000 - 24, 0)).toBe(976)
  })
})

describe('caretScrollNeeded', () => {
  // From a screen recording: window 1000 px tall, iOS believing the bottom 238 px covered
  it('scrolls the text when the caret is in the zone iOS believes covered', () => {
    expect(caretScrollNeeded(900, 1000, 238)).toBe(900 - (1000 - 238 - 48))
  })

  it('leaves room for one more line above that zone', () => {
    expect(caretScrollNeeded(740, 1000, 238)).toBeGreaterThan(0)
    expect(caretScrollNeeded(700, 1000, 238)).toBe(0)
  })

  it('does nothing when iOS believes nothing covered', () => {
    expect(caretScrollNeeded(990, 1000, 0)).toBe(0)
  })
})
