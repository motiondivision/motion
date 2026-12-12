import { animate, frame, motionValue, scopeMotion, stagger } from "motion"

const nextFrame = () =>
    new Promise<void>((resolve) => frame.postRender(() => resolve()))

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const linear = { defaultTransition: { ease: "linear" }, autoplay: false }

/**
 * The time a value starts moving: seeks a paused timeline in small steps.
 */
async function startOf(tl: any, value: any, step = 0.05) {
    const origin = value.get()
    for (let t = 0; t <= tl.duration + step; t += step) {
        tl.time = t
        await nextFrame()
        if (value.get() !== origin) return Math.round((t - step) * 100) / 100
    }
    return undefined
}

describe("timeline scheduling", () => {
    test("segments follow each other", () => {
        const a = motionValue(0)
        const b = motionValue(0)
        const tl = animate(
            [
                [a, 1, { duration: 0.5 }],
                [b, 1, { duration: 1 }],
            ],
            linear
        )
        expect(tl.duration).toBe(1.5)
    })

    test("relative, label and nested positions", () => {
        const v = () => motionValue(0)
        expect(
            animate(
                [
                    [v(), 1, { duration: 1 }],
                    [v(), 1, { duration: 1, at: "+0.5" }],
                    [v(), 1, { duration: 1, at: "-0.2" }],
                ],
                linear
            ).duration
        ).toBeCloseTo(3.3)
        expect(
            animate(
                [
                    [v(), 1, { duration: 1 }],
                    [v(), 1, { duration: 1, at: "<" }],
                ],
                linear
            ).duration
        ).toBe(1)

        const tl = animate(
            [
                [v(), 1, { duration: 1 }],
                "my-label",
                [v(), 1, { duration: 1 }],
                [v(), 1, { duration: 1, at: "my-label+0.5" }],
                { name: "reveal", at: 4 },
                [v(), 1, { duration: 1, at: "reveal" }],
                { name: "step-2", at: 0.25 },
            ],
            linear
        )
        expect(tl.getLabelTime("my-label")).toBe(1)
        expect(tl.getLabelTime("reveal")).toBe(4)
        expect(tl.getLabelTime("step-2")).toBe(0.25)
        expect(tl.getLabelTime("missing")).toBeUndefined()
        expect(tl.duration).toBe(5)

        const nested = animate(
            [
                [v(), 1, { duration: 1 }],
                {
                    sequence: [
                        [v(), 1, { duration: 1 }],
                        [v(), 1, { duration: 1, at: 0.2 }],
                    ],
                    at: "<",
                },
                [v(), 1, { duration: 1 }],
            ],
            linear
        )
        expect(nested.duration).toBeCloseTo(2.2)
    })

    test("staggered segments end after the last element", () => {
        document.body.innerHTML = "<ul><li></li><li></li><li></li></ul><p></p>"
        const tl = animate(
            [
                ["ul", { opacity: 1 }, { duration: 0.5 }],
                ["li", { x: [100, 0] }, { duration: 1, delay: stagger(0.05) }],
                ["p", { opacity: 0 }, { duration: 1 }],
            ],
            linear
        )
        expect(tl.duration).toBeCloseTo(2.6)
    })

    test("repeats and per-value durations", () => {
        const v = () => motionValue(0)
        expect(
            animate(
                [
                    [v(), 1, { duration: 1, repeat: 2 }],
                    [v(), 1, { duration: 1 }],
                ],
                linear
            ).duration
        ).toBe(4)
        expect(() =>
            animate([[v(), 1, { duration: 1, repeat: 20 }]], linear)
        ).toThrow("Repeat count too high")

        const o = { opacity: 0, x: 0 }
        expect(
            animate(
                [
                    [
                        o,
                        { opacity: 1, x: 100 },
                        { duration: 1, x: { duration: 2 } },
                    ],
                    [o, { opacity: 0 }, { duration: 1 }],
                ],
                linear
            ).duration
        ).toBe(3)
    })

    test("defaultTransition and the duration option", () => {
        const v = () => motionValue(0)
        expect(
            animate(
                [
                    [v(), 1],
                    [v(), 1],
                ],
                {
                    defaultTransition: { duration: 0.2 },
                    autoplay: false,
                }
            ).duration
        ).toBeCloseTo(0.4)
        const tl = animate(
            [[v(), 1, { duration: 1 }], "half", [v(), 1, { duration: 1 }]],
            { duration: 10, autoplay: false }
        )
        expect(tl.duration).toBe(10)
        expect(tl.getLabelTime("half")).toBe(5)
    })

    test("springs play for their own duration", () => {
        const o = { x: 0, y: 0 }
        const tl = animate(
            [
                [
                    o,
                    { x: [0, 100] },
                    { type: "spring", bounce: 0, duration: 0.5 },
                ],
                [o, { y: 1 }, { duration: 1 }],
            ],
            { autoplay: false }
        )
        expect(tl.duration).toBeCloseTo(1.5, 1)
        expect(() =>
            animate([[o, { x: [0, 100, 50] }, { type: "spring" }]])
        ).toThrow("Only two keyframes")
    })

    test("a spring defaultTransition plays element segments to the end", async () => {
        const a = document.createElement("div")
        const b = document.createElement("div")
        await animate(
            [
                [a, { x: [0, 20], y: [0, 20] }],
                [b, { scale: [1, 2] }],
            ],
            { defaultTransition: { type: "spring" } }
        )
        expect(a.style.transform).toBe("translateX(20px) translateY(20px)")
        expect(b.style.transform).toBe("scale(2)")
    })
})

