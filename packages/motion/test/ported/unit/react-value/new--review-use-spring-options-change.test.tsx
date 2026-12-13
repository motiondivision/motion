import { act } from "react"
import { useSpring } from "motion/react"
import { render } from "../../helpers/jest-setup"
import { stepFrames } from "../../helpers/frame-utils"
import { MotionGlobalConfig } from "motion"

/**
 * Spec 40 §37: options that change between renders apply to the next
 * spring; a running spring is not stopped because options changed.
 */
describe("useSpring: options change while springing", () => {
    afterEach(() => {
        MotionGlobalConfig.useManualTiming = false
    })

    test("direct control: a running spring still reaches its target after options change", async () => {
        let value: any
        const Component = ({ stiffness }: { stiffness: number }) => {
            value = useSpring(0, { stiffness, damping: 20 })
            return null
        }
        const { rerender } = render(<Component stiffness={100} />)

        await stepFrames(50)
        act(() => value.set(100))
        await stepFrames(100)
        const mid = value.get()
        expect(mid).toBeGreaterThan(0)
        expect(mid).toBeLessThan(100)

        rerender(<Component stiffness={300} />)
        await stepFrames(5000)

        expect(value.get()).toBeCloseTo(100, 0)
    })
})
