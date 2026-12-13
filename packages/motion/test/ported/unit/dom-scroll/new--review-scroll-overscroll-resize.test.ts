/**
 * Review R3: scroll() measurement rules from spec 20.
 *
 * §19: elastic overscroll (iOS rubber-banding) must not report positions
 * outside the scroll range: `current` is clamped to [0, scrollLength].
 *
 * §16: offsets are measured again when an element container resizes
 * (a ResizeObserver on it), not only on window `resize`.
 */
import { frame, scrollInfo } from "motion"
import type { ScrollInfo } from "motion"

const nextFrame = () =>
    new Promise<void>((resolve) => frame.postRender(() => resolve()))

const frames = async (count: number) => {
    for (let i = 0; i < count; i++) await nextFrame()
}

const define = (el: Element, values: Record<string, () => number>) => {
    for (const name in values) {
        Object.defineProperty(el, name, {
            configurable: true,
            get: values[name],
        })
    }
}

afterEach(() => {
    document.body.innerHTML = ""
    delete (window as any).ResizeObserver
})

test("elastic overscroll above the top is clamped to 0", async () => {
    const container = document.body.appendChild(document.createElement("div"))
    let scrollTop = 0
    define(container, {
        scrollTop: () => scrollTop,
        scrollHeight: () => 1000,
        clientHeight: () => 500,
        scrollWidth: () => 100,
        clientWidth: () => 100,
    })

    let latest: ScrollInfo | undefined
    const stop = scrollInfo((info) => (latest = info), { container })
    await frames(2)

    // Rubber-banding past the top
    scrollTop = -40
    container.dispatchEvent(new Event("scroll"))
    await frames(2)

    expect(latest!.y.current).toBeGreaterThanOrEqual(0)

    // ... and past the bottom
    scrollTop = 540
    container.dispatchEvent(new Event("scroll"))
    await frames(2)
    expect(latest!.y.current).toBeLessThanOrEqual(latest!.y.scrollLength)
    stop()
})

test("an element container that resizes is measured again", async () => {
    const observed: Element[] = []
    let notify: ((entries: any[]) => void) | undefined
    ;(window as any).ResizeObserver = class {
        constructor(callback: any) {
            notify = callback
        }
        observe(el: Element) {
            observed.push(el)
        }
        unobserve() {}
        disconnect() {}
    }

    const container = document.body.appendChild(document.createElement("div"))
    let clientHeight = 500
    define(container, {
        scrollTop: () => 0,
        scrollHeight: () => 1000,
        clientHeight: () => clientHeight,
        scrollWidth: () => 100,
        clientWidth: () => 100,
    })

    let latest: ScrollInfo | undefined
    const stop = scrollInfo((info) => (latest = info), { container })
    await frames(2)
    expect(latest!.y.containerLength).toBe(500)

    // The container (not the window) gets smaller
    clientHeight = 250
    notify?.([{ target: container }])
    await frames(2)

    expect(observed).toContain(container)
    expect(latest!.y.containerLength).toBe(250)
    stop()
})
