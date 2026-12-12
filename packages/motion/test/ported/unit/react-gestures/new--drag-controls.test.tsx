import "../../helpers/preload-features"
import { act } from "react"
import { motion, motionValue, useDragControls } from "motion/react"
import type { DragControls } from "motion/react"
import { dragFrame, MockDrag, drag } from "../../helpers/drag-utils"
import { nextFrame } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

describe("DragControls", () => {
    const setup = (options?: { distanceThreshold?: number }) => {
        const onDragStart = vi.fn()
        const onDragEnd = vi.fn()
        const x = motionValue(0)
        let controls: DragControls
        const Component = () => {
            controls = useDragControls()
            return (
                <MockDrag>
                    <div
                        data-testid="handle"
                        onPointerDown={(e) => controls.start(e, options)}
                    />
                    <motion.div
                        data-testid="box"
                        drag="x"
                        dragControls={controls}
                        dragListener={false}
                        dragMomentum={false}
                        onDragStart={onDragStart}
                        onDragEnd={onDragEnd}
                        style={{ x }}
                    />
                </MockDrag>
            )
        }
        const result = render(<Component />)
        return {
            ...result,
            onDragStart,
            onDragEnd,
            x,
            controls: () => controls,
        }
    }

    test("distanceThreshold sets the distance before the drag starts", async () => {
        const { getByTestId, onDragStart } = setup({ distanceThreshold: 20 })
        const pointer = await drag(
            getByTestId("box"),
            getByTestId("handle")
        ).to(10, 0)
        expect(onDragStart).not.toHaveBeenCalled()
        await pointer.to(30, 0)
        expect(onDragStart).toHaveBeenCalledTimes(1)
        pointer.end()
    })

    test("stop() ends the drag with onDragEnd", async () => {
        const { getByTestId, onDragEnd, x, controls } = setup()
        await drag(getByTestId("box"), getByTestId("handle")).to(50, 0)
        expect(x.get()).toBe(50)
        act(() => controls().stop())
        await nextFrame()
        expect(onDragEnd).toHaveBeenCalledTimes(1)
    })

    test("cancel() ends the drag without onDragEnd", async () => {
        const { getByTestId, onDragEnd, x, controls } = setup()
        const pointer = await drag(
            getByTestId("box"),
            getByTestId("handle")
        ).to(50, 0)
        act(() => controls().cancel())
        await pointer.to(100, 0)
        await dragFrame.postRender()
        pointer.end()
        await nextFrame()
        expect(onDragEnd).not.toHaveBeenCalled()
        expect(x.get()).toBe(50)
    })
})
