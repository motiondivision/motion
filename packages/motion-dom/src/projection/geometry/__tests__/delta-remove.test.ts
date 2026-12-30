import type { ResolvedValues } from "../../../render/types"
import { transformBox } from "../delta-apply"
import { removeBoxTransforms } from "../delta-remove"

const createTestBox = () => ({
    x: { min: 100, max: 300 },
    y: { min: 50, max: 150 },
})

describe("removeBoxTransforms", () => {
    test.each<ResolvedValues>([
        { x: 20, y: -10 },
        { x: "50%", y: "-25%" },
        { scale: 2 },
        { x: 20, scaleX: 0.5, scaleY: 3, scale: 2 },
        { y: 5, scale: 0.5, originX: 0, originY: 1 },
    ])("reverses a box's own transform: %j", (transform) => {
        const box = createTestBox()
        transformBox(box, transform)
        removeBoxTransforms(box, transform, undefined, createTestBox())

        expect(box.x.min).toBeCloseTo(100)
        expect(box.x.max).toBeCloseTo(300)
        expect(box.y.min).toBeCloseTo(50)
        expect(box.y.max).toBeCloseTo(150)
    })

    test("removes an ancestor's scale around the ancestor's origin", () => {
        const box = createTestBox()
        const ancestor = { x: { min: 0, max: 200 }, y: { min: 0, max: 100 } }
        removeBoxTransforms(box, { scale: 2, originY: 0 }, ancestor, ancestor)
        expect(box).toEqual({
            x: { min: 100, max: 200 },
            y: { min: 25, max: 75 },
        })
    })
})
