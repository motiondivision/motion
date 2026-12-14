import "../ported/helpers/preload-features"
import { act, fireEvent } from "@testing-library/react"
import { frame, motion, MotionConfig, processFrame } from "motion/react"
import { vi } from "vitest"
import {
    PointerEventFake,
    pointerDown,
    render,
} from "../ported/helpers/jest-setup"

describe("press, as in Motion 15", () => {
    test("a pointerup dispatched on window during a press cancels it", async () => {
        const onTap = vi.fn()
        const onTapCancel = vi.fn()
        const { container } = render(
            <motion.div onTap={onTap} onTapCancel={onTapCancel} />
        )
        pointerDown(container.firstChild as Element)
        act(() => {
            window.dispatchEvent(
                new PointerEventFake("pointerup", { isPrimary: true })
            )
        })
        await act(
            () => new Promise<void>((r) => frame.postRender(() => r()))
        )
        expect(onTap).not.toHaveBeenCalled()
        expect(onTapCancel).toHaveBeenCalledTimes(1)
    })
})

describe("drag release velocity, as in Motion 15", () => {
    /**
     * Six 20px moves 16ms apart, frames every 16.7ms. Motion 15 stamps
     * points with the frame time they're applied at, so the release
     * velocity is 120px over the time to the frame that applied the last
     * move: about 1,300px/s, not 120px over 80ms (1,500px/s).
     */
    test("points are timed by the frame that applies them", () => {
        let now = 1000
        const clock = vi.spyOn(performance, "now").mockImplementation(() => now)
        const pos = { x: 0, y: 0 }
        let velocity: any
        const { container } = render(
            <MotionConfig transformPagePoint={() => pos}>
                <motion.div
                    drag="x"
                    dragMomentum={false}
                    onDragEnd={(_: any, info: any) => (velocity = info.velocity)}
                />
            </MotionConfig>
        )
        const element = container.firstChild as Element
        const event = (type: string) =>
            new PointerEventFake(type, { isPrimary: true, button: 0 })
        try {
            // Settle anything scheduled by the render
            processFrame(now)
            let nextFrame = now + 1000 / 120
            const advance = (to: number) => {
                while (nextFrame <= to) {
                    now = nextFrame
                    processFrame(now)
                    nextFrame += 1000 / 60
                }
                now = to
            }
            const start = now
            act(() => {
                fireEvent(element, event("pointerdown"))
                for (let i = 1; i <= 6; i++) {
                    advance(start + (i - 1) * 16)
                    pos.x = i * 20
                    window.dispatchEvent(event("pointermove"))
                }
                advance(start + 96)
                window.dispatchEvent(event("pointerup"))
                advance(start + 150)
            })
        } finally {
            clock.mockRestore()
        }
        // 120px over 91.7ms
        expect(Math.round(velocity.x)).toBe(1309)
    })
})
