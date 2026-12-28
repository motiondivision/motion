/**
 * @jest-environment node
 */
import { constrain } from ".."

/**
 * The photo viewer from the playground, measured in a browser: a 400 x 300
 * viewer at (0, 0) with a photo filling it. Constraints calculated from
 * measurements need no page.
 */
const measurements = {
    element: { left: 0, top: 0, width: 400, height: 300 },
    frame: { left: 0, top: 0, width: 400, height: 300 },
}

describe("constrain(measurements) in Node", () => {
    test("runs without a DOM", () => {
        expect(typeof document).toBe("undefined")
    })

    test("a photo that fills its viewer can't move at 1x", () => {
        const bounds = constrain(measurements)
        expect(bounds.at()).toEqual({ left: 0, right: 0, top: 0, bottom: 0 })
        expect(bounds.resolve({ x: 50, y: -50 })).toEqual({ x: 0, y: 0 })
    })

    test("at 2x it can move half its size either way", () => {
        const bounds = constrain(measurements)
        expect(bounds.at({ scale: 2 })).toEqual({
            left: -200,
            right: 200,
            top: -150,
            bottom: 150,
        })
        expect(bounds.resolve({ x: 300, y: 100 }, { scale: 2 })).toEqual({
            x: 200,
            y: 100,
        })
    })

    test("align holds a narrow photo at the centre", () => {
        const narrow = {
            ...measurements,
            element: { left: 100, top: 0, width: 200, height: 300 },
        }
        const bounds = constrain(narrow, { align: 0.5 })
        expect(bounds.resolve({ x: 80, y: 0 })).toEqual({ x: 0, y: 0 })

        // At 3x it's 600 wide, so it can pan 100 either way
        const { left, right } = bounds.at({ scale: 3 })
        expect([left, right]).toEqual([-100, 100])
    })

    test("queries change nothing", () => {
        const bounds = constrain(measurements)
        const before = JSON.stringify(measurements)
        bounds.at({ scale: 4, rotate: 30 })
        bounds.resolve({ x: 999, y: 999 }, { scale: 2 })
        expect(JSON.stringify(measurements)).toBe(before)
        expect(bounds.measure()).toBe(measurements)
    })

    test("a rotated photo is kept covering the viewer", () => {
        const bounds = constrain(measurements)
        const { x, y } = bounds.resolve(
            { x: 500, y: 500 },
            {
                scale: 2,
                rotate: 20,
            }
        )

        // Every corner of the viewer is still inside the rotated photo
        const angle = (-20 * Math.PI) / 180
        for (const [cx, cy] of [
            [0, 0],
            [400, 0],
            [0, 300],
            [400, 300],
        ]) {
            const dx = cx - (200 + x)
            const dy = cy - (150 + y)
            const u = dx * Math.cos(angle) - dy * Math.sin(angle)
            const v = dx * Math.sin(angle) + dy * Math.cos(angle)
            expect(Math.abs(u)).toBeLessThanOrEqual(400 + 1e-6)
            expect(Math.abs(v)).toBeLessThanOrEqual(300 + 1e-6)
        }
    })
})
