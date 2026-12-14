import { animate, frame, inertia, mix, motionValue, steps } from "motion"
import { vi } from "vitest"

/**
 * animate() and motion values, as in Motion 15. Expected values come from
 * running Motion 15 side by side (probes in /home/user/rw/eval).
 */

const nextFrame = () =>
    new Promise<void>((resolve) => frame.postRender(() => resolve()))
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const round = (v: any) => Math.round(v * 1000) / 1000

/** The value of `mv` with its animation paused at each of `times`. */
const sample = async (from: any, to: any, options: any, times: number[]) => {
    const mv = motionValue(from)
    const animation = animate(mv, to, options)
    animation.pause()
    const out: any[] = []
    for (const t of times) {
        animation.time = t
        await nextFrame()
        out.push(typeof mv.get() === "number" ? round(mv.get()) : mv.get())
    }
    return out
}

const spyWarn = () => vi.spyOn(console, "warn").mockImplementation(() => {})

afterEach(() => vi.restoreAllMocks())

describe("H3: default easing of 3+ keyframes", () => {
    test("each segment eases out", async () => {
        expect(
            await sample(0, [0, 100, 50], { duration: 1 }, [0.1, 0.25, 0.75])
        ).toEqual([30.837, 68.464, 65.768])
    })

    test("with times", async () => {
        expect(
            await sample(
                0,
                [0, 100, 50],
                { duration: 1, times: [0, 0.2, 1] },
                [0.1, 0.25, 0.5, 0.75]
            )
        ).toEqual([68.464, 94.893, 72.973, 56.966])
    })

    test("with a wildcard in the middle", async () => {
        expect(
            await sample(30, [0, null, 100], { duration: 1 }, [0.75])
        ).toEqual([68.464])
    })

    test("explicit ease arrays are unchanged", async () => {
        expect(
            await sample(
                0,
                [0, 100, 50],
                { duration: 1, ease: ["easeIn", "linear"] },
                [0.1, 0.25]
            )
        ).toEqual([6.228, 31.536])
    })
})

describe("M3: time with a delay", () => {
    test("reads 0 during the delay, then the time since it ended", async () => {
        const mv = motionValue(0)
        const animation = animate(mv, 100, { duration: 1, delay: 0.5 })
        await nextFrame()
        expect(animation.time).toBe(0)
        await wait(250)
        expect(animation.time).toBe(0)
        await wait(500)
        expect(animation.time).toBeGreaterThan(0.2)
        expect(animation.time).toBeLessThan(0.4)
        animation.stop()
    })

    test("is set from the start, delay included", async () => {
        const read = async (t: number) => {
            const mv = motionValue(0)
            const animation = animate(mv, 100, {
                duration: 1,
                delay: 0.5,
                ease: "linear",
            })
            animation.pause()
            animation.time = t
            await nextFrame()
            return [
                round(animation.time),
                round(mv.get()),
                animation.state,
            ]
        }
        expect(await read(0.25)).toEqual([0, 0, "paused"])
        expect(await read(0.75)).toEqual([0.25, 25, "paused"])
        expect(await read(1.25)).toEqual([0.75, 75, "paused"])
        expect(await read(2)).toEqual([1.5, 100, "paused"])
    })
})

describe("M4: inertia", () => {
    test("timeConstant defaults to 325", () => {
        const g = inertia({ keyframes: [0], velocity: 500 })
        expect([0, 100, 300, 1000].map((t) => round(g.next(t).value))).toEqual(
            [0, 105.943, 241.082, 381.56]
        )
    })

    test("to the current value does nothing", async () => {
        const mv = motionValue(0)
        const animation = animate(mv, 0, { type: "inertia", velocity: 500 })
        await wait(100)
        expect(mv.get()).toBe(0)
        expect(animation.state).toBe("finished")
        expect(animation.duration).toBe(0)
    })

    test("a tween to the current value finishes at once", async () => {
        const mv = motionValue(0)
        const animation = animate(mv, 0, { duration: 1 })
        await wait(50)
        expect(animation.state).toBe("finished")
        expect(animation.duration).toBe(0)
    })

    test("a spring to the current value with velocity still moves", async () => {
        const mv = motionValue(0)
        animate(mv, 0, { type: "spring", velocity: 500 })
        await wait(100)
        expect(mv.get()).toBeGreaterThan(10)
    })

    test("a single keyframe from the value still moves", async () => {
        const mv = motionValue(0)
        animate(mv, [0], { type: "inertia", velocity: 500 })
        await wait(100)
        expect(mv.get()).toBeGreaterThan(50)
    })
})

