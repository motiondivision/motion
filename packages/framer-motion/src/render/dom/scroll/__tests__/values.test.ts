import { frame, motionValue, stagger } from "motion-dom"
import { animate } from "../../../../animation/animate"
import { drive } from "../../../../animation/drive"
import { scroll } from "../"

async function nextFrame() {
    return new Promise<void>((resolve) => {
        frame.postRender(() => resolve())
    })
}

function createContainer(scrollTop: number) {
    const container = document.createElement("div")
    document.body.appendChild(container)
    const measurements: Record<string, number> = {
        scrollTop,
        scrollLeft: 0,
        scrollHeight: 1100,
        scrollWidth: 1100,
        clientHeight: 100,
        clientWidth: 100,
    }
    for (const name in measurements) {
        Object.defineProperty(container, name, {
            configurable: true,
            get: () => measurements[name],
        })
    }
    const listen = jest.spyOn(container, "addEventListener")
    const unlisten = jest.spyOn(container, "removeEventListener")

    const scrollTo = async (top: number) => {
        measurements.scrollTop = top
        container.dispatchEvent(new window.Event("scroll"))
        await nextFrame()
    }

    return { container, listen, unlisten, scrollTo }
}

const scrollListeners = (spy: jest.SpyInstance) =>
    spy.mock.calls.filter(([name]) => name === "scroll").length

describe("scroll(options)", () => {
    test("Returns the four scroll values, measured on get()", () => {
        const { container, listen } = createContainer(250)
        const { scrollX, scrollY, scrollXProgress, scrollYProgress } = scroll({
            container,
        })

        expect(scrollY.get()).toBe(250)
        expect(scrollYProgress.get()).toBe(0.25)
        expect(scrollX.get()).toBe(0)
        expect(scrollXProgress.get()).toBe(0)

        /**
         * Reading a value doesn't start listening to scroll.
         */
        expect(scrollListeners(listen)).toBe(0)
    })

    test("Measures only while a value has subscribers", async () => {
        const { container, listen, unlisten, scrollTo } = createContainer(0)
        const { scrollY, scrollYProgress } = scroll({ container })

        const latest: number[] = []
        const stopA = scrollYProgress.on("change", (v) => latest.push(v))
        const stopB = scrollY.on("change", () => {})
        expect(scrollListeners(listen)).toBe(1)

        await scrollTo(500)
        expect(latest[latest.length - 1]).toBe(0.5)

        stopA()
        expect(scrollListeners(unlisten)).toBe(0)
        stopB()
        expect(scrollListeners(unlisten)).toBe(1)

        await scrollTo(1000)
        expect(latest[latest.length - 1]).toBe(0.5)

        /**
         * Still correct when read after cleanup.
         */
        expect(scrollYProgress.get()).toBe(1)
    })

    test("Stops measuring when a subscribed value is destroyed", () => {
        const { container, listen, unlisten } = createContainer(0)
        const { scrollY, scrollYProgress } = scroll({ container })

        scrollYProgress.on("change", () => {})
        scrollY.on("change", () => {})
        expect(scrollListeners(listen)).toBe(1)

        scrollYProgress.destroy()
        expect(scrollListeners(unlisten)).toBe(0)
        scrollY.destroy()
        expect(scrollListeners(unlisten)).toBe(1)
    })

    test("scroll(callback) still returns a stop function", () => {
        const { container } = createContainer(0)
        const stop = scroll(() => {}, { container })
        expect(typeof stop).toBe("function")
        stop()
    })
})

describe("drive", () => {
    test("Drives an animation with any progress value", async () => {
        const element = document.createElement("div")
        const progress = motionValue(0)

        drive(
            animate(
                element,
                { opacity: [0, 1] },
                { duration: 1, ease: "linear" }
            ),
            progress
        )

        /**
         * The animation doesn't play by itself.
         */
        await nextFrame()
        await nextFrame()
        expect(element.style.opacity).toBe("0")

        progress.set(0.5)
        await nextFrame()
        expect(parseFloat(element.style.opacity)).toBeCloseTo(0.5)

        progress.set(1)
        await nextFrame()
        expect(parseFloat(element.style.opacity)).toBeCloseTo(1)
    })

    test("Progress maps to the full length, including delay", async () => {
        const element = document.createElement("div")
        const progress = motionValue(0.75)

        drive(
            animate(
                element,
                { opacity: [0, 1] },
                { duration: 1, delay: 1, ease: "linear" }
            ),
            progress
        )

        await nextFrame()
        expect(parseFloat(element.style.opacity)).toBeCloseTo(0.5)
    })

    test("A transformed progress isn't linked to the raw timeline", async () => {
        const element = document.createElement("div")
        const factory = jest.fn(() => () => {})

        /**
         * As useTransform(scrollYProgress, [0, 1], [1, 0]) makes it.
         */
        const reversed = motionValue(0.75)
        reversed.accelerate = {
            factory,
            times: [0, 0, 1, 1],
            keyframes: [1, 1, 0, 0],
            duration: 1,
            isTransformed: true,
        } as any

        drive(
            animate(
                element,
                { opacity: [0, 1] },
                { duration: 1, ease: "linear" }
            ),
            reversed
        )

        await nextFrame()
        expect(factory).not.toHaveBeenCalled()
        expect(parseFloat(element.style.opacity)).toBeCloseTo(0.75)
    })

    test("Stops driving when the returned function is called", async () => {
        const element = document.createElement("div")
        const progress = motionValue(0)

        const stop = drive(
            animate(
                element,
                { opacity: [0, 1] },
                { duration: 1, ease: "linear" }
            ),
            progress
        )

        progress.set(0.25)
        await nextFrame()
        stop()
        progress.set(1)
        await nextFrame()
        expect(parseFloat(element.style.opacity)).toBeCloseTo(0.25)
    })

    test("Drives an animation with scroll progress", async () => {
        const { container, scrollTo } = createContainer(0)
        const element = document.createElement("div")
        const { scrollYProgress } = scroll({ container })

        drive(
            animate(
                element,
                { opacity: [0, 1] },
                { duration: 1, ease: "linear" }
            ),
            scrollYProgress
        )

        await scrollTo(500)
        await nextFrame()
        expect(parseFloat(element.style.opacity)).toBeCloseTo(0.5)
    })

    test("A stagger follows the group's clock", async () => {
        const boxes = [0, 1, 2].map(() => document.createElement("div"))
        const progress = motionValue(0.5)

        drive(
            animate(
                boxes,
                { opacity: [0, 1] },
                { duration: 1, delay: stagger(1), ease: "linear" }
            ),
            progress
        )

        await nextFrame()
        expect(boxes.map((box) => parseFloat(box.style.opacity))).toEqual([
            1, 0.5, 0,
        ])
    })

    test("A stagger follows the group's clock with scroll progress", async () => {
        const { container, scrollTo } = createContainer(0)
        const boxes = [0, 1, 2].map(() => document.createElement("div"))
        const { scrollYProgress } = scroll({ container })

        drive(
            animate(
                boxes,
                { opacity: [0, 1] },
                { duration: 1, delay: stagger(1), ease: "linear" }
            ),
            scrollYProgress
        )

        await scrollTo(500)
        await nextFrame()
        expect(boxes.map((box) => parseFloat(box.style.opacity))).toEqual([
            1, 0.5, 0,
        ])
    })
})
