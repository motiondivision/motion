import "../../helpers/preload-features"
import { motion } from "motion/react"
import { nextFrame } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

/**
 * WAAPI animations whose time follows the clock.
 */
let animations: any[] = []
beforeEach(() => {
    animations = []
    Element.prototype.animate = function (keyframes: any, options: any) {
        const start = performance.now()
        const animation: any = {
            keyframes,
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
    vi.restoreAllMocks()
})

describe("interrupting a WAAPI animation", () => {
    test("takes the value on screen from the animation, without reading styles", async () => {
        const Component = ({ opacity }: { opacity: number }) => (
            <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity }}
                transition={{ duration: 1, ease: "linear" }}
            />
        )
        const { container, rerender } = render(<Component opacity={1} />)
        await nextFrame()
        await nextFrame()
        expect(animations.length).toBe(1)
        await new Promise((resolve) => setTimeout(resolve, 200))

        const read = vi.spyOn(window, "getComputedStyle")
        rerender(<Component opacity={0} />)
        expect(read).not.toHaveBeenCalled()

        // The interrupted animation's value is committed to style and
        // the next one starts from it.
        const shown = parseFloat(
            (container.firstChild as HTMLElement).style.opacity
        )
        expect(shown).toBeGreaterThan(0.1)
        expect(shown).toBeLessThan(0.9)
        await nextFrame()
        await nextFrame()
        const next = animations[animations.length - 1]
        expect(animations.length).toBe(2)
        const from = next.keyframes.opacity
            ? next.keyframes.opacity[0]
            : next.keyframes[0].opacity
        expect(Math.abs(parseFloat(from) - shown)).toBeLessThan(0.05)
    })
})