describe("M5: subjects that resolve to nothing", () => {
    test.each([null, undefined])("animate(%s) returns no-op controls", async (subject) => {
        const animation = animate(subject as any, { x: 100 })
        expect(animation.duration).toBe(0)
        expect(typeof animation.then).toBe("function")
        animation.play()
        animation.pause()
        animation.time = 1
        animation.stop()
        animation.cancel()
        animation.complete()
        expect(animation.state).toBe("idle")
        await animation
    })

    test("an empty sequence finishes", async () => {
        await animate([])
    })
})

describe("M6: dev errors", () => {
    test("a value an object doesn't have needs keyframes", () => {
        expect(() => animate({}, { x: 100 } as any)).toThrow(
            `"x" can't be read from the animated subject. Provide [from, to] keyframes.`
        )
        expect(() => animate({}, { x: [0, 100] } as any)).not.toThrow()
    })

    test("animate.addEffect() needs test() and read()", () => {
        expect(() => (animate as any).addEffect({})).toThrow(
            "Effects passed to animate.addEffect() need test() and read()"
        )
    })
})

describe("M7: MotionValue members", () => {
    test("getPrevious()", () => {
        const v = motionValue(0)
        v.set(1)
        v.set(1)
        v.set(2)
        expect((v as any).getPrevious()).toBe(1)
    })

    test("clearListeners()", () => {
        const v = motionValue(0)
        const calls: any[] = []
        v.on("change", (x) => calls.push(x))
        v.on("change", (x) => calls.push(x))
        v.on("animationStart", () => calls.push("start"))
        ;(v as any).clearListeners()
        v.set(5)
        animate(v, 10, { duration: 0.1 })
        expect(calls).toEqual([])
    })

    test("onChange(callback) subscribes, with a deprecation warning once", () => {
        const warn = spyWarn()
        const v = motionValue(0)
        const calls: number[] = []
        const off = (v as any).onChange((x: number) => calls.push(x))
        ;(v as any).onChange(() => {})
        v.set(1)
        off()
        v.set(2)
        expect(calls).toEqual([1])
        const deprecations = warn.mock.calls.filter((c) =>
            String(c[0]).includes(
                'value.onChange(callback) is deprecated. Switch to value.on("change", callback).'
            )
        )
        expect(deprecations.length).toBe(1)
    })

    test("hasAnimated and updatedAt", async () => {
        const v = motionValue(0)
        expect((v as any).hasAnimated).toBe(false)
        expect(typeof (v as any).updatedAt).toBe("number")
        animate(v, 1, { duration: 0.05 })
        expect((v as any).hasAnimated).toBe(true)
    })
})

describe("L1/L6: paused at or past the end", () => {
    test("a colour shows its mixed form and stays paused", async () => {
        expect(
            await sample("#f00", "#00f", { duration: 1 }, [1, 1.5])
        ).toEqual(["rgba(0, 0, 255, 1)", "rgba(0, 0, 255, 1)"])
    })

    test("steps() shows its last step", async () => {
        expect(
            await sample(0, 100, { duration: 1, ease: steps(4) }, [1, 3])
        ).toEqual([75, 75])
    })

    test("finishing shows the final keyframe", async () => {
        const mv = motionValue("#f00")
        await animate(mv, "#00f", { duration: 0.05 })
        expect(mv.get()).toBe("#00f")
        const n = motionValue(0)
        await animate(n, 100, { duration: 0.05, ease: steps(4) })
        expect(n.get()).toBe(100)
    })
})

