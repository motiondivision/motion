/**
 * Spec 20 §24: a ViewTimeline tracks the target's nearest scroll container.
 * When `container` is another one, scroll() follows it from JS instead.
 */
import { scroll, supportsFlags } from "motion"

const created: any[] = []

beforeEach(() => {
    ;(window as any).ViewTimeline = class {
        constructor(options: any) {
            created.push(options)
        }
    }
    supportsFlags.viewTimeline = true
})

afterEach(() => {
    supportsFlags.viewTimeline = undefined
    delete (window as any).ViewTimeline
    created.length = 0
    document.body.innerHTML = ""
})

const attach = (target: Element, container?: Element) => {
    let timeline: unknown
    const stop = scroll(
        {
            attachTimeline: ({ timeline: t, observe }: any) => {
                timeline = t
                return observe({ time: 0, iterationDuration: 1, pause() {} })
            },
        } as any,
        { target, container }
    )
    return { timeline, stop }
}

test("uses a ViewTimeline when the container is the nearest scroller", () => {
    const scroller = document.body.appendChild(document.createElement("div"))
    scroller.style.overflow = "auto"
    const target = scroller.appendChild(document.createElement("div"))
    const { timeline, stop } = attach(target, scroller)
    expect(timeline).toBeDefined()
    stop()
})

test("follows the page from JS when the target is in a nested scroller", () => {
    const scroller = document.body.appendChild(document.createElement("div"))
    scroller.style.overflow = "auto"
    const target = scroller.appendChild(document.createElement("div"))
    const { timeline, stop } = attach(target)
    expect(timeline).toBeUndefined()
    expect(created).toEqual([])
    stop()
})

test.each([
    ["hidden", false],
    ["clip", true],
    ["visible", true],
])(
    "an ancestor with overflow %s on the page: ViewTimeline %s",
    (overflow, used) => {
        const box = document.body.appendChild(document.createElement("div"))
        box.style.overflow = overflow
        const target = box.appendChild(document.createElement("div"))
        const { timeline, stop } = attach(target)
        expect(timeline !== undefined).toBe(used)
        stop()
    }
)
