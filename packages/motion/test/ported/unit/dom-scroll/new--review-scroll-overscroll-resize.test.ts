/**
 * Review R3: scroll() measurement rules from spec 20.
 *
 * (A §19 overscroll clamp test was dropped: the ported #3791 tests require
 * `current` to report elastic overscroll unclamped, with progress clamped.)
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

test("a target that resizes is measured again, and unobserved on stop", async () => {
    const observed = new Set<Element>()
    let notify: ((entries: any[]) => void) | undefined
    ;(window as any).ResizeObserver = class {
        constructor(callback: any) {
            notify = callback
        }
        observe(el: Element) {
            observed.add(el)
        }
        unobserve(el: Element) {
            observed.delete(el)
        }
        disconnect() {
            observed.clear()
        }
    }

    const container = document.body.appendChild(document.createElement("div"))
    const target = container.appendChild(document.createElement("div"))
    define(container, {
        scrollTop: () => 0,
        scrollHeight: () => 1000,
        clientHeight: () => 500,
        scrollWidth: () => 100,
        clientWidth: () => 100,
    })
    let height = 100
    define(target, { offsetHeight: () => height, offsetWidth: () => 100 })

    let latest: ScrollInfo | undefined
    const stop = scrollInfo((info) => (latest = info), { container, target })
    await frames(2)
    expect(latest!.y.targetLength).toBe(100)

    height = 300
    notify?.([{ target }])
    await frames(2)
    expect(observed.has(target)).toBe(true)
    expect(latest!.y.targetLength).toBe(300)

    stop()
    expect(observed.size).toBe(0)
})
