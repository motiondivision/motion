// Ported from packages/framer-motion/src/utils/__tests__/use-motion-value-event.test.tsx
import { useMotionValue, useMotionValueEvent } from "motion/react"
import { render } from "../../helpers/jest-setup"

describe("useMotionValueEvent", () => {
    test("useMotionValueEvent infers type for change callback", () => {
        const Component = () => {
            const x = useMotionValue(0)
            useMotionValueEvent(x, "change", (latest) => latest / 2)
            return null
        }

        render(<Component />)
    })
})
