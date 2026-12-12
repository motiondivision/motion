import { hover, inView, resize, scroll } from "motion"

if (typeof (globalThis as any).PointerEvent === "undefined") {
    ;(globalThis as any).PointerEvent = class extends MouseEvent {
        pointerType: string
        constructor(type: string, init: any = {}) {
            super(type, init)
            this.pointerType = init.pointerType ?? "mouse"
        }
    }
}

const enter = (el: Element, pointerType = "mouse") =>
    el.dispatchEvent(new PointerEvent("pointerenter", { pointerType }))
const leave = (el: Element, pointerType = "mouse") =>
    el.dispatchEvent(new PointerEvent("pointerleave", { pointerType }))

const div = () => document.body.appendChild(document.createElement("div"))

afterEach(() => {
    document.body.innerHTML = ""
})

describe("hover", () => {
    test("starts and ends with pointer events, ignoring touch", () => {
        const el = div()
        const log: string[] = []
        hover(el, (element, event) => {
            log.push("start:" + (element === el) + ":" + event.type)
            return (end) => log.push("end:" + end.type)
        })

        enter(el, "touch")
        leave(el, "touch")
        expect(log).toEqual([])

        enter(el)
        enter(el)
        leave(el, "touch")
        leave(el)
        expect(log).toEqual(["start:true:pointerenter", "end:pointerleave"])
    })

    test("once fires one start per element", () => {
        const [a, b] = [div(), div()]
        const starts: Element[] = []
        hover([a, b], (element) => void starts.push(element), { once: true })
        enter(a)
        leave(a)
        enter(a)
        enter(b)
        expect(starts).toEqual([a, b])
    })

    test("cancel removes active handlers without calling end", () => {
        const el = div()
        const end = vi.fn()
        const start = vi.fn(() => end)
        const cancel = hover(el, start)
        enter(el)
        cancel()
        leave(el)
        enter(el)
        expect(start).toHaveBeenCalledTimes(1)
        expect(end).not.toHaveBeenCalled()
    })
})

describe("inView", () => {
    const instances: MockObserver[] = []

    class MockObserver {
        observed = new Set<Element>()
        constructor(
            public callback: IntersectionObserverCallback,
            public options: IntersectionObserverInit
        ) {
            instances.push(this)
        }
        observe(element: Element) {
            this.observed.add(element)
        }
        unobserve(element: Element) {
            this.observed.delete(element)
        }
        disconnect() {
            this.observed.clear()
        }
        trigger(target: Element, isIntersecting: boolean, ratio = 1) {
            this.callback(
                [
                    {
                        target,
                        isIntersecting,
                        intersectionRatio: ratio,
                    } as IntersectionObserverEntry,
                ],
                this as any
            )
        }
    }

    /**
     * Observers are pooled by options for the life of the module: a margin
     * of its own gives each test fresh observers.
     */
    let margin = ""
    let id = 0
    const original = (window as any).IntersectionObserver
    beforeEach(() => {
        margin = ++id + "px"
        instances.length = 0
        ;(window as any).IntersectionObserver = MockObserver
    })
    afterEach(() => {
        ;(window as any).IntersectionObserver = original
    })

    test("calls with the same options share one observer", () => {
        const [a, b] = [div(), div()]
        const stopA = inView(a, () => {}, { margin })
        const stopB = inView(b, () => {}, { margin })
        inView(a, () => {}, { margin, amount: "all" })
        expect(instances.length).toBe(2)
        expect(instances[0].options.threshold).toBe(0)
        expect(instances[1].options.threshold).toBe(1)
        expect([...instances[0].observed]).toEqual([a, b])
        stopA()
        stopB()
        expect(instances[0].observed.size).toBe(0)
    })

    test("enter and leave alternate when a leave callback is returned", () => {
        const el = div()
        const log: string[] = []
        inView(
            el,
            () => {
                log.push("enter")
                return () => log.push("leave")
            },
            { margin }
        )
        const [io] = instances
        io.trigger(el, false)
        io.trigger(el, true)
        io.trigger(el, true)
        io.trigger(el, false)
        io.trigger(el, true)
        expect(log).toEqual(["enter", "leave", "enter"])
    })

    test("a numeric amount needs that ratio", () => {
        const el = div()
        const log: string[] = []
        inView(
            el,
            () => {
                log.push("enter")
                return () => log.push("leave")
            },
            { margin, amount: 0.5 }
        )
        const [io] = instances
        io.trigger(el, true, 0.2)
        io.trigger(el, true, 0.5)
        io.trigger(el, true, 0.4)
        expect(log).toEqual(["enter", "leave"])
    })

    test("stop before entering means no call", () => {
        const el = div()
        const onStart = vi.fn()
        inView(el, onStart, { margin })()
        expect(instances[0].observed.size).toBe(0)
    })

    test("is a no-op without IntersectionObserver", () => {
        delete (window as any).IntersectionObserver
        expect(() => inView(div(), () => {})()).not.toThrow()
    })
})

describe("resize", () => {
    const instances: MockResizeObserver[] = []

    class MockResizeObserver {
        observed = new Set<Element>()
        disconnected = false
        constructor(public callback: ResizeObserverCallback) {
            instances.push(this)
        }
        observe(element: Element) {
            this.observed.add(element)
        }
        unobserve(element: Element) {
            this.observed.delete(element)
        }
        disconnect() {
            this.disconnected = true
        }
    }

    beforeEach(() => {
        instances.length = 0
        ;(window as any).ResizeObserver = MockResizeObserver
    })
    afterEach(() => {
        delete (window as any).ResizeObserver
    })

    test("one observer for every element, stopped when unused", () => {
        const elements = Array.from({ length: 10 }, div)
        const stops = elements.map((el) => resize(el, () => {}))
        const second = resize(elements[0], () => {})
        expect(instances.length).toBe(1)
        expect(instances[0].observed.size).toBe(10)

        stops[0]()
        expect(instances[0].observed.has(elements[0])).toBe(true)
        second()
        expect(instances[0].observed.has(elements[0])).toBe(false)

        stops.forEach((stop) => stop())
        expect(instances[0].disconnected).toBe(true)
    })

    test("calls back synchronously with the border box, read lazily", () => {
        const el = div()
        const sizes: number[] = []
        resize(el, (element, info) => {
            expect(element).toBe(el)
            sizes.push(info.width, info.height)
        })
        instances[0].callback(
            [
                {
                    target: el,
                    borderBoxSize: [{ inlineSize: 300, blockSize: 50 }],
                } as any,
            ],
            instances[0] as any
        )
        expect(sizes).toEqual([300, 50])
    })

    test("tracks the viewport", () => {
        const widths: number[] = []
        const stop = resize((info) => widths.push(info.width))
        window.dispatchEvent(new Event("resize"))
        stop()
        window.dispatchEvent(new Event("resize"))
        expect(widths).toEqual([window.innerWidth])
    })
})

describe("scroll", () => {
    test("stop is idempotent", () => {
        const stop = scroll(() => {})
        stop()
        expect(stop).not.toThrow()
    })
})
