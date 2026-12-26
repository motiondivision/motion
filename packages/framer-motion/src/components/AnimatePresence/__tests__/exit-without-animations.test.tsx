import { act } from "react"
import { AnimatePresence, LazyMotion, m } from "../../.."
import { render } from "../../../jest.setup"
import { gestureAnimations } from "../../../motion/features/gestures"
import { createDomVisualElement } from "../../../render/dom/create-visual-element"

const settle = async () => {
    for (let i = 0; i < 5; i++) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0))
        })
    }
}

/**
 * AnimatePresence brings the feature that runs `exit` animations, so a
 * component can have it without the feature that animates.
 */
describe("exit of a component with no animation feature", () => {
    test("is removed at once", async () => {
        const features = { renderer: createDomVisualElement, ...gestureAnimations }

        const Component = ({ isVisible }: { isVisible: boolean }) => (
            <LazyMotion features={features}>
                <AnimatePresence>
                    {isVisible && <m.div id="exits" exit={{ opacity: 0 }} />}
                </AnimatePresence>
            </LazyMotion>
        )

        const { container, rerender } = render(<Component isVisible />)
        await settle()

        rerender(<Component isVisible={false} />)
        await settle()

        expect(container.querySelector("#exits")).toBeNull()
    })
})
