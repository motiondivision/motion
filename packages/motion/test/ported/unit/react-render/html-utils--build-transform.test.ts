// Ported from packages/framer-motion/src/render/html/utils/__tests__/build-transform.test.ts
import { transformProps } from "motion/react"
import "../../helpers/jest-setup"

describe("transformProps.has", () => {
    it("Correctly identifies only transformPerspective as a transform prop", () => {
        expect(transformProps.has("perspective")).toBe(false)
        expect(transformProps.has("transformPerspective")).toBe(true)
    })
    it("Correctly identifies translate and alias to be true", () => {
        expect(transformProps.has("x")).toBe(true)
        expect(transformProps.has("translateX")).toBe(true)
    })
    it("Correctly identifies scaleZ as a transform prop", () => {
        expect(transformProps.has("scaleZ")).toBe(true)
    })
})
