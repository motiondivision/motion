import { motionValue, frame, transformValue } from "motion"

const nextFrame = () =>
    new Promise<void>((resolve) => frame.render(() => resolve()))

describe("transformValue", () => {
    test("an input written by a change listener is picked up next frame", async () => {
        const x = motionValue(0)
        const prev = motionValue(0)
        const delta = transformValue(() => x.get() - prev.get())
        let calls = 0
        delta.on("change", () => {
            if (++calls === 1) prev.set(x.get())
        })

        x.set(10)
        await nextFrame()
        expect(delta.get()).toBe(10)

        await nextFrame()
        expect(delta.get()).toBe(0)
        expect(calls).toBe(2)
    })
})
