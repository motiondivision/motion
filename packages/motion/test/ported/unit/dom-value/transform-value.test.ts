// Ported from packages/motion-dom/src/value/__tests__/transform-value.test.ts
import { motionValue, frame, transformValue } from "motion"

async function nextFrame() {
    return new Promise<void>((resolve) => {
        frame.render(() => resolve())
    })
}

describe("transformValue", () => {
    test("sets initial value", () => {
        const x = motionValue(100)
        const y = transformValue(() => -x.get())

        expect(y.get()).toBe(-100)
    })

    test("updates when source value changes", async () => {
        const x = motionValue(100)
        const y = transformValue(() => -x.get())

        x.set(200)
        await nextFrame()
        expect(y.get()).toBe(-200)
    })

    test("combined transform reflects chained transform updates in the same frame", async () => {
        const a = motionValue(0)
        const aHalf = transformValue(() => a.get() / 2)
        const aQuarter = transformValue(() => aHalf.get() / 2)
        const result = transformValue(() => a.get() + aQuarter.get())

        a.set(100)
        await nextFrame()
        expect(aQuarter.get()).toBe(25)
        expect(result.get()).toBe(125)
    })

    test("a change listener writing to an input doesn't re-run the transform in the same frame", async () => {
        const x = motionValue(0)
        const prev = motionValue(0)
        const delta = transformValue(() => x.get() - prev.get())
        let calls = 0
        delta.on("change", () => {
            // Bail rather than hang if this loops
            if (++calls < 100) prev.set(x.get() + calls)
        })

        x.set(10)
        await nextFrame()
        expect(calls).toBe(1)
        expect(delta.get()).toBe(10)
    })

    test("transforms multiple values", async () => {
        const x = motionValue(4)
        const y = motionValue(5)
        const z = transformValue(() => x.get() * y.get())

        expect(z.get()).toBe(20)

        x.set(10)
        await nextFrame()
        expect(z.get()).toBe(50)

        y.set(2)
        await nextFrame()
        expect(z.get()).toBe(20)
    })

    test("works with string values", async () => {
        const x = motionValue(4)
        const y = motionValue("5px")
        const z = transformValue(() => x.get() * parseFloat(y.get()))

        expect(z.get()).toBe(20)

        x.set(5)
        await nextFrame()
        expect(z.get()).toBe(25)

        y.set("10px")
        await nextFrame()
        expect(z.get()).toBe(50)
    })

    test("works with non-motion values", () => {
        const a = 5
        const b = 10
        const z = transformValue(() => a * b)

        expect(z.get()).toBe(50)
    })

    test("can use multiple motion values with complex transformations", async () => {
        const x = motionValue(10)
        const y = motionValue(20)
        const z = motionValue(5)

        const result = transformValue(() => {
            const xVal = x.get()
            const yVal = y.get()
            const zVal = z.get()

            return (xVal + yVal) * zVal
        })

        expect(result.get()).toBe(150)

        x.set(5)
        await nextFrame()
        expect(result.get()).toBe(125)

        y.set(15)
        await nextFrame()
        expect(result.get()).toBe(100)

        z.set(10)
        await nextFrame()
        expect(result.get()).toBe(200)
    })
})
