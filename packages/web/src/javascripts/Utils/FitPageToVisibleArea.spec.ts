import { visibleArea, VisibleAreaInput } from './FitPageToVisibleArea'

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
})
