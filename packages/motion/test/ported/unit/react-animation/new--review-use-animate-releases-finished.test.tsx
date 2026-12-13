/**
 * Review R2: useAnimate keeps a stop function for every animation it ever
 * started (the `stops` set is only cleared on unmount), so a component
 * that animates often (hover, scroll, every render) keeps every finished
 * animation, with its element and keyframes, alive until it unmounts.
 * Finished animations should be released when they finish.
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

    test("finished animations are released, not kept until unmount", async () => {
        let api: any
        const Component = () => {
            const [scope, animate] = useAnimate()
            api = { scope, animate }
            return <div ref={scope} />
        }
        const { unmount } = render(<Component />)

        const stops: any[] = []
        for (let i = 0; i < 3; i++) {
            const animation = api.animate(
                api.scope.current,
                { opacity: i / 3 },
                { duration: 0.01 }
            )
            stops.push(vi.spyOn(animation, "stop"))
            await act(async () => {
                await animation
            })
        }
        expect(api.scope.animations.length).toBe(0)

        // Only something still holding a finished animation can stop it
        unmount()
        for (const stop of stops) expect(stop).not.toHaveBeenCalled()
    })
})
