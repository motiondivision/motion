// Ported from packages/framer-motion/src/gestures/__tests__/pinch.test.tsx
import "../../helpers/preload-features"
import type { Mock, MockInstance, Mocked, MockedFunction } from "vitest"
import { useState } from "react"
import { act } from "react"
import { motionValue, domMax, LazyMotion, m, motion, pinchFeatures } from "motion/react"
import { nextFrame } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

function pointer(
    target: EventTarget,
    type: string,
    pointerId: number,
    clientX: number,
    clientY = 0
) {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.assign(event, {
        pointerId,
        isPrimary: pointerId === 1,
        button: 0,
        pointerType: "touch",
        clientX,
        clientY,
        pageX: clientX,
        pageY: clientY,
    })
    target.dispatchEvent(event)
}

/**
 * Spread two touches either side of the origin (where JSDOM puts every
 * element's centre) from 100px apart to 200px apart.
 */
async function spread(element: Element) {
    pointer(element, "pointerdown", 1, -50)
    pointer(element, "pointerdown", 2, 50)
    await nextFrame()
    pointer(window, "pointermove", 1, -100)
    pointer(window, "pointermove", 2, 100)
    await nextFrame()
    pointer(window, "pointerup", 1, -100)
    pointer(window, "pointerup", 2, 100)
    await nextFrame()
}

const features = { ...domMax, ...pinchFeatures }

