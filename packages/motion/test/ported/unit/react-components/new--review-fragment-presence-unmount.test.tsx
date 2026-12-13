/**
 * Review R2: a motion component made with `motion.create(Fragment)` never
 * gets a ref, so its visual element is never unmounted. Its features stay
 * registered after the component unmounts: an `exit` registration with
 * the surrounding PresenceChild that never reports, so the AnimatePresence
 * child it was in can never finish exiting (and the element leaks in its
 * variant parent's children).
 */
import "../../helpers/preload-features"
import { act, Fragment } from "react"
import { AnimatePresence, motion, MotionGlobalConfig } from "motion/react"
import { nextFrame } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

const Frag = motion.create(Fragment)

describe("motion.create(Fragment) unmount", () => {
    beforeEach(() => {
        MotionGlobalConfig.instantAnimations = true
    })
    afterEach(() => {
        MotionGlobalConfig.instantAnimations = false
    })

    test("an unmounted Fragment motion component doesn't hold back its presence's exit", async () => {
        const Component = ({ show, frag }: { show: boolean; frag: boolean }) => (
            <AnimatePresence>
                {show && (
                    <motion.div key="a" data-testid="a" exit={{ opacity: 0 }}>
                        {frag && (
                            <Frag exit="hidden">
                                <motion.span
                                    variants={{ hidden: { opacity: 0 } }}
                                />
                            </Frag>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>
        )

        const { queryByTestId, rerender } = render(<Component show frag />)
        await nextFrame()
        rerender(<Component show frag={false} />)
        await nextFrame()
        rerender(<Component show={false} frag={false} />)
        for (let i = 0; i < 6; i++) {
            await act(async () => {
                await nextFrame()
            })
        }

        expect(queryByTestId("a")).toBeNull()
    })
})
