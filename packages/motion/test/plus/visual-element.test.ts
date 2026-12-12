/**
 * Motion+ contract: VisualElement, HTMLVisualElement subclassing (FX),
 * visualElementStore, addStyleValue, adoptElement, styleEffect
 * (S50 C.1 to C.5, A.18). Acceptance tests #20 to #25.
 */
import {
    addStyleValue,
    adoptElement,
    animate,
    flushKeyframeResolvers,
    HTMLVisualElement,
    MotionGlobalConfig,
    motionValue,
    MotionValue,
    styleEffect,
    visualElementStore,
} from "motion"
import { manualTiming, step } from "./step"

manualTiming()

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Enough of a WAAPI Animation for the engine to start, time and finish it.
 */
function fakeAnimation(this: Element, _keyframes: any, options: any) {
    let resolve: VoidFunction
    const finished = new Promise<void>((r) => (resolve = r))
    const animation: any = {
        currentTime: 0,
        startTime: null,
        playbackRate: 1,
        playState: "running",
        finished,
        onfinish: null,
        effect: {
            getComputedTiming: () => ({
                duration: options?.duration,
                delay: options?.delay,
            }),
            getTiming: () => options,
            updateTiming: () => {},
            target: this,
        },
        cancel() {
            animation.playState = "idle"
        },
        finish() {
            animation.playState = "finished"
            resolve()
            animation.onfinish?.()
        },
        pause() {
            animation.playState = "paused"
        },
        play() {
            animation.playState = "running"
        },
        commitStyles() {},
        addEventListener() {},
        removeEventListener() {},
    }
    setTimeout(() => animation.finish(), (options?.duration ?? 0) + 10)
    return animation
}

const drawn = new Set(["x", "rotate", "opacity", "motionBlur.amount"])

/**
 * The FX canvas visual element, as Motion+ writes it (C.2).
 */
class CanvasVisualElement extends HTMLVisualElement {
    constructor(onUpdate: (latest: any) => void = () => {}) {
        super({
            props: { onUpdate },
            presenceContext: null,
            visualState: {
                latestValues: {},
                renderState: {
                    transform: {},
                    transformOrigin: {},
                    style: {},
                    vars: {},
                },
            },
        } as any)
    }

    addValue(key: string, value: MotionValue) {
        ;(value as any).owner = this
        super.addValue(key, value)
    }

    bind = (element: any, node: any, key: string, value: MotionValue) =>
        drawn.has(key)
            ? node.set(key, value)
            : addStyleValue(element, node, key, value)
}

const mountCanvas = () => {
    const element = document.createElement("div")
    document.body.appendChild(element)
    const onUpdate = vi.fn()
    const ve = new CanvasVisualElement(onUpdate)
    ve.mount(element)
    return { element, ve, onUpdate }
}

afterEach(() => {
    document.body.innerHTML = ""
    delete (Element.prototype as any).animate
})

