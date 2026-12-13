/**
 * Review R2: finished animations leave `scope.animations`. The hook still
 * keeps a handle to each one until unmount: the ported test "Stops an
 * animation played again after finishing on unmount" needs it to stop an
 * animation that was played again after it finished.
 */
import "../../helpers/preload-features"
import { act } from "react"
import { MotionGlobalConfig, useAnimate } from "motion/react"
import { render } from "../../helpers/jest-setup"

describe("useAnimate memory", () => {
    beforeEach(() => {
        MotionGlobalConfig.instantAnimations = true
    })
    afterEach(() => {
        MotionGlobalConfig.instantAnimations = false
    })

    test("finished animations leave scope.animations", async () => {
        let api: any
        const Component = () => {
            const [scope, animate] = useAnimate()
            api = { scope, animate }
            return <div ref={scope} />
        }
        const { unmount } = render(<Component />)

        for (let i = 0; i < 3; i++) {
            const animation = api.animate(
                api.scope.current,
                { opacity: i / 3 },
                { duration: 0.01 }
            )
            await act(async () => {
                await animation
            })
        }
        expect(api.scope.animations.length).toBe(0)
        unmount()
    })
})
