// Ported from packages/framer-motion/src/motion/__tests__/fx-prop.test.tsx
import "../../helpers/preload-features"
import { motion } from "motion/react"
import { render } from "../../helpers/jest-setup"

describe("fx prop", () => {
    test("renders as an attribute, which marks the element for a canvas layer", () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {})
        const { container, rerender } = render(<motion.div fx />)
        expect(container.firstElementChild!.getAttribute("fx")).toBe("")

        rerender(<motion.div fx={false} />)
        expect(container.firstElementChild!.hasAttribute("fx")).toBe(false)

        expect(error).not.toHaveBeenCalled()
        error.mockRestore()
    })
})
