import { fireEvent } from "@testing-library/dom"
import { processFrame } from "motion-dom"
import { act, useState } from "react"
import {
    AnimatePresence,
    BoundingBox,
    DragConstraintsFunction,
    motion,
    MotionConfig,
    motionValue,
    MotionValue,
    useWillChange,
} from "../../../"
import {
    pointerDown,
    pointerMove,
    pointerUp,
    render,
} from "../../../jest.setup"
import { WillChangeMotionValue } from "../../../value/use-will-change/WillChangeMotionValue"
import { nextFrame } from "../../__tests__/utils"
import { deferred, drag, dragFrame, MockDrag, Point, sleep } from "./utils"

describe("drag", () => {
    test("onDragStart fires", async () => {
        const onDragStart = jest.fn()
        const Component = () => (
            <MockDrag>
                <motion.div drag onDragStart={onDragStart} />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(100, 100)

        pointer.end()

        await nextFrame()

        expect(onDragStart).toBeCalledTimes(1)
    })
})

describe("dragging", () => {
    test("willChange is applied correctly", async () => {
        const willChange = new WillChangeMotionValue("auto")
        const Component = () => (
            <MockDrag>
                <motion.div
                    data-testid="draggable"
                    drag
                    dragTransition={{
                        bounceStiffness: 100000,
                        bounceDamping: 100000,
                    }}
                    style={{ willChange }}
                />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(100, 100)

        await nextFrame()

        expect(expect(willChange.get()).toBe("transform"))

        pointer.end()
    })

    test("willChange is applied correctly when other values are animating", async () => {
        const Component = () => {
            const willChange = useWillChange()
            return (
                <MockDrag>
                    <motion.div
                        data-testid="draggable"
                        drag="y"
                        dragTransition={{
                            bounceStiffness: 100000,
                            bounceDamping: 100000,
                        }}
                        initial={{ x: 0 }}
                        animate={{ x: 100 }}
                        transition={{ duration: 5 }}
                        style={{ willChange }}
                    />
                </MockDrag>
            )
        }

        const { container, getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(100, 100)

        await nextFrame()

        expect(getByTestId("draggable")).toHaveStyle("will-change: transform;")

        pointer.end()

        await nextFrame()

        expect(getByTestId("draggable")).toHaveStyle("will-change: transform;")
    })

    test("dragStart doesn't fire if dragListener === false", async () => {
        const onDragStart = jest.fn()
        const Component = () => (
            <MockDrag>
                <motion.div
                    drag
                    dragListener={false}
                    onDragStart={onDragStart}
                />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(100, 100)

        pointer.end()

        await nextFrame()

        expect(onDragStart).toBeCalledTimes(0)
    })

    test("dragEnd fires", async () => {
        const onDragEnd = jest.fn()
        const Component = () => (
            <MockDrag>
                <motion.div drag onDragEnd={onDragEnd} />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(100, 100)
        pointer.end()

        await nextFrame()

        expect(onDragEnd).toBeCalledTimes(1)
    })

    test("disabling drag from onDrag ends the gesture (#2248)", async () => {
        const y = motionValue(0)
        const onDragEnd = jest.fn()
        const onDragTransitionEnd = deferred()

        const Component = () => {
            const [isEnabled, setIsEnabled] = useState(true)

            return (
                <MockDrag>
                    <motion.div
                        drag={isEnabled && "y"}
                        dragSnapToOrigin
                        dragTransition={{
                            bounceStiffness: 100000,
                            bounceDamping: 100000,
                        }}
                        style={{ y }}
                        onDrag={(_, { offset }) =>
                            offset.y > 100 && setIsEnabled(false)
                        }
                        onDragEnd={onDragEnd}
                        onDragTransitionEnd={onDragTransitionEnd.resolve}
                    />
                </MockDrag>
            )
        }

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        // Pointer is never released
        const pointer = await drag(container.firstChild).to(0, 50)
        await pointer.to(0, 150)
        await nextFrame()

        expect(onDragEnd).toBeCalledTimes(1)

        await onDragTransitionEnd.promise
        expect(y.get()).toBe(0)

        // Further pointer movement no longer drags the element
        await pointer.to(0, 300)
        expect(y.get()).toBe(0)

        pointer.end()
        await nextFrame()
        expect(onDragEnd).toBeCalledTimes(1)
    })

    test("dragEnd fires when a child stops pointerup propagation (#2794)", async () => {
        const onDragEnd = jest.fn()
        const Component = () => (
            <MockDrag>
                <motion.div drag="y" onDragEnd={onDragEnd}>
                    <div
                        data-testid="child"
                        onPointerUp={(event) => event.stopPropagation()}
                    />
                </motion.div>
            </MockDrag>
        )

        const { container, getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        await drag(container.firstChild).to(0, 100)

        pointerUp(getByTestId("child"))

        await nextFrame()

        expect(onDragEnd).toBeCalledTimes(1)
    })

    test("applies a pointermove that arrives in the same frame as pointerup", async () => {
        const x = motionValue(0)
        const onDragEnd = jest.fn()
        const pos = { x: 0, y: 0 }
        const Component = () => (
            <MotionConfig transformPagePoint={() => pos}>
                <motion.div
                    drag="x"
                    dragMomentum={false}
                    onDragEnd={onDragEnd}
                    style={{ x }}
                />
            </MotionConfig>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        pointerDown(container.firstChild as Element)
        pos.x = 10
        pointerMove(document.body)
        await nextFrame()
        expect(x.get()).toBe(10)

        pos.x = 100
        pointerMove(document.body)
        pointerUp(container.firstChild as Element)
        await nextFrame()

        expect(x.get()).toBe(100)
        expect(onDragEnd).toBeCalledTimes(1)
        expect(onDragEnd.mock.calls[0][1].offset.x).toBe(100)
    })

    test("dragEnd doesn't fire if dragging never initiated", async () => {
        const onDragEnd = jest.fn()
        const Component = () => (
            <MockDrag>
                <motion.div drag="x" dragDirectionLock onDragEnd={onDragEnd} />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(0, 0)

        pointer.end()

        await nextFrame()

        expect(onDragEnd).not.toBeCalled()
    })

    test("dragEnd does fire even if the MotionValues were physically reset", async () => {
        const x = motionValue(0)
        const onDragStart = jest.fn()
        const onDragEnd = jest.fn()
        const Component = () => (
            <MockDrag>
                <motion.div
                    drag="x"
                    dragDirectionLock
                    onDrag={() => x.set(0)}
                    onDragStart={onDragStart}
                    onDragEnd={onDragEnd}
                    style={{ x }}
                />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(10, 0)

        pointer.end()

        await nextFrame()

        expect(onDragStart).toBeCalledTimes(1)
        expect(onDragEnd).toBeCalledTimes(1)
    })

    test("drag handlers aren't frozen at drag session start", async () => {
        let count = 0
        const onDragEnd = deferred()
        const Component = () => {
            const [increment, setIncrement] = useState(1)

            return (
                <MockDrag>
                    <motion.div
                        drag
                        onDragStart={() => {
                            count += increment
                            setIncrement(2)
                        }}
                        onDrag={() => {
                            count += increment
                        }}
                        onDragEnd={() => {
                            count += increment + 1
                            onDragEnd.resolve()
                        }}
                    />
                </MockDrag>
            )
        }

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(100, 100) // + 1 + 2 = 3
        // Move fires twice + 2 = 5, if this changes in the future it's probably just
        // a change in frame scheduling.
        await dragFrame.postRender() // + 2 = 7
        await pointer.to(50, 50) // + 2 = 9
        await dragFrame.postRender() // + 2 = 11
        pointer.end() // + 3 = 14
        await onDragEnd.promise

        expect(count).toBeGreaterThanOrEqual(11)
    })

    test("dragEnd returns transformed pointer", async () => {
        const onDragEnd = deferred<Point>()
        const p: Point = { x: 0, y: 0 }

        const Component = () => (
            <MockDrag>
                <motion.div
                    data-testid="draggable"
                    drag
                    onDrag={(_e, { point }) => {
                        p.x = point.x
                        p.y = point.y
                    }}
                    onDragEnd={(_e, { point }) => {
                        onDragEnd.resolve(point)
                    }}
                    style={{ x: 100, y: 100 }}
                />
            </MockDrag>
        )

        const { getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(getByTestId("draggable")).to(50, 50)
        pointer.end()

        await expect(onDragEnd.promise).resolves.toEqual(p)
    })

    test("panSessionStart fires", async () => {
        const onDragStart = jest.fn()
        const Component = () => (
            <MockDrag>
                <motion.div drag onPanSessionStart={onDragStart} />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(100, 100)
        pointer.end()

        await nextFrame()

        expect(onDragStart).toBeCalledTimes(1)
    })

    test("dragTransitionEnd fires", async () => {
        const onDragTransitionEnd = deferred<boolean>()
        const Component = () => (
            <MockDrag>
                <motion.div
                    drag
                    onDragTransitionEnd={() =>
                        onDragTransitionEnd.resolve(true)
                    }
                    dragConstraints={{
                        top: 0,
                        left: 0,
                        right: 0,
                        bottom: 0,
                    }}
                    dragTransition={{
                        bounceStiffness: 100000,
                        bounceDamping: 100000,
                    }}
                />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(1, 1)
        await pointer.to(50, 50)
        pointer.end()

        expect(onDragTransitionEnd.promise).resolves.toBe(true)
    })

    test("drag momentum is applied", async () => {
        const x = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div drag="x" style={{ x }} />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(1, 1)
        await pointer.to(50, 50)
        pointer.end()

        /**
         * Wait on frames, not wall-clock time: on a loaded machine 40ms can
         * pass with only the animation's first frame (where it's still at
         * the release point) having run.
         */
        await nextFrame()
        await nextFrame()

        expect(x.get()).toBeGreaterThan(50)
    })

    test.skip("outputs to external values if provided", async () => {
        const externalX = motionValue(0)
        const externalY = motionValue(0)
        const x = motionValue(0)
        const y = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div
                    drag
                    _dragX={externalX}
                    _dragY={externalY}
                    style={{ x, y }}
                />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(1, 1)
        await pointer.to(50, 50)
        pointer.end()

        expect({
            x: x.get(),
            y: y.get(),
            externalX: externalX.get(),
            externalY: externalY.get(),
        }).toEqual({
            x: 0,
            y: 0,
            externalX: 50,
            externalY: 50,
        })
    })

    test.skip("drag momentum is applied to external values", async () => {
        const x = motionValue(0)
        const dragX = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div drag="x" _dragX={dragX} style={{ x }} />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(1, 1)
        await pointer.to(50, 50)
        pointer.end()

        const checkPointer = new Promise<void>((resolve) => {
            setTimeout(() => {
                expect(dragX.get()).toBeGreaterThan(50)
                expect(x.get()).toBe(0)
                resolve()
            }, 40)
        })

        return checkPointer
    })

    test("limit to initial direction: x", async () => {
        const x = motionValue(0)
        const y = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div drag dragDirectionLock style={{ x, y }} />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(100, 0)
        await pointer.to(50, 4)
        await pointer.to(200, 10)
        pointer.end()

        expect({
            x: x.get(),
            y: y.get(),
        }).toEqual({
            x: 200,
            y: 0,
        })
    })

    test("limit to initial direction: y", async () => {
        const x = motionValue(0)
        const y = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div drag="y" dragDirectionLock style={{ x, y }} />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(0, 100)
        await pointer.to(4, 50)
        await pointer.to(10, 200)
        pointer.end()

        expect({
            x: x.get(),
            y: y.get(),
        }).toEqual({
            x: 0,
            y: 200,
        })
    })

    test("block drag propagation", async () => {
        const childX = motionValue(0)
        const parentX = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div drag="x" style={{ x: parentX }}>
                    <motion.div
                        data-testid="child"
                        drag
                        style={{ x: childX }}
                    />
                </motion.div>
            </MockDrag>
        )

        const { getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(getByTestId("child")).to(10, 0)
        await pointer.to(20, 0)
        pointer.end()

        expect({
            parentX: parentX.get(),
            childX: childX.get(),
        }).toEqual({
            parentX: 0,
            childX: 20,
        })
    })

    test("block drag propagation release velocity", async () => {
        const childX = motionValue(0)
        const parentX = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div drag="x" style={{ x: parentX }}>
                    <motion.div
                        data-testid="child"
                        drag
                        style={{ x: childX }}
                    />
                </motion.div>
            </MockDrag>
        )

        const { getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(getByTestId("child")).to(10, 0)
        await pointer.to(20, 0)
        pointer.end()

        expect(parentX.get()).toEqual(0)
    })

    test("block drag propagation even after parent has been dragged", async () => {
        const childX = motionValue(0)
        const parentX = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div
                    data-testid="parent"
                    drag="x"
                    style={{ x: parentX }}
                >
                    <motion.div
                        data-testid="child"
                        drag
                        style={{ x: childX }}
                    />
                </motion.div>
            </MockDrag>
        )

        const { getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        let pointer = await drag(getByTestId("parent")).to(10, 0)
        await pointer.to(20, 0)
        pointer.end()

        pointer = await drag(getByTestId("child")).to(10, 0)
        await pointer.to(20, 0)
        pointer.end()

        expect(parentX.get()).toBeCloseTo(20)
        expect(childX.get()).toBeCloseTo(20)
    })

    test("whileDrag applies animation state", async () => {
        const opacity = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div
                    drag
                    whileDrag={{ opacity: 0.5 }}
                    transition={{ type: false }}
                    style={{ opacity }}
                />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(0, 100)
        await pointer.to(4, 50)
        expect(opacity.get()).toBe(0.5)
        await pointer.to(10, 200)
        pointer.end()

        await nextFrame()
        expect(opacity.get()).toBe(0)
    })

    test("enable drag propagation", async () => {
        const childX = motionValue(0)
        const parentX = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div drag="x" style={{ x: parentX }}>
                    <motion.div
                        data-testid="child"
                        drag="x"
                        dragPropagation
                        style={{ x: childX }}
                    />
                </motion.div>
            </MockDrag>
        )

        const { getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(getByTestId("child")).to(10, 0)
        await pointer.to(20, 0)
        pointer.end()

        expect({
            parentX: parentX.get(),
            childX: childX.get(),
        }).toEqual({
            parentX: 20,
            childX: 20,
        })
    })

    test("allow drag propagation on opposing axis", async () => {
        const parentX = motionValue(0)
        const parentY = motionValue(0)
        const childX = motionValue(0)
        const childY = motionValue(0)

        const Component = () => (
            <MockDrag>
                <motion.div drag="x" style={{ x: parentX, y: parentY }}>
                    <motion.div
                        data-testid="child"
                        drag="y"
                        style={{ x: childX, y: childY }}
                    />
                </motion.div>
            </MockDrag>
        )

        const { getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(getByTestId("child")).to(10, 10)

        await pointer.to(20, 20)
        pointer.end()

        expect({
            parentX: parentX.get(),
            parentY: parentY.get(),
            childX: childX.get(),
            childY: childY.get(),
        }).toEqual({
            parentX: 20,
            parentY: 0,
            childX: 0,
            childY: 20,
        })
    })

    test("impose left drag constraint", async () => {
        const x = motionValue(0)
        const y = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div
                    drag
                    dragConstraints={{ left: -100 }}
                    dragElastic={false}
                    style={{ x, y }}
                />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(1, 1)
        await pointer.to(-200, 50)
        pointer.end()

        expect({
            x: x.get(),
            y: y.get(),
        }).toEqual({
            x: -100,
            y: 50,
        })
    })

    test("a dragConstraints function moves the element itself, across re-renders", async () => {
        const x = motionValue(0)
        const y = motionValue(0)
        const started = jest.fn()

        // Holds the element on the line y = x. A new function each render
        const Component = () => {
            const diagonal: DragConstraintsFunction = (context) => {
                started()
                const point = {
                    ...context.originPoint,
                    move() {
                        const along = (point.x + point.y) / 2
                        context.getAxisMotionValue("x").set(along)
                        context.getAxisMotionValue("y").set(along)
                    },
                    release: () => Promise.resolve(),
                }
                return point
            }

            return (
                <MockDrag>
                    <motion.div
                        drag
                        dragConstraints={diagonal}
                        dragMomentum={false}
                        style={{ x, y }}
                    />
                </MockDrag>
            )
        }

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(10, 0)
        rerender(<Component />)
        await pointer.to(30, 10)
        pointer.end()

        expect(started).toHaveBeenCalledTimes(1)
        expect({ x: x.get(), y: y.get() }).toEqual({ x: 20, y: 20 })
    })

    test("impose right drag constraint", async () => {
        const x = motionValue(0)
        const y = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div
                    drag
                    dragConstraints={{ right: 300 }}
                    dragElastic={false}
                    style={{ x, y }}
                />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(1, 1)
        await pointer.to(500, 50)
        pointer.end()

        expect({
            x: x.get(),
            y: y.get(),
        }).toEqual({
            x: 300,
            y: 50,
        })
    })

    test("impose top drag constraint", async () => {
        const x = motionValue(0)
        const y = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div
                    drag
                    dragConstraints={{ top: -100 }}
                    dragElastic={false}
                    style={{ x, y }}
                />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(1, 1)
        await pointer.to(500, -500)
        pointer.end()

        expect({
            x: x.get(),
            y: y.get(),
        }).toEqual({
            x: 500,
            y: -100,
        })
    })

    test("impose bottom drag constraint", async () => {
        const x = motionValue(0)
        const y = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div
                    drag
                    dragConstraints={{ bottom: 100 }}
                    dragElastic={false}
                    style={{ x, y }}
                />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(1, 1)
        await pointer.to(500, 500)
        pointer.end()

        expect({
            x: x.get(),
            y: y.get(),
        }).toEqual({
            x: 500,
            y: 100,
        })
    })

    test("drag constraints can be updated", async () => {
        const x = motionValue(0)
        const y = motionValue(0)
        const Component = ({
            constraints,
        }: {
            constraints: Partial<BoundingBox>
        }) => (
            <MockDrag>
                <motion.div
                    drag
                    dragConstraints={constraints}
                    dragElastic={false}
                    style={{ x, y }}
                />
            </MockDrag>
        )

        const { container, rerender } = render(
            <Component constraints={{ top: -100, bottom: 0 }} />
        )
        rerender(<Component constraints={{ top: -100, bottom: 0 }} />)
        rerender(<Component constraints={{ top: -50, bottom: 0 }} />)
        rerender(<Component constraints={{ top: -50, bottom: 0 }} />)

        const pointer = await drag(container.firstChild).to(1, 1)
        await pointer.to(500, -500)
        pointer.end()

        expect({
            x: x.get(),
            y: y.get(),
        }).toEqual({
            x: 500,
            y: -50,
        })
    })

    // TODO
    test.skip("updates position when updating drag constraints", async () => {
        const x = motionValue(100)
        const y = motionValue(100)
        const Component = ({
            constraints,
        }: {
            constraints: Partial<BoundingBox>
        }) => (
            <MockDrag>
                <motion.div
                    drag
                    dragConstraints={constraints}
                    dragElastic={false}
                    style={{ x, y }}
                />
            </MockDrag>
        )

        const { rerender } = render(
            <Component constraints={{ right: 42, bottom: 53 }} />
        )

        // Should have updated the x and y
        expect({
            x: x.get(),
            y: y.get(),
        }).toEqual({
            x: 42,
            y: 53,
        })

        // Should not updated when broadening the constraints
        rerender(
            <Component
                constraints={{ left: 10, top: 14, right: 100, bottom: 100 }}
            />
        )

        expect({
            x: x.get(),
            y: y.get(),
        }).toEqual({
            x: 42,
            y: 53,
        })

        // Should update when updating the constraints again
        render(<Component constraints={{ left: 60, top: 70 }} />)

        // Should have updated the x and y
        expect({
            x: x.get(),
            y: y.get(),
        }).toEqual({
            x: 60,
            y: 70,
        })
    })

    test("applies drag transition", async () => {
        const x = motionValue(0)
        const y = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div
                    style={{ x, y }}
                    drag="x"
                    dragConstraints={{ left: -500, right: 500 }}
                    dragElastic
                    dragMomentum={false}
                    dragTransition={{
                        bounceStiffness: 300000,
                        bounceDamping: 1000000,
                    }}
                />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(1, 1)
        await pointer.to(-500, 0)
        pointer.end()
        await sleep(50)

        // if we set really strong spring and animation has ended - this has worked
        expect(x.get()).toBeCloseTo(-500)
    })

    test("pointer down kills momentum", async () => {
        let lastX = 0
        const x = motionValue(0)
        const y = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div style={{ x, y }} drag />
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(container.firstChild).to(1, 1)
        await pointer.to(100, 100)
        pointer.end()

        lastX = x.get()
        pointerDown(container.firstChild as Element)
        await sleep(20)

        expect(x.get()).toBe(lastX)
    })

    // TODO
    test.skip("accepts new motion values", async () => {
        const a = motionValue(0)
        const b = motionValue(5)
        const Component = ({ x }: { x: MotionValue<number> }) => {
            return (
                <MockDrag>
                    <motion.div drag="x" style={{ x, y: 0 }} />
                </MockDrag>
            )
        }

        const { container, rerender } = render(<Component x={a} />)
        rerender(<Component x={b} />)
        rerender(<Component x={b} />)

        const pointer = await drag(container.firstChild).to(1, 1)
        await pointer.to(100, 100)
        pointer.end()

        expect(container.firstChild).toHaveStyle(
            "transform: translateX(105px) translateY(0px)"
        )
    })

    test("cleans up pan session event listeners when unmounting during active gesture", async () => {
        const x = motionValue(0)
        const y = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div drag style={{ x, y }} data-testid="draggable" />
            </MockDrag>
        )

        const { getByTestId, rerender, unmount } = render(<Component />)
        rerender(<Component />)

        // Start drag - this creates a PanSession with window event listeners
        const element = getByTestId("draggable")
        pointerDown(element)

        await nextFrame()

        // Track if window listeners exist by counting pointermove handlers
        // We'll fire a pointermove and check if x changed (it shouldn't after unmount)
        const xBefore = x.get()

        // Unmount while gesture is active
        unmount()

        await nextFrame()

        // Fire pointermove on window - should not affect anything since listeners should be cleaned up
        // If listeners weren't cleaned up, this could cause errors or memory leaks
        pointerMove(document.body)

        await nextFrame()

        // x should still be the same since component unmounted
        expect(x.get()).toBe(xBefore)
    })

    test("drag starts from the resolved value of a CSS variable (#2390)", async () => {
        const y = motionValue("var(--y)")
        const Component = () => (
            <MockDrag>
                <motion.div
                    data-testid="draggable"
                    drag="y"
                    dragMomentum={false}
                    style={{ y, "--y": "80px" } as any}
                />
            </MockDrag>
        )

        const { getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(getByTestId("draggable")).to(0, 10)

        // Dragging down 10px should continue from --y (80px), not
        // concatenate onto the "var(--y)" string.
        expect(y.get()).toBe(90)
        expect(getByTestId("draggable")).toHaveStyle(
            "transform: translateY(90px)"
        )

        pointer.end()
    })
})

describe("keyboard accessible elements", () => {
    test("drag gesture starts on a motion.button with drag prop", async () => {
        const onDragStart = jest.fn()
        const x = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.button
                    data-testid="draggable-button"
                    drag
                    onDragStart={onDragStart}
                    style={{ x }}
                />
            </MockDrag>
        )

        const { getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(getByTestId("draggable-button")).to(100, 100)
        pointer.end()

        await nextFrame()

        expect(onDragStart).toBeCalledTimes(1)
        expect(x.get()).toBeGreaterThanOrEqual(100)
    })

    test("drag gesture starts on a motion.input with drag prop", async () => {
        const onDragStart = jest.fn()
        const x = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.input
                    data-testid="draggable-input"
                    drag
                    onDragStart={onDragStart}
                    style={{ x }}
                />
            </MockDrag>
        )

        const { getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(getByTestId("draggable-input")).to(100, 100)
        pointer.end()

        await nextFrame()

        expect(onDragStart).toBeCalledTimes(1)
        expect(x.get()).toBeGreaterThanOrEqual(100)
    })

    test("drag gesture starts on a motion.a with drag prop", async () => {
        const onDragStart = jest.fn()
        const x = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.a
                    data-testid="draggable-link"
                    drag
                    onDragStart={onDragStart}
                    style={{ x }}
                    href="#"
                />
            </MockDrag>
        )

        const { getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(getByTestId("draggable-link")).to(100, 100)
        pointer.end()

        await nextFrame()

        expect(onDragStart).toBeCalledTimes(1)
        expect(x.get()).toBeGreaterThanOrEqual(100)
    })

    test("drag gesture does not start when clicking a child input", async () => {
        const onDragStart = jest.fn()
        const x = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div
                    data-testid="draggable"
                    drag
                    onDragStart={onDragStart}
                    style={{ x }}
                >
                    <input data-testid="child-input" />
                </motion.div>
            </MockDrag>
        )

        const { getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(
            getByTestId("draggable"),
            getByTestId("child-input")
        ).to(100, 100)
        pointer.end()

        await nextFrame()

        expect(onDragStart).toBeCalledTimes(0)
        expect(x.get()).toBe(0)
    })

    test("drag gesture does not start when clicking a child textarea", async () => {
        const onDragStart = jest.fn()
        const x = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div
                    data-testid="draggable"
                    drag
                    onDragStart={onDragStart}
                    style={{ x }}
                >
                    <textarea data-testid="child-textarea" />
                </motion.div>
            </MockDrag>
        )

        const { getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(
            getByTestId("draggable"),
            getByTestId("child-textarea")
        ).to(100, 100)
        pointer.end()

        await nextFrame()

        expect(onDragStart).toBeCalledTimes(0)
        expect(x.get()).toBe(0)
    })

    test("drag gesture does not start when clicking a child select", async () => {
        const onDragStart = jest.fn()
        const x = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div
                    data-testid="draggable"
                    drag
                    onDragStart={onDragStart}
                    style={{ x }}
                >
                    <select data-testid="child-select">
                        <option>Option 1</option>
                    </select>
                </motion.div>
            </MockDrag>
        )

        const { getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(
            getByTestId("draggable"),
            getByTestId("child-select")
        ).to(100, 100)
        pointer.end()

        await nextFrame()

        expect(onDragStart).toBeCalledTimes(0)
        expect(x.get()).toBe(0)
    })

    test("drag gesture starts when clicking a child button", async () => {
        const onDragStart = jest.fn()
        const x = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div
                    data-testid="draggable"
                    drag
                    onDragStart={onDragStart}
                    style={{ x }}
                >
                    <button data-testid="child-button">Click me</button>
                </motion.div>
            </MockDrag>
        )

        const { getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(
            getByTestId("draggable"),
            getByTestId("child-button")
        ).to(100, 100)
        pointer.end()

        await nextFrame()

        expect(onDragStart).toBeCalledTimes(1)
        expect(x.get()).toBeGreaterThanOrEqual(100)
    })

    test("drag gesture starts when clicking a child link", async () => {
        const onDragStart = jest.fn()
        const x = motionValue(0)
        const Component = () => (
            <MockDrag>
                <motion.div
                    data-testid="draggable"
                    drag
                    onDragStart={onDragStart}
                    style={{ x }}
                >
                    <a data-testid="child-link" href="#">
                        Click me
                    </a>
                </motion.div>
            </MockDrag>
        )

        const { getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(
            getByTestId("draggable"),
            getByTestId("child-link")
        ).to(100, 100)
        pointer.end()

        await nextFrame()

        expect(onDragStart).toBeCalledTimes(1)
        expect(x.get()).toBeGreaterThanOrEqual(100)
    })
})

describe("drag with AnimatePresence initial={false}", () => {
    test("drag starts from animate value, not initial value", async () => {
        const Component = () => (
            <AnimatePresence initial={false}>
                <MockDrag>
                    <motion.div
                        data-testid="draggable"
                        drag="y"
                        dragMomentum={false}
                        initial={{ y: 200 }}
                        animate={{ y: 0 }}
                    />
                </MockDrag>
            </AnimatePresence>
        )

        const { getByTestId, rerender } = render(<Component />)
        rerender(<Component />)

        const pointer = await drag(getByTestId("draggable")).to(0, 10)

        // After dragging down 10px, transform should reflect y = 10
        // (drag offset from animate.y = 0), not y = 210 (drag offset from
        // initial.y = 200).
        expect(getByTestId("draggable")).toHaveStyle(
            "transform: translateY(10px)"
        )

        pointer.end()
    })
})

describe("drag release velocity", () => {
    /**
     * Six 20px moves 16ms apart, frames every 16.7ms. Points are stamped
     * with the time of the frame that applies them, so the release
     * velocity is 120px over the time to the frame that applied the last
     * move: about 1,300px/s, not 120px over 80ms (1,500px/s).
     */
    test("points are timed by the frame that applies them", () => {
        let now = 1000
        const clock = jest
            .spyOn(performance, "now")
            .mockImplementation(() => now)
        const pos = { x: 0, y: 0 }
        let velocity: any
        const { container } = render(
            <MotionConfig transformPagePoint={() => pos}>
                <motion.div
                    drag="x"
                    dragMomentum={false}
                    onDragEnd={(_, info) => (velocity = info.velocity)}
                />
            </MotionConfig>
        )
        const element = container.firstChild as Element
        const event = (type: string) =>
            new PointerEvent(type, { isPrimary: true, button: 0 } as any)
        try {
            // Settle anything scheduled by the render
            processFrame(now)
            let next = now + 1000 / 120
            const advance = (to: number) => {
                while (next <= to) {
                    now = next
                    processFrame(now)
                    next += 1000 / 60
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
