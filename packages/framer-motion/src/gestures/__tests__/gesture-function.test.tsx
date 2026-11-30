import { fireEvent } from "@testing-library/react"
import { visualElementStore } from "motion-dom"
import { MotionGlobalConfig } from "motion-utils"
import { useState } from "react"
import { animate, motion } from "../../"
import {
    pointerDown,
    pointerEnter,
    pointerLeave,
    pointerUp,
    render,
} from "../../jest.setup"
import { nextFrame, stepFrames } from "./utils"

const linear = { duration: 1, ease: "linear" } as const

const opacityOf = (element: Element) =>
    parseFloat((element as HTMLElement).style.opacity)

afterEach(() => {
    MotionGlobalConfig.useManualTiming = false
})

describe("function-form gesture props", () => {
    test("whileHover runs in a scope rooted at the element", async () => {
        const whileHover = jest.fn()
        const { container } = render(<motion.div whileHover={whileHover} />)
        const element = container.firstChild as Element

        pointerEnter(element)
        expect(whileHover).toHaveBeenCalledTimes(1)
        expect(whileHover.mock.calls[0][0]).toBe(element)
        expect(whileHover.mock.calls[0][1].state).toBe("active")
    })

    test("a plain child returns to its base after hover ends", async () => {
        const { container } = render(
            <motion.div
                transition={{ type: false }}
                whileHover={() => {
                    animate(".icon", { opacity: 0.5 }, { type: false })
                }}
            >
                <span className="icon" style={{ opacity: 1 }} />
            </motion.div>
        )
        const element = container.firstChild as Element
        const icon = element.querySelector(".icon")!

        pointerEnter(element)
        await nextFrame()
        expect(opacityOf(icon)).toBe(0.5)

        pointerLeave(element)
        await nextFrame()
        await nextFrame()
        expect(opacityOf(icon)).toBe(1)
    })

    test("selectors resolve within the element", async () => {
        const { container } = render(
            <div>
                <motion.div
                    data-testid="a"
                    transition={{ type: false }}
                    whileHover={() => {
                        animate(".icon", { opacity: 0.5 }, { type: false })
                    }}
                >
                    <span className="icon" style={{ opacity: 1 }} />
                </motion.div>
                <span className="icon outside" style={{ opacity: 1 }} />
            </div>
        )
        const element = container.querySelector("[data-testid='a']")!

        pointerEnter(element)
        await nextFrame()
        expect(opacityOf(element.querySelector(".icon")!)).toBe(0.5)
        expect(opacityOf(container.querySelector(".outside")!)).toBe(1)
    })

    test("a motion child returns to its animate value", async () => {
        const Component = ({ childOpacity }: { childOpacity: number }) => (
            <motion.div
                transition={{ type: false }}
                whileHover={() => {
                    animate(".icon", { opacity: 0.2 }, { type: false })
                }}
            >
                <motion.span
                    className="icon"
                    initial={false}
                    animate={{ opacity: childOpacity }}
                    transition={{ type: false }}
                />
            </motion.div>
        )
        const { container, rerender } = render(<Component childOpacity={0.8} />)
        const element = container.firstChild as Element
        const icon = element.querySelector(".icon")!
        await nextFrame()
        expect(opacityOf(icon)).toBe(0.8)

        pointerEnter(element)
        await nextFrame()
        expect(opacityOf(icon)).toBe(0.2)

        pointerLeave(element)
        await nextFrame()
        await nextFrame()
        expect(opacityOf(icon)).toBe(0.8)

        /**
         * The base is read when the gesture ends, so a changed animate
         * prop is respected.
         */
        pointerEnter(element)
        await nextFrame()
        rerender(<Component childOpacity={0.6} />)
        await nextFrame()
        pointerLeave(element)
        await nextFrame()
        await nextFrame()
        expect(opacityOf(icon)).toBe(0.6)
    })

    test("ending mid-animation returns from the current value", async () => {
        const { container } = render(
            <motion.div
                transition={linear}
                whileHover={() => {
                    animate(".icon", { opacity: 0 }, linear)
                }}
            >
                <span className="icon" style={{ opacity: 1 }} />
            </motion.div>
        )
        const element = container.firstChild as Element
        const icon = element.querySelector(".icon")!

        await stepFrames(50)
        pointerEnter(element)
        await stepFrames(500)
        const reached = opacityOf(icon)
        expect(reached).toBeGreaterThan(0.3)
        expect(reached).toBeLessThan(0.7)

        pointerLeave(element)
        await stepFrames(500)
        // Halfway from where it was to 1
        expect(opacityOf(icon)).toBeCloseTo(reached + (1 - reached) / 2, 1)

        await stepFrames(600)
        expect(opacityOf(icon)).toBe(1)
    })

    test("the return uses the component's out transition", async () => {
        const { container } = render(
            <motion.div
                transition={{ type: false, out: linear }}
                whileHover={() => {
                    animate(".icon", { opacity: 0 }, { type: false })
                }}
            >
                <span className="icon" style={{ opacity: 1 }} />
            </motion.div>
        )
        const element = container.firstChild as Element
        const icon = element.querySelector(".icon")!

        await stepFrames(50)
        pointerEnter(element)
        await stepFrames(50)
        expect(opacityOf(icon)).toBe(0)

        pointerLeave(element)
        await stepFrames(500)
        expect(opacityOf(icon)).toBeCloseTo(0.5, 1)
    })

    test("re-hover during the return restarts from the current value", async () => {
        const whileHover = jest.fn(() => {
            animate(".icon", { opacity: 0 }, linear)
        })
        const { container } = render(
            <motion.div transition={linear} whileHover={whileHover}>
                <span className="icon" style={{ opacity: 1 }} />
            </motion.div>
        )
        const element = container.firstChild as Element
        const icon = element.querySelector(".icon")!

        await stepFrames(50)
        pointerEnter(element)
        await stepFrames(1100)
        expect(opacityOf(icon)).toBe(0)

        pointerLeave(element)
        await stepFrames(500)
        const reached = opacityOf(icon)
        expect(reached).toBeCloseTo(0.5, 1)

        pointerEnter(element)
        expect(whileHover).toHaveBeenCalledTimes(2)
        const value = visualElementStore.get(icon)!.getValue("opacity")!
        await stepFrames(500)
        expect(opacityOf(icon)).toBeCloseTo(reached / 2, 1)

        // The return was stopped, so nothing pulls it back up
        await stepFrames(600)
        expect(opacityOf(icon)).toBe(0)
        expect(value.isAnimating()).toBe(false)

        pointerLeave(element)
        await stepFrames(1100)
        expect(opacityOf(icon)).toBe(1)
    })

    test("overlapping hover and tap return to the hover value, then base", async () => {
        const { container } = render(
            <motion.div
                transition={{ type: false }}
                whileHover={() => {
                    animate(".icon", { opacity: 0.5 }, { type: false })
                }}
                whileTap={() => {
                    animate(".icon", { opacity: 0.2 }, { type: false })
                }}
            >
                <span className="icon" style={{ opacity: 1 }} />
            </motion.div>
        )
        const element = container.firstChild as Element
        const icon = element.querySelector(".icon")!

        pointerEnter(element)
        await nextFrame()
        expect(opacityOf(icon)).toBe(0.5)

        pointerDown(element)
        await nextFrame()
        expect(opacityOf(icon)).toBe(0.2)

        pointerUp(element)
        await nextFrame()
        await nextFrame()
        expect(opacityOf(icon)).toBe(0.5)

        pointerLeave(element)
        await nextFrame()
        await nextFrame()
        expect(opacityOf(icon)).toBe(1)
    })

    test("hover ending under an active tap leaves the tap value", async () => {
        const { container } = render(
            <motion.div
                transition={{ type: false }}
                whileHover={() => {
                    animate(".icon", { opacity: 0.5 }, { type: false })
                }}
                whileTap={() => {
                    animate(".icon", { opacity: 0.2 }, { type: false })
                }}
            >
                <span className="icon" style={{ opacity: 1 }} />
            </motion.div>
        )
        const element = container.firstChild as Element
        const icon = element.querySelector(".icon")!

        pointerEnter(element)
        pointerDown(element)
        await nextFrame()
        pointerLeave(element)
        await nextFrame()
        await nextFrame()
        expect(opacityOf(icon)).toBe(0.2)

        pointerUp(element)
        await nextFrame()
        await nextFrame()
        expect(opacityOf(icon)).toBe(1)
    })

    test("the component's own keys return to its animate prop", async () => {
        const { container } = render(
            <motion.div
                initial={false}
                animate={{ opacity: 0.9 }}
                transition={{ type: false }}
                whileHover={(element) => {
                    animate(element, { opacity: 0.3, x: 50 }, { type: false })
                }}
            />
        )
        const element = container.firstChild as HTMLElement
        await nextFrame()
        expect(element.style.opacity).toBe("0.9")

        pointerEnter(element)
        await nextFrame()
        expect(element.style.opacity).toBe("0.3")
        expect(element.style.transform).toBe("translateX(50px)")

        pointerLeave(element)
        await nextFrame()
        await nextFrame()
        expect(element.style.opacity).toBe("0.9")
        expect(element.style.transform).toBe("none")

        // The animation state still owns the value afterwards
        const ve = visualElementStore.get(element)!
        expect(ve.animationState.getState().whileHover.isActive).toBe(false)
    })

    test("whileFocus as a function", async () => {
        const { container } = render(
            <motion.button
                transition={{ type: false }}
                whileFocus={() => {
                    animate(".icon", { opacity: 0.5 }, { type: false })
                }}
            >
                <span className="icon" style={{ opacity: 1 }} />
            </motion.button>
        )
        const element = container.firstChild as HTMLElement
        const icon = element.querySelector(".icon")!
        element.matches = () => true

        fireEvent.focus(element)
        await nextFrame()
        expect(opacityOf(icon)).toBe(0.5)

        fireEvent.blur(element)
        await nextFrame()
        await nextFrame()
        expect(opacityOf(icon)).toBe(1)
    })

    test("animate(sequence) in the function returns too", async () => {
        const { container } = render(
            <motion.div
                transition={{ type: false }}
                whileHover={() => {
                    animate([
                        [".icon", { opacity: 0.5 }, { duration: 0.1 }],
                        [".label", { opacity: 0.4 }, { duration: 0.1 }],
                    ])
                }}
            >
                <span className="icon" style={{ opacity: 1 }} />
                <span className="label" style={{ opacity: 1 }} />
            </motion.div>
        )
        const element = container.firstChild as Element
        const icon = element.querySelector(".icon")!
        const label = element.querySelector(".label")!

        await stepFrames(50)
        pointerEnter(element)
        await stepFrames(300)
        expect(opacityOf(icon)).toBe(0.5)
        expect(opacityOf(label)).toBe(0.4)

        pointerLeave(element)
        await stepFrames(50)
        expect(opacityOf(icon)).toBe(1)
        expect(opacityOf(label)).toBe(1)
    })

    test("object-form whileHover is unchanged", async () => {
        const { container } = render(
            <motion.div
                style={{ opacity: 1 }}
                transition={{ type: false }}
                whileHover={{ opacity: 0.5 }}
            />
        )
        const element = container.firstChild as HTMLElement

        pointerEnter(element)
        await nextFrame()
        expect(element.style.opacity).toBe("0.5")

        pointerLeave(element)
        await nextFrame()
        expect(element.style.opacity).toBe("1")
    })

    test("a function isn't resolved as a variant or propagated", async () => {
        const whileHover = jest.fn()
        const { container } = render(
            <motion.div whileHover={whileHover}>
                <motion.span
                    className="icon"
                    style={{ opacity: 1 }}
                    variants={{ hover: { opacity: 0 } }}
                    transition={{ type: false }}
                />
            </motion.div>
        )
        const element = container.firstChild as Element
        const child = visualElementStore.get(element.querySelector(".icon"))!

        pointerEnter(element)
        await nextFrame()
        expect(whileHover).toHaveBeenCalledTimes(1)
        expect(whileHover.mock.calls[0][0]).toBe(element)
        expect(child.animationState.getState().whileHover.isActive).toBe(false)
        expect(opacityOf(element.querySelector(".icon")!)).toBe(1)
    })

    test("a returned function is called when the gesture ends", async () => {
        const cleanup = jest.fn()
        const { container } = render(<motion.div whileHover={() => cleanup} />)
        const element = container.firstChild as Element

        pointerEnter(element)
        expect(cleanup).not.toHaveBeenCalled()

        pointerLeave(element)
        expect(cleanup).toHaveBeenCalledTimes(1)
    })

    test("unmount stops the animations it started", async () => {
        const Component = () => {
            const [isShown, setShown] = useState(true)
            return (
                <div>
                    <span className="outside" style={{ opacity: 1 }} />
                    {isShown && (
                        <motion.div
                            data-testid="target"
                            onClick={() => setShown(false)}
                            whileHover={() => {
                                animate(
                                    document.querySelector(".outside")!,
                                    { opacity: 0 },
                                    linear
                                )
                            }}
                        />
                    )}
                </div>
            )
        }
        const { container, getByTestId } = render(<Component />)
        const outside = container.querySelector(".outside")!
        const element = getByTestId("target")

        await stepFrames(50)
        pointerEnter(element)
        await stepFrames(300)
        const reached = opacityOf(outside)
        expect(reached).toBeLessThan(1)

        fireEvent.click(element)
        await stepFrames(300)
        expect(opacityOf(outside)).toBe(reached)
    })
})
