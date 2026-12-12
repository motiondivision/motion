// Ported from packages/motion-dom/src/layout/__tests__/animate-layout.test.ts
import { animateLayout, flushLayoutSnapshots, LayoutAnimationBuilder } from "motion"

describe("animateLayout", () => {
    test("is exported and runs the DOM update", async () => {
        const element = document.createElement("div")
        element.setAttribute("data-layout", "")
        document.body.appendChild(element)

        const updateDom = vi.fn(() => {
            element.style.width = "100px"
        })

        const builder = animateLayout(updateDom, { duration: 0.1 })
        expect(builder).toBeInstanceOf(LayoutAnimationBuilder)

        const animation = await builder
        expect(updateDom).toHaveBeenCalledTimes(1)
        expect(element.style.width).toBe("100px")
        expect(typeof animation.stop).toBe("function")

        element.remove()
    })

    test("accepts a scope", async () => {
        const scope = document.createElement("div")
        document.body.appendChild(scope)

        const updateDom = vi.fn()
        await animateLayout(scope, updateDom)
        expect(updateDom).toHaveBeenCalledTimes(1)

        scope.remove()
    })

    test("doesn't compare document positions for a single call", async () => {
        /**
         * One call collects its elements in document order already. A
         * comparison between two siblings walks their sibling list, so
         * sorting a long flat list this way takes quadratic time.
         */
        const scope = document.createElement("div")
        for (let i = 0; i < 20; i++) {
            const element = document.createElement("div")
            element.setAttribute("data-layout", "")
            scope.appendChild(element)
        }
        document.body.appendChild(scope)

        // JSDOM's own querySelectorAll also compares, so count our calls.
        let calls = 0
        const original = Node.prototype.compareDocumentPosition
        const compare = vi
            .spyOn(Node.prototype, "compareDocumentPosition")
            .mockImplementation(function (this: Node, other: Node) {
                if (!new Error().stack!.includes("querySelectorAll")) {
                    calls++
                }
                return original.call(this, other)
            })

        await animateLayout(scope, () => {}, { duration: 0.1 })
        expect(calls).toBe(0)

        compare.mockRestore()
        scope.remove()
    })

    test("flushLayoutSnapshots runs the DOM update synchronously", async () => {
        const updateDom = vi.fn()
        const builder = animateLayout(updateDom)

        flushLayoutSnapshots()
        expect(updateDom).toHaveBeenCalledTimes(1)

        // The flush queued for the next microtask has nothing left to do.
        await builder
        expect(updateDom).toHaveBeenCalledTimes(1)
    })
})
