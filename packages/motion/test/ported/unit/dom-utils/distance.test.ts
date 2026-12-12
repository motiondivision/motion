// Ported from packages/motion-dom/src/utils/__tests__/distance.test.ts
import { distance, distance2D } from "motion"

test("distance", () => {
    expect(distance(-100, 100)).toBe(200)
    expect(distance(100, -100)).toBe(200)
})

test("should return the correct distance between two 2D points", () => {
    expect(
        distance2D(
            {
                x: 0,
                y: 0,
            },
            {
                x: 1,
                y: 1,
            }
        )
    ).toBe(1.4142135623730951)
})
