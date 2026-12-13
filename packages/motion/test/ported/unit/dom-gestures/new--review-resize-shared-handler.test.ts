/**
 * Review R3: `resize()` keeps each element's handlers in a Set, so two
 * subscriptions with the same callback share one entry: stopping either
 * one silently stops the other. Each `resize()` call should return its own
 * subscription (spec 21 §44: the element leaves the observer only "when
 * there are no more listeners on an element").
 */
import { resize } from "motion"

let notify: ((entries: any[]) => void) | undefined
const observed = new Set<Element>()

beforeEach(() => {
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
})

afterEach(() => {
    delete (window as any).ResizeObserver
    document.body.innerHTML = ""
})

test("stopping one of two subscriptions with the same callback keeps the other", () => {
    const el = document.body.appendChild(document.createElement("div"))
    const callback = vi.fn()

    const stopA = resize(el, callback)
    const stopB = resize(el, callback)
    stopA()

    expect(observed.has(el)).toBe(true)
    notify?.([{ target: el, borderBoxSize: [{ inlineSize: 10, blockSize: 5 }] }])
    expect(callback).toHaveBeenCalledTimes(1)
    stopB()
})

test("stopping one of two window subscriptions with the same callback keeps the other", () => {
    const callback = vi.fn()
    const stopA = resize(callback)
    const stopB = resize(callback)
    stopA()
    window.dispatchEvent(new Event("resize"))
    expect(callback).toHaveBeenCalledTimes(1)
    stopB()
    window.dispatchEvent(new Event("resize"))
    expect(callback).toHaveBeenCalledTimes(1)
})