describe("timeline values", () => {
    test("values hold before and after their segments", async () => {
        const a = motionValue(0)
        const b = motionValue(100)
        const tl = animate(
            [
                [a, 10, { duration: 1 }],
                [b, 0, { duration: 1 }],
                [a, 0, { duration: 1 }],
            ],
            linear
        )
        tl.time = 0.5
        await nextFrame()
        expect([a.get(), b.get()]).toEqual([5, 100])
        tl.time = 1.5
        await nextFrame()
        expect([a.get(), b.get()]).toEqual([10, 50])
        tl.time = 2.5
        await nextFrame()
        expect([a.get(), b.get()]).toEqual([5, 0])
    })

    test("colours in sequence", async () => {
        const c = motionValue("rgba(255, 0, 0, 1)")
        const o = { x: 0 }
        const tl = animate(
            [
                [o, { x: 100 }, { duration: 0.02 }],
                [c, "#444", { duration: 0.02 }],
            ],
            { defaultTransition: { ease: "linear" } }
        )
        await tl
        await nextFrame()
        // The final keyframe is committed as given, as in single animations
        expect(c.get()).toMatch(/^(#444|rgba\(68, 68, 68, 1\))$/)
        expect(o.x).toBe(100)
    })

    test("progress callbacks get colours", async () => {
        const log: string[] = []
        await animate([
            [(c: string) => log.push(c), ["#000", "#fff"], { duration: 0.05 }],
        ])
        expect(log[log.length - 2]).toMatch(/^rgba\(/)
        expect(log[log.length - 1]).toMatch(/^(#fff|rgba\(255, 255, 255, 1\))$/)
    })

    test("reduceMotion makes transforms instant", async () => {
        const element = document.createElement("div")
        const tl = animate(
            [[element, { x: 100, opacity: [1, 0] }, { duration: 10 }]],
            { defaultTransition: { reduceMotion: true } }
        )
        await nextFrame()
        await nextFrame()
        expect(element.style.transform).toBe("translateX(100px)")
        tl.stop()
    })
})

describe("timeline editing", () => {
    test("add, move and remove keep values in order", async () => {
        const o = { x: 0, scale: 1 }
        const tl = animate([[o, { x: 100 }, { duration: 1 }]], linear)
        const h = [o, { scale: 2 }, { duration: 1 }]
        expect(tl.add(h, 2)).toBe(tl)
        expect(tl.duration).toBe(3)
        tl.move(h, 0.5)
        expect(tl.duration).toBe(1.5)
        tl.time = 1
        await nextFrame()
        expect(o.scale).toBeCloseTo(1.5)
        tl.remove(h)
        expect(tl.duration).toBe(1)
        await nextFrame()
        expect(o.scale).toBe(1)
    })

    test("labels added at the end, and chaining", () => {
        const v = motionValue(0)
        const tl = animate([[v, 1, { duration: 1 }]], linear)
        expect(tl.add("outro")).toBe(tl)
        expect(tl.getLabelTime("outro")).toBe(1)
        expect(
            tl
                .add("a")
                .add([v, 0, { duration: 1 }])
                .call(() => {})
        ).toBe(tl)
        expect(tl.duration).toBe(2)
        tl.seek("outro-0.5")
        expect(tl.time).toBeCloseTo(0.5)
        tl.progress = 0.75
        expect(tl.time).toBeCloseTo(1.5)
        tl.time = 1
        expect(tl.progress).toBeCloseTo(0.5)
    })

    test("callbacks extend the duration and clear() empties", async () => {
        const v = motionValue(0)
        const tl = animate([[v, 10, { duration: 2 }]], linear)
        tl.call(() => {}, 5)
        expect(tl.duration).toBe(5)
        tl.time = 1
        await nextFrame()
        expect(v.get()).toBe(5)
        tl.clear()
        expect(tl.duration).toBe(0)
        await nextFrame()
        expect(v.get()).toBe(0)
    })

    test("keeps its playhead when changed while playing", async () => {
        const v = motionValue(0)
        const w = motionValue(0)
        const tl = animate([[v, 100, { duration: 2 }]], {
            defaultTransition: { ease: "linear" },
        })
        await wait(200)
        const before = tl.time
        tl.add([w, 100, { duration: 2 }], 0)
        expect(tl.time).toBeCloseTo(before, 1)
        await nextFrame()
        expect(w.get()).toBeGreaterThan(5)
        tl.stop()
    })

    test("single animations become timelines", async () => {
        const o = { x: 0, y: 0 }
        const a = animate(o, { x: 100 }, { duration: 1 })
        a.add([o, { y: 100 }, { duration: 1 }])
        expect(a.duration).toBe(2)
        a.stop()
    })

    test("nested timelines follow their changes", () => {
        const o = { a: 0, b: 0, c: 0 }
        const intro = animate([[o, { a: 1 }, { duration: 1 }]], {
            autoplay: false,
        })
        const page = animate([[o, { b: 1 }, { duration: 1 }]], {
            autoplay: false,
        })
        page.add(intro, "<")
        expect(page.duration).toBe(1)
        intro.add([o, { c: 1 }, { duration: 1 }])
        expect(page.duration).toBe(2)
    })

    test("doesn't play with autoplay: false", async () => {
        const v = motionValue(0)
        const tl = animate([[v, 1, { duration: 0.05 }]], { autoplay: false })
        await wait(100)
        expect(v.get()).toBe(0)
        tl.play()
        await tl
        expect(v.get()).toBe(1)
    })

    test("segments added later resolve in the scope root", async () => {
        document.body.innerHTML = `<div class="r"><p></p></div><p id="out"></p>`
        let tl: any
        const scope = scopeMotion(".r", () => {
            tl = animate([[motionValue(0), 1, { duration: 0.02 }]])
        })
        tl.add(["p", { opacity: 0.5 }, { duration: 0.02 }])
        await tl
        await nextFrame()
        expect(
            (document.querySelector(".r p") as HTMLElement).style.opacity
        ).toBe("0.5")
        expect(document.getElementById("out")!.style.opacity).toBe("")
        scope.cancel()
    })
})

describe("timeline playback", () => {
    test("callbacks fire on crossing, with direction", async () => {
        const log: number[] = []
        const v = motionValue(0)
        const tl = animate([[v, 1, { duration: 0.1 }]], {
            defaultTransition: { ease: "linear" },
        })
        tl.call((d: number) => log.push(d), 0.05)
        await tl
        expect(log).toEqual([1])
        tl.reverse()
        await tl
        expect(log).toEqual([1, -1])
    })

    test("callbacks don't fire when seeking", async () => {
        const fn = vi.fn()
        const tl = animate([[motionValue(0), 1, { duration: 2 }]], linear)
        tl.call(fn, 1)
        tl.time = 1.5
        await nextFrame()
        tl.seek(0.5)
        await nextFrame()
        expect(fn).not.toHaveBeenCalled()
    })

    test("callbacks at 0 fire when playback starts", async () => {
        const fn = vi.fn()
        const tl = animate([[motionValue(0), 1, { duration: 0.05 }]])
        tl.call(fn, 0)
        await tl
        expect(fn).toHaveBeenCalledTimes(1)
    })

    test("addPause() pauses at its label and play() continues", async () => {
        const cb = vi.fn()
        const v = motionValue(0)
        const tl = animate(
            [[v, 1, { duration: 0.2 }], { name: "step-2", at: 0.05 }],
            { defaultTransition: { ease: "linear" } }
        )
        tl.addPause("step-2", cb)
        await wait(150)
        expect(cb).toHaveBeenCalledTimes(1)
        expect(tl.time).toBeCloseTo(0.05, 3)
        expect(v.get()).toBeCloseTo(0.25, 2)
        tl.play()
        await tl
        expect(v.get()).toBe(1)
        expect(cb).toHaveBeenCalledTimes(1)
    })

    test("playTo() plays forwards and backwards to labels", async () => {
        const v = motionValue(0)
        const tl = animate(
            [
                [v, 1, { duration: 0.2 }],
                { name: "step-1", at: 0.05 },
                { name: "step-2", at: 0.15 },
            ],
            linear
        )
        tl.playTo("step-2")
        await wait(250)
        expect(tl.time).toBeCloseTo(0.15, 3)
        tl.playTo("step-1")
        await wait(200)
        expect(tl.time).toBeCloseTo(0.05, 3)
        expect(tl.speed).toBeLessThan(0)
    })

    test("onUpdate, onRepeat and onComplete", async () => {
        const times: number[] = []
        const onRepeat = vi.fn()
        const onComplete = vi.fn()
        await animate([[motionValue(0), 1, { duration: 0.05 }]], {
            repeat: 2,
            onUpdate: (t: number) => times.push(t),
            onRepeat,
            onComplete,
        })
        expect(onRepeat).toHaveBeenCalledTimes(2)
        expect(onComplete).toHaveBeenCalledTimes(1)
        expect(Math.max(...times)).toBeLessThanOrEqual(0.05)
    })

    test("later values start just before they move, on time", async () => {
        const a = motionValue(0)
        const b = motionValue(0)
        const c = motionValue(0)
        const tl = animate(
            [
                [a, 100, { duration: 0.1, ease: "linear" }],
                [b, 100, { duration: 0.2, ease: "linear", at: 0.4 }],
                [c, 100, { duration: 0.1, ease: "linear", at: 0.4 }],
            ],
            {}
        )
        expect([a.isAnimating(), b.isAnimating()]).toEqual([true, false])
        await wait(300)
        expect(b.isAnimating()).toBe(true)
        expect(b.get()).toBe(0)
        tl.pause()
        await wait(100)
        tl.play()
        await wait(200)
        // 0.5s into the timeline: halfway through b, c has finished.
        expect(b.get()).toBeGreaterThan(30)
        expect(b.get()).toBeLessThan(70)
        await tl
        expect([a.get(), b.get(), c.get()]).toEqual([100, 100, 100])
    })

    test("seeking starts values that haven't started", async () => {
        const v = motionValue(0)
        const tl = animate(
            [[v, 100, { duration: 1, ease: "linear", at: 1 }]],
            {}
        )
        tl.pause()
        tl.time = 1.5
        await nextFrame()
        expect(v.get()).toBe(50)
        await nextFrame()
        expect(v.get()).toBe(50)
        tl.play()
        await tl
        expect(v.get()).toBe(100)
    })

    test("onReverseComplete fires instead of onComplete", async () => {
        const onComplete = vi.fn()
        const onReverseComplete = vi.fn()
        const tl = animate([[motionValue(0), 1, { duration: 0.05 }]], {
            onComplete,
            onReverseComplete,
            autoplay: false,
        })
        tl.time = tl.duration
        tl.speed = -1
        tl.play()
        await tl
        expect(onReverseComplete).toHaveBeenCalledTimes(1)
        expect(onComplete).not.toHaveBeenCalled()
    })
})
