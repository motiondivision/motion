import "../../helpers/preload-features"
import { motion } from "motion/react"
import { nextFrame } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

/**
 * WAAPI animations whose time follows the clock, so a value moved to the
 * main thread can be seen to change.
 */
let animations: any[] = []
beforeEach(() => {
    animations = []
    Element.prototype.animate = function (_keyframes: any, options: any) {
        const start = performance.now()
        const animation: any = {
            playbackRate: 1,
            playState: "running",
            startTime: start,
            get currentTime() {
                return performance.now() - start
            },
            set currentTime(_v: number) {},
            pause() {},
            play() {},
            cancel() {
                animation.playState = "idle"
            },
            finish() {},
            commitStyles() {},
            effect: {
                getComputedTiming: () => options,
                updateTiming() {},
            },
        }
        animations.push(animation)
        return animation
    }
})
afterEach(() => {
    Element.prototype.animate = undefined as any
})

describe("a visual element that gets an onUpdate", () => {
    test("moves values from WAAPI to the main thread", async () => {
        const Component = ({ onUpdate }: any) => (
            <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 2, ease: "linear" }}
                onUpdate={onUpdate}
            />
        )
        const { rerender } = render(<Component />)
        await nextFrame()
        await nextFrame()
        // Running on WAAPI
        expect(animations.length).toBeGreaterThan(0)

        const latest: number[] = []
        rerender(<Component onUpdate={(v: any) => latest.push(v.opacity)} />)
        for (let i = 0; i < 4; i++) {
            await new Promise((resolve) => setTimeout(resolve, 20))
            await nextFrame()
        }
        expect(latest.length).toBeGreaterThan(2)
        expect(new Set(latest).size).toBeGreaterThan(2)
        for (let i = 1; i < latest.length; i++) {
            expect(latest[i]).toBeGreaterThanOrEqual(latest[i - 1])
        }
        expect(latest[latest.length - 1]).toBeGreaterThan(0)
        expect(latest[latest.length - 1]).toBeLessThan(1)
    })
})
