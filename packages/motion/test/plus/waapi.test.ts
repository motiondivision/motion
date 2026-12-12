/**
 * Motion+ contract with a stubbed WAAPI (jsdom has none): onUpdate moves
 * compositor values to the main thread, NativeAnimation,
 * NativeAnimationWrapper, liveValue (S50 C.1 §59/§60, C.6, C.8).
 */
import {
    animate,
    cancelFrame,
    frame,
    HTMLVisualElement,
    NativeAnimation,
    NativeAnimationWrapper,
    spring,
    supportsFlags,
} from "motion"
import { fakeAnimation } from "./fake-waapi"

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const createVisualElement = (props: any = {}) =>
    new HTMLVisualElement({
        props,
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

let stub: ReturnType<typeof vi.fn>

beforeEach(() => {
    stub = vi.fn(fakeAnimation)
    ;(Element.prototype as any).animate = stub
    supportsFlags.linearEasing = true
})
afterEach(() => {
    delete (Element.prototype as any).animate
    delete supportsFlags.linearEasing
    document.body.innerHTML = ""
})

describe("onUpdate and the compositor", () => {
    test("§60 update() with a new onUpdate moves WAAPI values to the main thread", async () => {
        const element = document.createElement("div")
        document.body.appendChild(element)
        const ve = createVisualElement()
        ve.mount(element)
        animate(element, { opacity: [1, 0] }, { duration: 1, ease: "linear" })
        await wait(50)
        expect(stub).toHaveBeenCalled()
        const before = ve.latestValues.opacity

        const onUpdate = vi.fn()
        const base = ve.getProps()
        ;(ve as any).getProps = () => ({ ...base, onUpdate })
        ;(ve as any).update?.(ve.getProps(), ve.presenceContext)

        await wait(150)
        const a = ve.latestValues.opacity as number
        await wait(150)
        const b = ve.latestValues.opacity as number
        expect(a).not.toBe(before)
        expect(b).toBeLessThan(a)
        expect(b).toBeGreaterThan(0)
        expect(onUpdate).toHaveBeenCalled()
    })

    test("§60 also for transforms on the compositor", async () => {
        const element = document.createElement("div")
        document.body.appendChild(element)
        const ve = createVisualElement()
        ve.mount(element)
        animate(element, { x: [0, 100] }, { duration: 1, ease: "linear" })
        await wait(50)
        const onUpdate = vi.fn()
        const base = ve.getProps()
        ;(ve as any).getProps = () => ({ ...base, onUpdate })
        ;(ve as any).update?.(ve.getProps(), ve.presenceContext)
        await wait(150)
        const a = ve.latestValues.x as number
        await wait(150)
        const b = ve.latestValues.x as number
        expect(b).toBeGreaterThan(a)
        expect(b).toBeLessThan(100)
    })

    test("§59 onUpdate is called with latestValues at most once per frame", async () => {
        const element = document.createElement("div")
        let calls = 0
        let frames = 0
        const countFrame = () => frames++
        const ve = createVisualElement({
            onUpdate: (latest: any) => {
                calls++
                expect(latest).toBe(ve.latestValues)
            },
        })
        ve.mount(element)
        frame.update(countFrame, true)
        animate(
            element,
            { x: [0, 100], opacity: [1, 0], scale: [1, 2] },
            { duration: 0.2 }
        )
        await wait(300)
        cancelFrame(countFrame)
        expect(calls).toBeGreaterThan(3)
        expect(calls).toBeLessThanOrEqual(frames + 1)
        // values with an onUpdate owner stay off WAAPI
        expect(stub).not.toHaveBeenCalled()
    })

    test("C.6 animation.liveValue gives the value shown on the compositor", async () => {
        const element = document.createElement("div")
        document.body.appendChild(element)
        const ve = createVisualElement()
        ve.mount(element)
        animate(
            element,
            { x: [0, 100], opacity: [0, 1] },
            { duration: 1, ease: "linear" }
        )
        await wait(100)
        for (const key of ["x", "opacity"]) {
            const animation: any = ve.getValue(key)?.animation
            expect([key, typeof animation?.liveValue]).toEqual([
                key,
                "function",
            ])
        }
        const x = parseFloat(ve.getValue("x")!.animation!.liveValue())
        expect(x).toBeGreaterThan(0)
        expect(x).toBeLessThan(100)
    })
})

describe("NativeAnimation", () => {
    test("§75 starts WAAPI on a pseudo-element; single value; ms timing", async () => {
        const root = document.documentElement
        const animation = new NativeAnimation({
            element: root,
            name: "opacity",
            pseudoElement: "::view-transition-new(card)",
            keyframes: [0, 1],
            duration: 500,
        } as any)
        expect(stub).toHaveBeenCalledTimes(1)
        const [keyframes, options] = stub.mock.calls[0]
        expect(JSON.stringify(keyframes)).toContain("opacity")
        expect(options.pseudoElement).toBe("::view-transition-new(card)")
        expect(options.duration).toBe(500)
        expect(typeof animation.stop).toBe("function")
        expect(animation.finished).toBeInstanceOf(Promise)
        await animation.finished
    })

    test("§75 a single keyframe animates from the current value", () => {
        new NativeAnimation({
            element: document.documentElement,
            name: "opacity",
            pseudoElement: "::view-transition-new(card)",
            keyframes: 1,
            duration: 300,
        } as any)
        const [keyframes] = stub.mock.calls[0]
        const list = Array.isArray(keyframes)
            ? keyframes
            : (keyframes as any).opacity
        expect(JSON.stringify(list)).toContain("1")
    })

    test("§75 springs (function or name) become a linear() easing", () => {
        for (const type of [spring, "spring"]) {
            stub.mockClear()
            new NativeAnimation({
                element: document.documentElement,
                name: "transform",
                pseudoElement: "::view-transition-group(card)",
                keyframes: ["none", "translateX(10px)"],
                type,
                bounce: 0.3,
            } as any)
            const [, options] = stub.mock.calls[0]
            expect(options.easing).toMatch(/^linear\(/)
            expect(options.duration).toBeGreaterThan(0)
        }
    })

    test("§76 NativeAnimationWrapper wraps a running animation", async () => {
        const native = fakeAnimation.call(document.documentElement, [], {
            duration: 200,
        })
        const wrapper = new NativeAnimationWrapper(native)
        expect(stub).not.toHaveBeenCalled()
        native.currentTime = 100
        expect(wrapper.time).toBeCloseTo(0.1)
        wrapper.time = 0.15
        expect(native.currentTime).toBeCloseTo(150)
        await wrapper.finished
    })
})
