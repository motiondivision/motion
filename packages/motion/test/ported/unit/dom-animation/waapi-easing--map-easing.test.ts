// Ported from packages/motion-dom/src/animation/waapi/easing/__tests__/map-easing.test.ts
import { mapEasingToNativeEasing } from "motion"
import type { Easing } from "motion"

describe("mapEasingToNativeEasing", () => {
    test("should return undefined for undefined easing", () => {
        expect(mapEasingToNativeEasing(undefined, 1000)).toBeUndefined()
    })

    test("should map string easing to corresponding value in supportedWaapiEasing", () => {
        expect(mapEasingToNativeEasing("linear", 1000)).toBe("linear")
        expect(mapEasingToNativeEasing("easeIn", 1000)).toBe("ease-in")
        expect(mapEasingToNativeEasing("easeOut", 1000)).toBe("ease-out")
    })

    test("should map array of easings to array of strings", () => {
        // Only test with known easings that don't require mocking
        const easings: Easing[] = ["linear", "easeIn", "easeOut"]
        const result = mapEasingToNativeEasing(easings, 1000) as string[]

        expect(Array.isArray(result)).toBe(true)
        expect(result.length).toBe(3)
        expect(typeof result[0]).toBe("string")
        expect(result[0]).toBe("linear")
        expect(result[1]).toBe("ease-in")
        expect(result[2]).toBe("ease-out")
    })
})
