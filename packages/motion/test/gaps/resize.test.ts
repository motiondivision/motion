import { resize } from "motion"

describe("resize, as in Motion 15", () => {
    test("stopping works with a ResizeObserver that has no disconnect (Motion+ test mocks)", () => {
        const saved = globalThis.ResizeObserver
        const observed = new Set<Element>()
        ;(globalThis as any).ResizeObserver = class {
            observe(e: Element) {
                observed.add(e)
            }
            unobserve(e: Element) {
                observed.delete(e)
            }
        }
        try {
            const element = document.createElement("div")
            const stop = resize(element, () => {})
            expect(observed.has(element)).toBe(true)
            expect(stop).not.toThrow()
            expect(observed.size).toBe(0)
        } finally {
            globalThis.ResizeObserver = saved
        }
    })
})
