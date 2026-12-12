// Ported from packages/framer-motion/src/motion/__tests__/async-features.test.tsx
import "../../helpers/preload-features"
import { act } from "react"
import { motion } from "motion/react"
import { nextFrame } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

/**
 * Let pending import()s resolve and the components render again.
 */
const settle = async () => {
    for (let i = 0; i < 5; i++) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0))
        })
    }
}

const instant = { duration: 0 }

/**
 * Tests run in order and share the loaders, as an app's components do.
 */
describe("motion components with async layout and drag", () => {

    test("animates a change to animate after initial={false}", async () => {
        const Component = ({ x }: { x: number }) => (
            <motion.div initial={false} animate={{ x }} transition={instant} />
        )
        const { container, rerender } = render(<Component x={100} />)
        const element = container.firstChild as HTMLElement
        expect(element.style.transform).toBe("translateX(100px)")

        rerender(<Component x={200} />)
        await act(nextFrame)

        expect(element.style.transform).toBe("translateX(200px)")
    })
})