describe("pinch prop", () => {
    test("m component scales with pinchFeatures loaded", async () => {
        const scale = motionValue(1)
        const { container } = render(
            <LazyMotion features={features}>
                <m.div pinch style={{ scale }} />
            </LazyMotion>
        )

        await act(() => spread(container.firstChild as Element))

        expect(scale.get()).toBeCloseTo(2)
        expect((container.firstChild as HTMLElement).style.touchAction).toBe(
            "none"
        )
    })

    test("motion component scales with pinchFeatures loaded", async () => {
        const scale = motionValue(1)
        const { container } = render(
            <LazyMotion features={features}>
                <motion.div pinch style={{ scale }} />
            </LazyMotion>
        )

        await act(() => spread(container.firstChild as Element))

        expect(scale.get()).toBeCloseTo(2)
    })

    test("motion component scales with only pinchFeatures loaded", async () => {
        const scale = motionValue(1)
        const { container } = render(
            <LazyMotion features={pinchFeatures}>
                <motion.div pinch style={{ scale }} />
            </LazyMotion>
        )

        await act(() => spread(container.firstChild as Element))

        expect(scale.get()).toBeCloseTo(2)
    })

    test("m component scales with only pinchFeatures loaded", async () => {
        const scale = motionValue(1)
        const { container } = render(
            <LazyMotion features={pinchFeatures} strict>
                <m.div pinch style={{ scale }} />
            </LazyMotion>
        )

        await act(() => spread(container.firstChild as Element))

        expect(scale.get()).toBeCloseTo(2)
    })

    test("passes options and callbacks", async () => {
        const scale = motionValue(1)
        const onEnd = vi.fn()
        const { container } = render(
            <LazyMotion features={features}>
                <m.div
                    pinch={{ scale: { max: 1.5 }, elastic: 0, onEnd }}
                    style={{ scale }}
                />
            </LazyMotion>
        )

        await act(() => spread(container.firstChild as Element))

        expect(scale.get()).toBeCloseTo(1.5)
        expect(onEnd).toHaveBeenCalledTimes(1)
        expect(onEnd.mock.calls[0][1].scale).toBeCloseTo(2)
    })

    test("calls onStart, onMove and onEnd once per gesture, with info", async () => {
        const onStart = vi.fn()
        const onMove = vi.fn()
        const onEnd = vi.fn()
        const { container } = render(
            <LazyMotion features={features}>
                <m.div pinch={{ onStart, onMove, onEnd }} />
            </LazyMotion>
        )
        const element = container.firstChild as Element

        await act(() => spread(element))

        expect(onStart).toHaveBeenCalledTimes(1)
        expect(onStart.mock.calls[0][0].type).toBe("pointerdown")
        expect(onStart.mock.calls[0][1]).toEqual({
            point: { x: 0, y: 0 },
            offset: { x: 0, y: 0 },
            scale: 1,
            rotate: 0,
        })
        expect(onMove).toHaveBeenCalledTimes(1)
        expect(onMove.mock.calls[0][1].scale).toBeCloseTo(2)
        expect(onEnd).toHaveBeenCalledTimes(1)
        expect(onEnd.mock.calls[0][0].type).toBe("pointerup")

        // A new gesture starts again.
        await act(() => spread(element))

        expect(onStart).toHaveBeenCalledTimes(2)
        expect(onMove).toHaveBeenCalledTimes(2)
        expect(onEnd).toHaveBeenCalledTimes(2)
    })

    test("uses the latest callbacks mid-gesture", async () => {
        const first = vi.fn()
        const second = vi.fn()
        let setOnEnd: (onEnd: () => Mock) => void = () => {}
        const Component = () => {
            const [onEnd, set] = useState(() => first)
            setOnEnd = set
            return <m.div pinch={{ onEnd }} />
        }
        const { container } = render(
            <LazyMotion features={features}>
                <Component />
            </LazyMotion>
        )
        const element = container.firstChild as Element

        pointer(element, "pointerdown", 1, -50)
        pointer(element, "pointerdown", 2, 50)
        act(() => setOnEnd(() => second))
        pointer(window, "pointerup", 1, -50)
        pointer(window, "pointerup", 2, 50)

        expect(first).not.toHaveBeenCalled()
        expect(second).toHaveBeenCalledTimes(1)
    })

    test("uses the latest options", async () => {
        const scale = motionValue(1)
        let setMax: (max: number) => void = () => {}
        const Component = () => {
            const [max, set] = useState(4)
            setMax = set
            return (
                <m.div
                    pinch={{ scale: { max }, elastic: 0 }}
                    style={{ scale }}
                />
            )
        }
        const { container } = render(
            <LazyMotion features={features}>
                <Component />
            </LazyMotion>
        )

        act(() => setMax(1.25))
        await act(() => spread(container.firstChild as Element))

        expect(scale.get()).toBeCloseTo(1.25)
    })

    test("pinch={false} doesn't pinch", async () => {
        const scale = motionValue(1)
        let setPinch: (pinch: boolean) => void = () => {}
        const Component = () => {
            const [pinch, set] = useState(true)
            setPinch = set
            return <m.div pinch={pinch} style={{ scale }} />
        }
        const { container } = render(
            <LazyMotion features={features}>
                <Component />
            </LazyMotion>
        )

        act(() => setPinch(false))
        await act(() => spread(container.firstChild as Element))

        expect(scale.get()).toBe(1)
    })

    test("pinch={false} gives the page its touch gestures back", () => {
        let setPinch: (pinch: boolean) => void = () => {}
        const Component = () => {
            const [pinch, set] = useState(true)
            setPinch = set
            return <m.div pinch={pinch} />
        }
        const { container } = render(
            <LazyMotion features={features}>
                <Component />
            </LazyMotion>
        )
        const element = container.firstChild as HTMLElement

        expect(element.style.touchAction).toBe("none")
        act(() => setPinch(false))
        // JSDOM doesn't know touch-action, so the restored value is unset.
        expect(element.style.touchAction).not.toBe("none")
        act(() => setPinch(true))
        expect(element.style.touchAction).toBe("none")
    })

    test("keeps touch gestures off when drag's axis changes", () => {
        let setAxis: (axis: "x" | "y") => void = () => {}
        const Component = () => {
            const [axis, set] = useState<"x" | "y">("x")
            setAxis = set
            return <m.div pinch drag={axis} />
        }
        const { container } = render(
            <LazyMotion features={features}>
                <Component />
            </LazyMotion>
        )
        const element = container.firstChild as HTMLElement

        expect(element.style.touchAction).toBe("none")
        act(() => setAxis("y"))
        expect(element.style.touchAction).toBe("none")
    })

    test("keeps a touch-action set in style, so a pinchable list can scroll", () => {
        const { container, rerender } = render(
            <LazyMotion features={features}>
                <m.div pinch style={{ touchAction: "pan-y" }} />
            </LazyMotion>
        )
        const element = container.firstChild as HTMLElement

        expect(element.style.touchAction).toBe("pan-y")
        rerender(
            <LazyMotion features={features}>
                <m.div pinch style={{ touchAction: "pan-y", opacity: 0.5 }} />
            </LazyMotion>
        )
        expect(element.style.touchAction).toBe("pan-y")
    })

    test("pinch={false} mid-gesture ends it", async () => {
        const scale = motionValue(1)
        const onEnd = vi.fn()
        let setPinch: (pinch: boolean) => void = () => {}
        const Component = () => {
            const [pinch, set] = useState(true)
            setPinch = set
            return (
                <m.div
                    pinch={pinch && { scale: { max: 1.2 }, onEnd }}
                    style={{ scale }}
                />
            )
        }
        const { container } = render(
            <LazyMotion features={features}>
                <Component />
            </LazyMotion>
        )
        const element = container.firstChild as Element

        pointer(element, "pointerdown", 1, -50)
        pointer(element, "pointerdown", 2, 50)
        await act(() => nextFrame())
        act(() => setPinch(false))
        pointer(window, "pointermove", 1, -100)
        pointer(window, "pointermove", 2, 100)
        await act(() => nextFrame())

        expect(scale.get()).toBe(1)
        expect(onEnd).toHaveBeenCalledTimes(1)

        pointer(window, "pointerup", 1, -100)
        pointer(window, "pointerup", 2, 100)
    })

    test("removes listeners on unmount", async () => {
        const onStart = vi.fn()
        const { container, rerender } = render(
            <LazyMotion features={features}>
                <m.div pinch={{ onStart }} />
            </LazyMotion>
        )
        const element = container.firstChild as Element

        rerender(<LazyMotion features={features}>{null}</LazyMotion>)
        await act(() => spread(element))

        expect(onStart).not.toHaveBeenCalled()
    })

    test("isn't forwarded to the DOM", () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {})
        const { container } = render(
            <>
                <motion.div pinch />
                <motion.div pinch={{ scale: { max: 2 } }} />
            </>
        )
        const [a, b] = Array.from(container.children)
        expect(a.hasAttribute("pinch")).toBe(false)
        expect(b.hasAttribute("pinch")).toBe(false)
        expect(error).not.toHaveBeenCalled()
        error.mockRestore()
    })
})

