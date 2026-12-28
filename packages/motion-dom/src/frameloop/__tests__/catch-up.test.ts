import { catchUp } from "../catch-up"
import { cancelFrame, frame } from "../frame"

describe("catchUp", () => {
    test("runs the preRender and render work a change schedules, now", () => {
        const order: string[] = []
        const write = () => order.push("render")
        const derive = () => {
            order.push("preRender")
            frame.render(write)
        }
        catchUp(() => frame.preRender(derive))
        expect(order).toEqual(["preRender", "render"])
        // Nothing is left for the next frame
        cancelFrame(derive)
        cancelFrame(write)
    })

    test("leaves persistent and earlier work for the next frame", () => {
        let persistent = 0
        let earlier = 0
        const loop = () => persistent++
        const before = () => earlier++
        frame.render(loop, true)
        frame.render(before)
        catchUp(() => {
            // Scheduling a persistent callback again doesn't run it twice
            frame.render(loop)
        })
        expect(persistent).toBe(0)
        expect(earlier).toBe(0)
        cancelFrame(loop)
        cancelFrame(before)
    })

    test("work scheduled earlier for the next frame and again by the change runs once, now", () => {
        let count = 0
        const write = () => count++
        frame.render(write)
        catchUp(() => frame.render(write))
        expect(count).toBe(1)
        return new Promise<void>((resolve) =>
            frame.postRender(() => {
                expect(count).toBe(1)
                resolve()
            })
        )
    })
})

describe("catchUp edge cases", () => {
    test("work scheduled again with immediate after it ran runs again", () => {
        const log: string[] = []
        let q = 0
        const updateA = () => log.push(`A:${q}`)
        const updateQ = () => {
            q = 1
            frame.preRender(updateA, false, true)
        }
        catchUp(() => {
            frame.preRender(updateA, false, true)
            frame.preRender(updateQ, false, true)
        })
        expect(log).toEqual(["A:0", "A:1"])
    })

    test("a loop started during a catch up carries on next frame", async () => {
        let runs = 0
        const tick = () => {
            if (++runs < 3) frame.render(tick)
        }
        catchUp(() => frame.render(tick))
        expect(runs).toBe(1)
        await new Promise<void>((resolve) => {
            const wait = () => (runs >= 3 ? resolve() : frame.postRender(wait))
            frame.postRender(wait)
        })
        expect(runs).toBe(3)
    })

    test("cancelled work doesn't run", () => {
        let runs = 0
        const write = () => runs++
        catchUp(() => {
            frame.render(write)
            cancelFrame(write)
        })
        expect(runs).toBe(0)
    })

    test("a throwing callback doesn't stop the others", () => {
        jest.spyOn(globalThis, "queueMicrotask").mockImplementation(() => {})
        let runs = 0
        catchUp(() => {
            frame.render(() => {
                throw new Error("boom")
            })
            frame.render(() => runs++)
        })
        expect(runs).toBe(1)
        jest.restoreAllMocks()
    })
})
