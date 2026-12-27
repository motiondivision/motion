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