describe("HTMLVisualElement subclass (FX)", () => {
    test("§63 the constructor touches no DOM", () => {
        const create = vi.spyOn(document, "createElement")
        const ve = new CanvasVisualElement()
        expect(create).not.toHaveBeenCalled()
        expect(ve.latestValues).toEqual({})
        expect(ve.presenceContext).toBeNull()
        create.mockRestore()
    })

    test("§64 bind is not called from the base constructor", () => {
        expect(() => new CanvasVisualElement()).not.toThrow()
    })

    test("#24/§66 mount registers in the store", () => {
        const el = document.createElement("div")
        expect(visualElementStore.get(el)).toBeUndefined()
        const ve = new CanvasVisualElement()
        ve.mount(el)
        expect(visualElementStore.get(el)).toBe(ve)
        expect(typeof (ve as any).scheduleRender).toBe("function")
    })

    test("#20 animate() drives the canvas visual element", async () => {
        const { element, ve, onUpdate } = mountCanvas()
        animate(
            element,
            { x: [0, 100], rotate: [0, 90], opacity: [1, 0] },
            { duration: 1, ease: "linear" }
        )
        await step(500)
        expect(Math.abs((ve.latestValues.x as number) - 50)).toBeLessThan(10)
        expect(Math.abs((ve.latestValues.rotate as number) - 45)).toBeLessThan(
            10
        )
        expect(
            Math.abs((ve.latestValues.opacity as number) - 0.5)
        ).toBeLessThan(0.1)
        expect(element.style.transform).toBe("")
        expect(element.style.opacity).toBe("")
        expect(onUpdate).toHaveBeenCalled()
        expect(onUpdate.mock.calls[0][0]).toBe(ve.latestValues)
        await step(600)
        expect(ve.latestValues.x).toBe(100)
        expect(ve.values.get("x")).toBeInstanceOf(MotionValue)
        expect(ve.getValue("x")!.get()).toBe(100)
    })

    test("#21 styles that are not drawn are still written", async () => {
        const { element } = mountCanvas()
        animate(
            element,
            { x: 10, backgroundColor: "#f00", "--hue": 20 } as any,
            { duration: 0 }
        )
        await step(50)
        expect(element.style.backgroundColor).toBe("rgb(255, 0, 0)")
        expect(element.style.getPropertyValue("--hue")).toBe("20")
        expect(element.style.transform).toBe("")
    })

    test("#22 dotted keys animate in latestValues only", async () => {
        const { element, ve } = mountCanvas()
        animate(element, { "motionBlur.amount": [0, 1] } as any, {
            duration: 1,
            ease: "linear",
        })
        await step(250)
        expect(
            Math.abs((ve.latestValues["motionBlur.amount"] as number) - 0.25)
        ).toBeLessThan(0.05)
        expect(element.getAttribute("style") || "").not.toContain("motionBlur")
    })

    test("#23 values of a visual element with onUpdate stay off WAAPI (real timing)", async () => {
        MotionGlobalConfig.useManualTiming = false
        const stub = vi.fn(fakeAnimation)
        ;(Element.prototype as any).animate = stub

        // A plain element does reach WAAPI with this stub...
        const plain = document.createElement("div")
        document.body.appendChild(plain)
        animate(plain, { opacity: 0 }, { duration: 0.2 })
        await wait(50)
        expect(stub).toHaveBeenCalled()
        stub.mockClear()

        // ...a canvas visual element's values don't.
        const { element, ve } = mountCanvas()
        animate(element, { opacity: 0, x: 100 }, { duration: 0.2 })
        await wait(400)
        expect(stub).not.toHaveBeenCalled()
        expect(ve.latestValues.opacity).toBe(0)
        expect(ve.latestValues.x).toBe(100)
        expect(element.style.transform).toBe("")
    })

    test("§70 an owner without an element keeps the value off WAAPI", async () => {
        MotionGlobalConfig.useManualTiming = false
        const stub = vi.fn(fakeAnimation)
        ;(Element.prototype as any).animate = stub
        const element = document.createElement("div")
        document.body.appendChild(element)
        const opacity = motionValue(1)
        ;(opacity as any).owner = { current: undefined, getProps: () => ({}) }
        animate(opacity, 0, { duration: 0.2 })
        await wait(400)
        expect(stub).not.toHaveBeenCalled()
        expect(opacity.get()).toBe(0)
    })

    test("§61 deleting an instance override restores the prototype method", () => {
        const { ve } = mountCanvas()
        const proto = Object.getPrototypeOf(ve)
        for (const key of [
            "getProps",
            "measureViewportBox",
            "addValue",
            "flush",
        ]) {
            const original = (ve as any)[key]
            expect([key, typeof original]).toEqual([key, "function"])
            ;(ve as any)[key] = () => "override"
            expect((ve as any)[key]()).toBe("override")
            delete (ve as any)[key]
            expect([key, (ve as any)[key]]).toEqual([key, original])
            expect(Object.prototype.hasOwnProperty.call(ve, key)).toBe(false)
            expect(typeof proto[key] === "function" || key in proto).toBe(true)
        }
    })

    test("C.1 getProps() override injects onUpdate; update() is callable", async () => {
        const element = document.createElement("div")
        const ve = new CanvasVisualElement()
        ve.mount(element)
        const onUpdate = vi.fn()
        const base = ve.getProps()
        ;(ve as any).getProps = () => ({ ...base, onUpdate })
        ;(ve as any).update?.(ve.getProps(), ve.presenceContext)
        animate(element, { x: [0, 10] }, { duration: 0.1 })
        await step(200)
        expect(onUpdate).toHaveBeenCalled()
    })

    test("C.1 addValue override sees every value the engine creates", async () => {
        const element = document.createElement("div")
        const ve = new CanvasVisualElement()
        ve.mount(element)
        const keys: string[] = []
        const proto = CanvasVisualElement.prototype.addValue
        ;(ve as any).addValue = function (key: string, value: MotionValue) {
            keys.push(key)
            return proto.call(this, key, value)
        }
        animate(element, { x: 10, opacity: 0.5 }, { duration: 0.1 })
        await step(200)
        expect(keys.sort()).toEqual(["opacity", "x"])
        delete (ve as any).addValue
    })

    test("C.1 flush override is called on each write", async () => {
        const element = document.createElement("div")
        const ve = new HTMLVisualElement({
            props: {},
            presenceContext: null,
            visualState: {
                latestValues: {},
                renderState: {
                    transform: {},
                    transformOrigin: {},
                    style: {},
                    vars: {},
                },
            },
        } as any)
        ve.mount(element)
        const flush = vi.fn()
        const original = (ve as any).flush
        ;(ve as any).flush = function (...args: any[]) {
            flush()
            return original.apply(this, args)
        }
        animate(element, { opacity: [1, 0.5] }, { duration: 0.1 })
        await step(200)
        expect(flush).toHaveBeenCalled()
        expect(element.style.opacity).toBe("0.5")
        delete (ve as any).flush
    })

    test("C.2 readValueFromInstance is called through the instance", async () => {
        const element = document.createElement("div")
        const ve = new CanvasVisualElement()
        const read = vi.fn((_el: HTMLElement, key: string) =>
            key === "rotate" ? 30 : undefined
        )
        ;(ve as any).readValueFromInstance = function (
            el: HTMLElement,
            key: string
        ) {
            const own = read(el, key)
            return own !== undefined
                ? own
                : HTMLVisualElement.prototype.readValueFromInstance.call(
                      this,
                      el,
                      key
                  )
        }
        ve.mount(element)
        animate(element, { rotate: 90 }, { duration: 1, ease: "linear" })
        await step(50)
        expect(read).toHaveBeenCalledWith(element, "rotate")
        expect(ve.latestValues.rotate as number).toBeGreaterThanOrEqual(30)
        expect(ve.latestValues.rotate as number).toBeLessThan(40)
    })
})

