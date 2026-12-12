// Ported from packages/motion-dom/src/view/__tests__/assign-names.test.ts
import { animateView } from "motion"

describe("animateView fallback (no startViewTransition)", () => {
    afterEach(() => {
        document.body.innerHTML = ""
    })

    test("runs the update and resolves with an element target", async () => {
        // JSDOM has no startViewTransition, so this exercises the fallback.
        expect(document.startViewTransition).toBeUndefined()

        const el = document.createElement("div")
        document.body.appendChild(el)

        const update = vi.fn()
        // Awaiting the builder only resolves if the queue routes the resolved
        // GroupAnimation back to notifyReady, so this also covers `.then()`
        // settling in the fallback path.
        const result = await animateView(() => {
            update()
        })
            .add(el)
            .enter({ opacity: 1 })

        expect(update).toHaveBeenCalledTimes(1)
        expect(result).toBeDefined()
    })
})
