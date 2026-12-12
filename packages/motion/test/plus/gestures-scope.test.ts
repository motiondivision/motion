/**
 * Motion+ contract: drag lock, resize, inView, delay, addToScope,
 * scopeMotion (S50 A.11 to A.15, C.11, C.17, C.18). Acceptance tests #27,
 * #28 (scope parts), #30 and #42.
 */
import {
    addToScope,
    animate,
    delay,
    elementDragControls,
    hover,
    inView,
    isDragActive as isDragActiveMotion,
    resize,
    scopeMotion,
    setDragLock,
} from "motion"
import { isDragActive } from "motion/react"

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe("drag lock", () => {
    test("#30 setDragLock and isDragActive", () => {
        expect(isDragActive).toBe(isDragActiveMotion)
        expect(isDragActive()).toBe(false)
        const release = setDragLock("x")
        expect(typeof release).toBe("function")
        expect(setDragLock("x")).toBeFalsy()
        expect(isDragActive()).toBe(true)
        ;(release as VoidFunction)()
        expect(isDragActive()).toBe(false)
        const all = setDragLock(true)
        expect(typeof all).toBe("function")
        expect(setDragLock("y")).toBeFalsy()
        ;(all as VoidFunction)()
        ;(all as VoidFunction)()
        expect(isDragActive()).toBe(false)
    })

    test("C.11 elementDragControls is a WeakMap-like store", () => {
        expect(typeof elementDragControls.get).toBe("function")
        expect(elementDragControls.get({} as any)).toBeUndefined()
    })
})

describe("resize", () => {
    const original = globalThis.ResizeObserver
    afterEach(() => {
        globalThis.ResizeObserver = original
    })

    test("#42 lazy observer, sync callback, borderBoxSize only", () => {
        const instances: Array<{
            callback: ResizeObserverCallback
            observed: Element[]
        }> = []
        class MockResizeObserver {
            observed: Element[] = []
            constructor(public callback: ResizeObserverCallback) {
                instances.push(this)
            }
            observe(el: Element) {
                this.observed.push(el)
            }
            unobserve() {}
            disconnect() {}
        }
        // Installed after Motion was imported (§31)
        globalThis.ResizeObserver = MockResizeObserver as any

        const el = document.createElement("div")
        const cb = vi.fn()
        const stop = resize(el, cb)
        expect(instances.length).toBeGreaterThan(0)
        const observer = instances.find((o) => o.observed.includes(el))!
        expect(observer).toBeDefined()

        observer.callback(
            [{ target: el, borderBoxSize: [{ inlineSize: 300 }] } as any],
            observer as any
        )
        expect(cb).toHaveBeenCalledTimes(1)
        expect(cb.mock.calls[0][0]).toBe(el)
        expect(cb.mock.calls[0][1].width).toBe(300)
        stop()
    })

    test("§92/#28 resize inside a scope stops with the scope", () => {
        const instances: any[] = []
        globalThis.ResizeObserver = class {
            observed: Element[] = []
            constructor(public callback: ResizeObserverCallback) {
                instances.push(this)
            }
            observe(el: Element) {
                this.observed.push(el)
            }
            unobserve(el: Element) {
                this.observed = this.observed.filter((e) => e !== el)
            }
            disconnect() {
                this.observed = []
            }
        } as any
        const el = document.createElement("div")
        const cb = vi.fn()
        const scope = scopeMotion(() => {
            resize(el, cb)
        })
        scope.stop()
        for (const o of instances) {
            o.callback(
                [{ target: el, borderBoxSize: [{ inlineSize: 200 }] }],
                o
            )
        }
        expect(cb).not.toHaveBeenCalled()
    })
})

describe("inView", () => {
    test("A.12 no IntersectionObserver: no throw, returns a stop function", () => {
        const original = (globalThis as any).IntersectionObserver
        delete (globalThis as any).IntersectionObserver
        try {
            const stop = inView(document.createElement("div"), () => () => {}, {
                margin: "100px",
            })
            expect(typeof stop).toBe("function")
            expect(() => stop()).not.toThrow()
        } finally {
            ;(globalThis as any).IntersectionObserver = original
        }
    })
})

