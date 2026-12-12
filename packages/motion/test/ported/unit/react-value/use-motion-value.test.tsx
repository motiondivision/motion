// Ported from packages/framer-motion/src/value/__tests__/use-motion-value.test.tsx
import "../../helpers/preload-features"
import { motionValue, motion, useMotionValue } from "motion/react"
import type { MotionValue } from "motion/react"
import { nextMicrotask } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

describe("useMotionValue", () => {
    test("sets initial value", async () => {
        const Component = () => {
            const x = useMotionValue(100)
            return <motion.div style={{ x }} />
        }

        const { container } = render(<Component />)
        expect(container.firstChild).toHaveStyle("transform: translateX(100px)")
    })

    test("can be set manually", async () => {
        const Component = () => {
            const x = useMotionValue(100)

            x.set(500)

            return <motion.div style={{ x }} />
        }

        const { container } = render(<Component />)
        expect(container.firstChild).toHaveStyle("transform: translateX(500px)")
    })

    test("accepts new motion values", async () => {
        const a = motionValue(0)
        const b = motionValue(5)
        const Component = ({ x }: { x: MotionValue<number> }) => {
            return <motion.div style={{ x }} />
        }

        const { container, rerender } = render(<Component x={a} />)
        expect(container.firstChild).toHaveStyle("transform: none")

        rerender(<Component x={b} />)

        await nextMicrotask()

        expect(container.firstChild).toHaveStyle("transform: translateX(5px)")
    })

    test("fires callbacks", async () => {
        const onChange = vi.fn()
        const Component = () => {
            const x = useMotionValue(100)
            x.on("change", onChange)

            x.set(500)

            return <motion.div style={{ x }} />
        }

        render(<Component />)
        expect(onChange).toHaveBeenCalled()
    })

    test("is typed", async () => {
        const Component = () => {
            const x = useMotionValue(100)
            return <motion.div style={{ x }} />
        }

        const { container } = render(<Component />)
        expect(container.firstChild).toHaveStyle("transform: translateX(100px)")
    })
})
