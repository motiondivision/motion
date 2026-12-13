/**
 * Review R2: when the element a motion component renders is replaced
 * (a `motion.create()` component that renders another tag), the visual
 * element is mounted on the new element without unmounting its features,
 * so hover and tap stay attached to the removed element.
 */
import "../../helpers/preload-features"
import { forwardRef } from "react"
import { motion } from "motion/react"
import { nextFrame } from "../../helpers/frame-utils"
import {
    pointerDown,
    pointerEnter,
    pointerUp,
    render,
} from "../../helpers/jest-setup"

const Swap = forwardRef<any, any>(({ tag, ...props }, ref) =>
    tag === "div" ? (
        <div ref={ref} data-testid="el" {...props} />
    ) : (
        <span ref={ref} data-testid="el" {...props} />
    )
)
const MotionSwap = motion.create(Swap)

describe("gestures after the rendered element changes", () => {
    test("hover listens on the new element", async () => {
        const onHoverStart = vi.fn()
        const { getByTestId, rerender } = render(
            <MotionSwap tag="div" onHoverStart={onHoverStart} />
        )
        rerender(<MotionSwap tag="span" onHoverStart={onHoverStart} />)
        await nextFrame()

        expect(getByTestId("el").tagName).toBe("SPAN")
        pointerEnter(getByTestId("el"))
        await nextFrame()
        expect(onHoverStart).toHaveBeenCalledTimes(1)
    })

    test("tap listens on the new element", async () => {
        const onTap = vi.fn()
        const { getByTestId, rerender } = render(
            <MotionSwap tag="div" onTap={onTap} />
        )
        rerender(<MotionSwap tag="span" onTap={onTap} />)
        await nextFrame()

        pointerDown(getByTestId("el"))
        pointerUp(getByTestId("el"))
        await nextFrame()
        expect(onTap).toHaveBeenCalledTimes(1)
    })
})
