import "../ported/helpers/preload-features"
import { act } from "@testing-library/react"
import { useRef } from "react"
import { frame, motion, MotionConfig, useScroll } from "motion/react"
import { vi } from "vitest"
import {
    PointerEventFake,
    pointerDown,
    render,
} from "../ported/helpers/jest-setup"

const nextFrame = () =>
    act(() => new Promise<void>((r) => frame.postRender(() => r())))

const warned = (spy: any, text: string) =>
    spy.mock.calls.some((c: any[]) => String(c[0]).includes(text))

/**
 * Dev warnings Motion 15 gives (as warnings here: nothing throws).
 */
describe("dev warnings, as in Motion 15", () => {
    let warn: any
    beforeEach(() => {
        warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    })
    afterEach(() => warn.mockRestore())

    test("dragConstraints ref that isn't attached", async () => {
        const pos = { x: 0, y: 0 }
        const Component = () => {
            const ref = useRef(null)
            return (
                <MotionConfig transformPagePoint={() => pos}>
                    <motion.div drag dragConstraints={ref} />
                </MotionConfig>
            )
        }
        const { container } = render(<Component />)
        pointerDown(container.firstChild as Element)
        pos.x = 50
        act(() => {
            window.dispatchEvent(
                new PointerEventFake("pointermove", { isPrimary: true })
            )
        })
        await nextFrame()
        await nextFrame()
        expect(
            warned(
                warn,
                "If `dragConstraints` is set as a React ref, that ref must be passed to another component's `ref` prop."
            )
        ).toBe(true)
    })

    test("useScroll target and container refs that aren't attached", async () => {
        const Component = () => {
            const target = useRef(null)
            const container = useRef(null)
            useScroll({ target, container })
            return null
        }
        render(<Component />)
        await nextFrame()
        await nextFrame()
        await nextFrame()
        expect(warned(warn, "Container ref is defined but not hydrated")).toBe(
            true
        )
        expect(warned(warn, "Target ref is defined but not hydrated")).toBe(
            true
        )
    })

    test("useScroll container with a static position", async () => {
        const Component = () => {
            const target = useRef(null)
            const container = useRef(null)
            useScroll({ target, container })
            return (
                <div ref={container} style={{ position: "static" }}>
                    <div ref={target} />
                </div>
            )
        }
        render(<Component />)
        await nextFrame()
        expect(
            warned(
                warn,
                "Please ensure that the container has a non-static position, like 'relative', 'fixed', or 'absolute' to ensure scroll offset is calculated correctly."
            )
        ).toBe(true)
    })
})
