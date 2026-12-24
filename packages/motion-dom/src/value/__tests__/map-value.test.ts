import { motionValue } from "../../"
import { frame } from "../../frameloop"
import { mapValue } from "../map-value"

async function nextFrame() {
    return new Promise<void>((resolve) => {
        frame.render(() => resolve())
    })
}

/**
 * TODO: In this test we wait a frame before checking the updated
 * value. This is because we currently use frame scheduling to wait
 * to update the value. But what would be better is dirtying watching values
 * and updating when we called .get() in signal-like fashion
 */
describe("mapValue", () => {
    test("sets initial value", () => {
        const x = motionValue(100)
        const opacity = mapValue(x, [0, 200], [0, 1])

        expect(opacity.get()).toBe(0.5)
    })

    test("updates when source value changes", async () => {
        const x = motionValue(100)
        const opacity = mapValue(x, [0, 200], [0, 1])

        x.set(20)
        await nextFrame()
        expect(opacity.get()).toBe(0.1)
    })

    test("maps values correctly across different ranges", async () => {
        const x = motionValue(20)
        const opacity = mapValue(x, [0, 100], [0, 1])

        expect(opacity.get()).toBe(0.2)

        // Change input range
        const y = motionValue(20)
        const newOpacity = mapValue(y, [0, 50], [0, 1])
        expect(newOpacity.get()).toBe(0.4)

        // Change output range
        const z = motionValue(20)
        const scaledOpacity = mapValue(z, [0, 50], [0, 0.5])
        expect(scaledOpacity.get()).toBe(0.2)
    })

    test("works with multiple input range steps", async () => {
        const x = motionValue(50)
        const opacity = mapValue(x, [-200, -100, 100, 200], [0, 1, 1, 0])

        expect(opacity.get()).toBe(1)

        x.set(-150)
        await nextFrame()
        expect(opacity.get()).toBe(0.5)

        x.set(150)
        await nextFrame()
        expect(opacity.get()).toBe(0.5)

        x.set(-200)
        await nextFrame()
        expect(opacity.get()).toBe(0)

        x.set(200)
        await nextFrame()
        expect(opacity.get()).toBe(0)
    })

    test("clamps values by default", async () => {
        const x = motionValue(300)
        const opacity = mapValue(x, [0, 200], [0, 1])

        expect(opacity.get()).toBe(1)

        x.set(-100)
        await nextFrame()
        expect(opacity.get()).toBe(0)
    })

    test("can disable clamping", async () => {
        const x = motionValue(300)
        const opacity = mapValue(x, [0, 200], [0, 1], { clamp: false })

        expect(opacity.get()).toBe(1.5)

        x.set(-100)
        await nextFrame()
        expect(opacity.get()).toBe(-0.5)
    })

    test("works with string output ranges", async () => {
        const x = motionValue(0.5)
        const y = mapValue(x, [0, 1], ["0px", "100px"])

        expect(y.get()).toBe("50px")

        x.set(0.25)
        await nextFrame()
        expect(y.get()).toBe("25px")

        x.set(1.5)
        await nextFrame()
        expect(y.get()).toBe("100px") // Clamped by default
    })
    describe("with no input range", () => {
        test("maps a 0-1 input across the output range", async () => {
            const progress = motionValue(0.25)
            const x = mapValue(progress, [0, 100])

            expect(x.get()).toBe(25)

            progress.set(0.5)
            await nextFrame()
            expect(x.get()).toBe(50)
        })

        test("spreads the input range evenly across more output values", () => {
            const opacity = mapValue(motionValue(0.75), [0, 1, 0])
            // Input range is [0, 0.5, 1]
            expect(opacity.get()).toBe(0.5)
        })

        test("accepts transform options", () => {
            const x = mapValue(motionValue(1.5), [0, 100], { clamp: false })
            expect(x.get()).toBe(150)
        })

        test("accepts an ease array as the only option", () => {
            const x = mapValue(motionValue(0.5), [0, 100], {
                ease: [(v: number) => v * v],
            })
            expect(x.get()).toBe(25)
        })

        test("maps colours", () => {
            const color = mapValue(motionValue(0.5), ["#ff0000", "#0000ff"])
            expect(color.get()).toBe("rgba(180, 0, 180, 1)")
        })
    })
})
