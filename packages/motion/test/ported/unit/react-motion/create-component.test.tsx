// Ported from packages/framer-motion/src/motion/__tests__/create-component.test.tsx
import "../../helpers/preload-features"
import { motionValue, motion as motionProxy } from "motion/react"
import { render } from "../../helpers/jest-setup"

const motion = { div: motionProxy.create("div") }

describe("Create DOM Motion component", () => {
    test("Animates", async () => {
        const promise = new Promise((resolve) => {
            const x = motionValue(0)
            const onComplete = () => resolve(x.get())
            const Component = () => (
                <motion.div
                    animate={{ x: 20 }}
                    style={{ x }}
                    onAnimationComplete={onComplete}
                />
            )
            const { rerender } = render(<Component />)
            rerender(<Component />)
        })

        return expect(promise).resolves.toBe(20)
    })
})
