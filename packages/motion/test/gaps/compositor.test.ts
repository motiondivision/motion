import { animate, cubicBezier, easeInOut } from "motion"
import { fakeAnimation } from "../plus/fake-waapi"

/**
 * The WAAPI animation an element's transforms compose into, as Motion 15
 * builds it (waapi/transforms/TransformAnimation.ts): values with their
 * own durations and easings share one compact timeline from the first
 * start to the last end, values that end early finish without a rebuild,
 * opacity in a call that animates a transform shares the animation, and
 * speed changes and seeks retime it rather than rebuild it.
 */

interface Call {
    keyframes: any
    options: any
    animation: any
}

let calls: Call[] = []

beforeEach(() => {
    calls = []
    ;(Element.prototype as any).animate = function (
        this: Element,
        keyframes: any,
        options: any
    ) {
        const animation = fakeAnimation.call(this, keyframes, options)
        calls.push({ keyframes, options, animation })
        return animation
    }
})
afterEach(() => {
    delete (Element.prototype as any).animate
})

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const transformCalls = () => calls.filter((c) => c.keyframes?.transform)

const box = () => {
    const div = document.createElement("div")
    document.body.appendChild(div)
    return div
}

const read = (transform: string, fn: string) => {
    const match = new RegExp(`${fn}\\(([-\\d.e]+)`).exec(transform)
    return match ? parseFloat(match[1]) : fn === "scale" ? 1 : 0
}

/** The offset of each keyframe (evenly spaced if none are given). */
const offsetsOf = ({ keyframes }: Call) => {
    const n = keyframes.transform.length
    return keyframes.offset || keyframes.transform.map((_: any, i: number) => i / (n - 1))
}

const bezier = cubicBezier(0.2, 0.8, 0.4, 1)
const progress = (t: number, d: number) => Math.min(1, t / d)

/**
 * x 10 s linear, scale 7 s easeInOut and rotate 13 s on a bezier: each
 * keyframe of the composed animation is exactly where each value is.
 */
const expectMixed = (call: Call) => {
    const total = call.options.duration * (call.options.iterations || 1)
    expect(Math.abs(total - 13000)).toBeLessThan(2)
    const frames: string[] = call.keyframes.transform
    // Motion 15 builds 26.
    expect(frames.length).toBeGreaterThan(8)
    expect(frames.length).toBeLessThanOrEqual(32)
    const offsets = offsetsOf(call)
    frames.forEach((frame, i) => {
        const t = offsets[i] * 13000
        expect(read(frame, "translateX")).toBeCloseTo(400 * progress(t, 10000), 0)
        expect(read(frame, "scale")).toBeCloseTo(
            1 + 0.5 * easeInOut(progress(t, 7000)),
            2
        )
        expect(read(frame, "rotate")).toBeCloseTo(
            180 * bezier(progress(t, 13000)),
            0
        )
    })
}

const mixed = {
    x: { duration: 10, ease: "linear" },
    scale: { duration: 7, ease: "easeInOut" },
    rotate: { duration: 13, ease: [0.2, 0.8, 0.4, 1] },
} as const