describe("visualElementStore and light nodes", () => {
    test("#24 animate() on a fresh element stores no scheduleRender", async () => {
        const el = document.createElement("div")
        expect(visualElementStore.get(el)).toBeUndefined()
        animate(el, { opacity: 0.5 }, { duration: 0.1 })
        await step(50)
        const node = visualElementStore.get(el)
        expect(node === undefined || !(node as any).scheduleRender).toBe(true)
    })

    test("#25 adoptElement moves a running animation to a visual element", async () => {
        const el = document.createElement("div")
        document.body.appendChild(el)
        animate(el, { opacity: [1, 0] }, { duration: 1, ease: "linear" })
        await step(250)
        expect(parseFloat(el.style.opacity)).toBeCloseTo(0.75, 1)
        const ve = new CanvasVisualElement()
        flushKeyframeResolvers()
        adoptElement(el, ve)
        ve.mount(el)
        expect(visualElementStore.get(el)).toBe(ve)
        const before = el.style.opacity
        await step(250)
        expect(
            Math.abs((ve.latestValues.opacity as number) - 0.5)
        ).toBeLessThan(0.05)
        expect(el.style.opacity).toBe(before)
    })

    test("C.5 adoptElement without a light node does nothing", () => {
        const el = document.createElement("div")
        const ve = new CanvasVisualElement()
        adoptElement(el, ve)
        expect(visualElementStore.get(el)).toBeUndefined()
    })

    test("A.18 styleEffect binds values back to style; unknown keys don't throw", async () => {
        const el = document.createElement("div")
        const x = motionValue(10)
        const opacity = motionValue(0.5)
        const blur = motionValue(1)
        let cancel: VoidFunction = () => {}
        expect(() => {
            cancel = styleEffect(el, {
                x,
                opacity,
                "motionBlur.amount": blur,
            } as any)
        }).not.toThrow()
        await step(50)
        expect(el.style.transform).toBe("translateX(10px)")
        expect(el.style.opacity).toBe("0.5")
        x.set(20)
        await step(50)
        expect(el.style.transform).toBe("translateX(20px)")
        cancel()
    })

    test("C.4 addStyleValue on a visual element's render node writes style", async () => {
        const el = document.createElement("div")
        const ve = new HTMLVisualElement({
            props: {},
            presenceContext: null,
            visualState: {
                latestValues: {},
                renderState: {
                    transform: {},
                    transformOrigin: {},
                    style: {},
                    vars: {},
                },
            },
        } as any)
        const nodes: any[] = []
        ;(ve as any).bind = (
            element: any,
            node: any,
            key: string,
            value: MotionValue
        ) => {
            nodes.push(node)
            return addStyleValue(element, node, key, value)
        }
        ve.mount(el)
        animate(el, { x: [0, 50], "--hue": [0, 10] } as any, { duration: 0.1 })
        await step(200)
        expect(nodes.length).toBeGreaterThan(0)
        expect(typeof nodes[0].set).toBe("function")
        expect(el.style.transform).toBe("translateX(50px)")
        expect(el.style.getPropertyValue("--hue")).toBe("10")
    })
})