describe("whilePinch", () => {
    async function pinchOpen(element: Element) {
        pointer(element, "pointerdown", 1, -50)
        pointer(element, "pointerdown", 2, 50)
        await nextFrame()
        pointer(window, "pointermove", 1, -100)
        pointer(window, "pointermove", 2, 100)
        await nextFrame()
        await nextFrame()
    }

    async function release() {
        pointer(window, "pointerup", 1, -100)
        pointer(window, "pointerup", 2, 100)
        await nextFrame()
        await nextFrame()
    }

    test("animates while pinching and back on release", async () => {
        const opacity = motionValue(1)
        const { container } = render(
            <LazyMotion features={features}>
                <m.div
                    pinch
                    whilePinch={{ opacity: 0.5 }}
                    transition={{ duration: 0 }}
                    style={{ opacity }}
                />
            </LazyMotion>
        )
        const element = container.firstChild as Element

        await act(() => pinchOpen(element))
        expect(opacity.get()).toBe(0.5)

        await act(() => release())
        expect(opacity.get()).toBe(1)
    })

    test("variant labels propagate to children", async () => {
        const opacity = motionValue(1)
        const variants = { pinching: { opacity: 0.5 } }
        const { container } = render(
            <LazyMotion features={features}>
                <m.div pinch whilePinch="pinching">
                    <m.div
                        variants={variants}
                        transition={{ duration: 0 }}
                        style={{ opacity }}
                    />
                </m.div>
            </LazyMotion>
        )
        const element = container.firstChild as Element

        await act(() => pinchOpen(element))
        expect(opacity.get()).toBe(0.5)

        await act(() => release())
        expect(opacity.get()).toBe(1)
    })

    test("pinch={false} mid-gesture ends whilePinch", async () => {
        const opacity = motionValue(1)
        const Component = ({ pinch }: { pinch: boolean }) => (
            <LazyMotion features={features}>
                <m.div
                    pinch={pinch}
                    whilePinch={{ opacity: 0.5 }}
                    transition={{ duration: 0 }}
                    style={{ opacity }}
                />
            </LazyMotion>
        )
        const { container, rerender } = render(<Component pinch />)
        const element = container.firstChild as Element

        await act(() => pinchOpen(element))
        expect(opacity.get()).toBe(0.5)

        rerender(<Component pinch={false} />)
        await act(async () => {
            await nextFrame()
            await nextFrame()
        })
        expect(opacity.get()).toBe(1)

        await act(() => release())
    })

    test("isn't forwarded to the DOM", () => {
        const { container } = render(
            <LazyMotion features={features}>
                <m.div pinch whilePinch={{ opacity: 0.5 }} />
            </LazyMotion>
        )
        expect(
            (container.firstChild as Element).hasAttribute("whilePinch")
        ).toBe(false)
    })
})

describe("pinch limits", () => {
    test("scale resists past max and springs back on release", async () => {
        const scale = motionValue(1)
        const { container } = render(
            <LazyMotion features={features}>
                <m.div
                    pinch={{ scale: { max: 1.5 }, rotate: false }}
                    style={{ scale }}
                />
            </LazyMotion>
        )
        const element = container.firstChild as Element

        await act(async () => {
            pointer(element, "pointerdown", 1, -50)
            pointer(element, "pointerdown", 2, 50)
            await nextFrame()
            pointer(window, "pointermove", 1, -100)
            pointer(window, "pointermove", 2, 100)
            await nextFrame()
        })
        expect(scale.get()).toBeCloseTo(1.5 + 0.5 * 0.35)

        await act(async () => {
            pointer(window, "pointerup", 1, -100)
            pointer(window, "pointerup", 2, 100)
            await new Promise((resolve) => setTimeout(resolve, 1500))
        })
        expect(scale.get()).toBeCloseTo(1.5, 3)
    })
})