describe("delay", () => {
    test("A.11 delay(callback, seconds) runs once; cancel stops it", async () => {
        const a = vi.fn()
        delay(a, 0.05)
        const b = vi.fn()
        const cancel = delay(b, 0.05)
        cancel()
        await wait(150)
        expect(a).toHaveBeenCalledTimes(1)
        expect(b).not.toHaveBeenCalled()
    })

    test("A.11 delay can be chained from inside its callback", async () => {
        let n = 0
        const tick = () => {
            if (++n < 3) delay(tick, 0.02)
        }
        delay(tick, 0.02)
        await wait(300)
        expect(n).toBe(3)
    })
})

describe("addToScope and scopeMotion", () => {
    test("§91 no active scope: returns a run-once function", () => {
        const cleanup = vi.fn()
        const run = addToScope(cleanup)
        expect(cleanup).not.toHaveBeenCalled()
        run()
        run()
        expect(cleanup).toHaveBeenCalledTimes(1)
    })

    test("§91 cleanups run once when the scope stops; early run unregisters", () => {
        const a = vi.fn()
        const b = vi.fn()
        let runB: VoidFunction = () => {}
        const scope = scopeMotion(() => {
            addToScope(a)
            runB = addToScope(b)
        })
        runB()
        expect(b).toHaveBeenCalledTimes(1)
        scope.stop()
        scope.stop()
        expect(a).toHaveBeenCalledTimes(1)
        expect(b).toHaveBeenCalledTimes(1)
    })

    test("#27 the split-text pattern: an inner scope per split, revert via the outer", () => {
        const el = document.createElement("div")
        el.innerHTML = "Hello world"
        const original = el.innerHTML
        const log: number[] = []
        let n = 0
        let inner: ReturnType<typeof scopeMotion> | undefined

        // What Motion+ splitText does: each split runs the callback in its
        // own scope, cancelled before the next split and on revert.
        const split = () => {
            inner?.cancel()
            el.innerHTML = "<span>Hello</span> <span>world</span>"
            inner = scopeMotion(() => {
                addToScope(() => log.push(n++))
            })
        }
        const revert = () => {
            inner?.cancel()
            inner = undefined
            el.innerHTML = original
        }

        const outer = scopeMotion(() => {
            split()
            addToScope(revert)
        })
        expect(log).toEqual([])
        split()
        expect(log).toEqual([0])
        revert()
        expect(log).toEqual([0, 1])

        // #28: stopping the outer scope reverts (once)
        split()
        outer.stop()
        expect(el.innerHTML).toBe(original)
        expect(log).toEqual([0, 1, 2])
    })

    test("§92 setup runs synchronously; hover listeners are removed by cancel()", () => {
        const el = document.createElement("div")
        document.body.appendChild(el)
        const onStart = vi.fn()
        let ran = false
        const scope = scopeMotion(() => {
            ran = true
            hover(el, onStart)
        })
        expect(ran).toBe(true)
        const enter = () =>
            new (globalThis as any).PointerEvent("pointerenter", {
                pointerType: "mouse",
                isPrimary: true,
            })

        // Outside a scope the same listener fires
        const other = document.createElement("div")
        document.body.appendChild(other)
        const onOther = vi.fn()
        hover(other, onOther)
        other.dispatchEvent(enter())
        expect(onOther).toHaveBeenCalledTimes(1)

        scope.cancel()
        el.dispatchEvent(enter())
        expect(onStart).not.toHaveBeenCalled()
        el.remove()
        other.remove()
    })

    test("§92 the setup cleanup runs on cancel; a nested scope belongs to the outer", () => {
        const cleanup = vi.fn()
        const nested = vi.fn()
        const scope = scopeMotion(() => {
            scopeMotion(() => {
                addToScope(nested)
            })
            return cleanup
        })
        scope.cancel()
        expect(cleanup).toHaveBeenCalledTimes(1)
        expect(nested).toHaveBeenCalledTimes(1)
        expect(scope.state).toBe("cancelled")
    })

    test("C.17 animations started in a scope stop with it", async () => {
        const el = document.createElement("div")
        let controls: any
        const scope = scopeMotion(() => {
            controls = animate(el, { opacity: [0, 1] }, { duration: 10 })
        })
        await wait(50)
        scope.stop()
        // A render already scheduled may still write the stopped value.
        await wait(50)
        const opacity = el.style.opacity
        await wait(100)
        expect(el.style.opacity).toBe(opacity)
        expect(controls).toBeDefined()
    })
})