describe("compositor: mixed per-value timing", () => {
    test("one call composes one compact animation over the longest value", async () => {
        const div = box()
        animate(div, { x: 400, scale: [1, 1.5], rotate: 180 }, mixed as any)
        await wait(20)
        expect(transformCalls().length).toBe(1)
        expectMixed(transformCalls()[0])
    })

    test("separate calls compose the same way", async () => {
        const div = box()
        animate(div, { x: 400 }, mixed.x as any)
        animate(div, { scale: [1, 1.5] }, mixed.scale as any)
        animate(div, { rotate: 180 }, mixed.rotate as any)
        await wait(20)
        expect(transformCalls().length).toBe(1)
        expectMixed(transformCalls()[0])
    })

    test("same keyframe offsets with different easings keep each exact easing where one value moves", async () => {
        const div = box()
        animate(
            div,
            { x: [0, 100, 100], y: [0, 0, 50] },
            { x: { duration: 1, ease: "easeOut" }, y: { duration: 1, ease: "easeIn" } } as any
        )
        await wait(20)
        const [call] = transformCalls()
        expect(call.keyframes.transform.length).toBe(3)
        expect(call.keyframes.easing.slice(0, 2)).toEqual(["ease-out", "ease-in"])
    })

    test("values that end early finish on time without a rebuild", async () => {
        const div = box()
        const ended: Record<string, number> = {}
        const start = performance.now()
        const track = (name: string) => () => (ended[name] = performance.now() - start)
        animate(div, { x: 100 }, { duration: 0.15, ease: "linear" }).then(track("x"))
        animate(div, { scale: 2 }, { duration: 0.06, ease: "easeInOut" }).then(track("scale"))
        animate(div, { rotate: 90 }, { duration: 0.3, ease: "easeOut" }).then(track("rotate"))
        await wait(500)
        expect(transformCalls().length).toBe(1)
        expect(ended.scale).toBeGreaterThan(50)
        expect(ended.scale).toBeLessThan(130)
        expect(ended.x).toBeGreaterThan(140)
        expect(ended.x).toBeLessThan(250)
        expect(ended.rotate).toBeGreaterThan(290)
    })

    test("a delayed value shares the timeline, holding its first keyframe", async () => {
        const div = box()
        animate(div, { x: 100 }, { duration: 1, ease: "linear" })
        animate(div, { y: 100 }, { duration: 1, delay: 0.5, ease: "linear" })
        await wait(20)
        expect(transformCalls().length).toBe(1)
        const [call] = transformCalls()
        expect(Math.abs(call.options.duration - 1500)).toBeLessThan(2)
        const offsets = offsetsOf(call)
        const frames: string[] = call.keyframes.transform
        const half = offsets.findIndex((o: number) => Math.abs(o - 1 / 3) < 0.001)
        expect(read(frames[half], "translateX")).toBeCloseTo(50, 0)
        expect(read(frames[half], "translateY")).toBeCloseTo(0, 0)
        expect(frames.length).toBe(4)
    })
})

describe("compositor: opacity", () => {
    test("opacity in a call that animates a transform shares its animation", async () => {
        const div = box()
        animate(div, { x: 400, opacity: [1, 0.2] }, { duration: 1, ease: "linear" })
        await wait(20)
        expect(calls.length).toBe(1)
        expect(calls[0].keyframes.transform.length).toBe(2)
        expect(calls[0].keyframes.opacity).toEqual([1, 0.2])
    })

    test("opacity alone keeps an animation of its own", async () => {
        const div = box()
        animate(div, { opacity: [1, 0.2] }, { duration: 1 })
        await wait(20)
        expect(calls.length).toBe(1)
        expect(calls[0].keyframes.transform).toBe(undefined)
    })
})

describe("compositor: retiming", () => {
    test("a speed change retimes the running animation", async () => {
        const div = box()
        const animation = animate(div, { x: 100, y: 50 }, { duration: 1, ease: "linear" })
        await wait(100)
        animation.speed = 2
        await wait(20)
        expect(transformCalls().length).toBe(1)
        expect(transformCalls()[0].animation.playbackRate).toBe(2)
    })

    test("a seek retimes the running animation", async () => {
        const div = box()
        const animation = animate(div, { x: 100, y: 50 }, { duration: 1, ease: "linear" })
        await wait(100)
        animation.time = 0.5
        await wait(20)
        expect(transformCalls().length).toBe(1)
        const { startTime } = transformCalls()[0].animation
        expect(Math.abs(performance.now() - startTime - 520)).toBeLessThan(30)
    })
})

describe("compositor: as Motion 15 plays it", () => {
    test("values with one timing and easing ease the whole animation", async () => {
        const div = box()
        animate(div, { x: 100, rotate: 45 }, { duration: 1, ease: "easeOut" })
        await wait(20)
        const [call] = transformCalls()
        expect(call.options.easing).toBe("ease-out")
        expect(call.keyframes.easing).toBe(undefined)
    })

    test("paused and seeked before it starts, it shows the seek inline", async () => {
        const div = box()
        const animation = animate(div, { x: 100 }, { duration: 1, ease: "linear" })
        animation.pause()
        animation.time = 0.5
        await wait(50)
        expect(div.style.transform).toBe("translateX(50px)")
    })
})