describe("L2: stopped and interrupted animations", () => {
    test("stop() leaves state idle and the value not animating", async () => {
        const mv = motionValue(0)
        const animation = animate(mv, 100, { duration: 1 })
        await wait(50)
        animation.stop()
        expect(animation.state).toBe("idle")
        expect(mv.isAnimating()).toBe(false)
    })

    test("an interrupted animation is idle", async () => {
        const mv = motionValue(0)
        const a = animate(mv, 100, { duration: 1 })
        await wait(50)
        const b = animate(mv, 0, { duration: 1 })
        await nextFrame()
        expect(a.state).toBe("idle")
        expect(b.state).toBe("running")
        b.stop()
    })

    test("stop() after finishing is idle", async () => {
        const mv = motionValue(0)
        const animation = animate(mv, 100, { duration: 0.05 })
        await animation
        expect(animation.state).toBe("finished")
        animation.stop()
        expect(animation.state).toBe("idle")
    })

    test("cancel() leaves the value not animating", async () => {
        const mv = motionValue(0)
        const events: string[] = []
        mv.on("animationCancel", () => events.push("cancel"))
        mv.on("animationComplete", () => events.push("complete"))
        const animation = animate(mv, 100, { duration: 1 })
        await wait(50)
        animation.cancel()
        expect(mv.get()).toBe(0)
        expect(mv.isAnimating()).toBe(false)
        expect(animation.state).toBe("idle")
        expect(events).toEqual([])
    })
})

describe("L3: values that can't animate on raw motion values", () => {
    const notAnimatable = (v: string) =>
        `"${v}" is not an animatable value`

    test.each([
        ["transparent", "#f00", "transparent"],
        ["none", "10px 10px 20px rgba(0,0,0,0.5)", "none"],
        ["0", "100", "100"],
        ["0", "none", "none"],
        ["10px", "auto", "auto"],
    ])("%s to %s changes at once with a warning", async (from, to, bad) => {
        const warn = spyWarn()
        const mv = motionValue(from)
        const animation = animate(mv, to, { duration: 1 })
        expect(mv.get()).toBe(to)
        expect(animation.duration).toBe(0)
        expect(
            warn.mock.calls.some((c) => String(c[0]).includes(notAnimatable(bad)))
        ).toBe(true)
    })

    test.each([
        ["block", "none"],
        ["none", "block"],
        ["visible", "hidden"],
        ["a", "b"],
        ["var(--a)", "var(--b)"],
    ])("%s to %s changes at once, silently", async (from, to) => {
        const warn = spyWarn()
        const mv = motionValue(from)
        const animation = animate(mv, to, { duration: 1 })
        expect(mv.get()).toBe(to)
        expect(animation.duration).toBe(0)
        expect(warn).not.toHaveBeenCalled()
    })

    test("mismatched complex strings switch at the start", async () => {
        spyWarn()
        expect(
            await sample("0px 0px", "10px 10px 10px", { duration: 1 }, [0, 0.4, 1])
        ).toEqual(["0px 0px", "10px 10px 10px", "10px 10px 10px"])
    })

    test("mix() of strings without numbers switches at once, silently", () => {
        const warn = spyWarn()
        expect([0.4, 0.6].map(mix("a", "b"))).toEqual(["b", "b"])
        expect(mix("var(--a) 0px", "var(--b) 10px")(0.4)).toBe("var(--b) 4px")
        expect(warn).not.toHaveBeenCalled()
    })

    test("mix() of mismatched complex strings switches at once", () => {
        spyWarn()
        expect(mix("0px 0px", "10px 10px 10px")(0.5)).toBe("10px 10px 10px")
        expect(mix("0px", "10px 20px")(0.5)).toBe("10px 20px")
    })
})

describe("Units: a zero origin takes the unit of the target", () => {
    const run = async (keyframes: any, t: number) => {
        const element = document.createElement("div")
        document.body.appendChild(element)
        const animation = animate(element, keyframes, {
            duration: 1,
            ease: "linear",
        })
        animation.pause()
        animation.time = t
        await nextFrame()
        await nextFrame()
        return element.style.transform
    }

    test("y to em, paused at the end and midway", async () => {
        expect(await run({ y: "2em" }, 1)).toBe("translateY(2em)")
        expect(await run({ y: "2em" }, 0.5)).toBe("translateY(1em)")
        expect(await run({ y: [0, "2em", "4em"] }, 1)).toBe("translateY(4em)")
    })

    test("x to %, paused at the end", async () => {
        expect(await run({ x: "50%" }, 1)).toBe("translateX(50%)")
    })
})
