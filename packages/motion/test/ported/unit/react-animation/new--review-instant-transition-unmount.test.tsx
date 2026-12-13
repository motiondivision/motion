/**
 * Review R2: useInstantTransition sets the global
 * MotionGlobalConfig.instantAnimations and only clears it from an effect
 * of the component that called it. When the callback unmounts that
 * component (closing a dialog from a button inside it), the effect never
 * runs and every animation on the page stays instant for good.
 */
import "../../helpers/preload-features"
import { act, useState } from "react"
import { MotionGlobalConfig, useInstantTransition } from "motion/react"
import { nextFrame } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

describe("useInstantTransition", () => {
    afterEach(() => {
        MotionGlobalConfig.instantAnimations = false
    })

    test("instant animations end even if the callback unmounts the caller", async () => {
        let close: () => void = () => {}
        const Dialog = ({ onClose }: { onClose: () => void }) => {
            const startInstantTransition = useInstantTransition()
            close = () => startInstantTransition(onClose)
            return <div />
        }
        const App = () => {
            const [open, setOpen] = useState(true)
            return open ? <Dialog onClose={() => setOpen(false)} /> : null
        }
        render(<App />)

        act(() => close())
        for (let i = 0; i < 5; i++) {
            await act(async () => {
                await nextFrame()
            })
        }

        expect(MotionGlobalConfig.instantAnimations).toBe(false)
    })
})
