import { DynamicOption, stagger } from "motion-dom"
import { motion } from "../../render/components/motion"
import { render } from "../../jest.setup"
import { nextFrame } from "../../gestures/__tests__/utils"
import { animate } from "../animate"
import { animateMini } from "../animators/waapi/animate-style"
import { setupWaapi } from "../animators/waapi/__tests__/setup"
import { createAnimationsFromSequence } from "../sequence/create"

/**
 * A dynamic delay, like stagger(), gets the animated elements as well as
 * its index and their total, so it can read their layout.
 */
describe("dynamic delay targets", () => {
    const elements = () => [
        document.createElement("div"),
        document.createElement("div"),
        document.createElement("div"),
    ]

    const spy = () =>
        jest.fn<number, Parameters<DynamicOption<number>>>(() => 0)

    test("animate() passes its elements", () => {
        const targets = elements()
        const delay = spy()
        animate(targets, { opacity: 0 }, { delay, duration: 0.1 }).stop()

        expect(delay.mock.calls).toEqual(targets.map((_, i) => [i, 3, targets]))
    })

    test("animate() from motion/mini passes its elements", () => {
        setupWaapi()
        const targets = elements()
        const delay = spy()
        animateMini(targets, { opacity: 0 }, { delay, duration: 0.1 }).stop()

        expect(delay.mock.calls).toEqual(targets.map((_, i) => [i, 3, targets]))
    })

    test("A sequence passes each segment's elements", () => {
        const targets = elements()
        const delay = spy()
        createAnimationsFromSequence([[targets, { x: 1 }, { delay }]])

        expect(delay.mock.calls).toEqual(targets.map((_, i) => [i, 3, targets]))
    })

    test("delayChildren passes the children's elements in order", async () => {
        const delayChildren = spy()
        const List = ({ label }: { label: string }) => (
            <motion.ul
                animate={label}
                variants={{
                    a: { transition: { delayChildren } },
                    b: { transition: { delayChildren } },
                }}
            >
                {[0, 1, 2].map((i) => (
                    <motion.li
                        key={i}
                        variants={{ a: { opacity: 0 }, b: { opacity: 1 } }}
                    />
                ))}
            </motion.ul>
        )
        const { container, rerender } = render(<List label="a" />)
        await nextFrame()
        delayChildren.mockClear()
        rerender(<List label="b" />)
        await nextFrame()

        const items = Array.from(container.querySelectorAll("li"))
        expect(delayChildren.mock.calls).toEqual(
            items.map((_, i) => [i, 3, items])
        )
    })

    test("stagger() with grid: auto measures the children once", async () => {
        const measure = jest.spyOn(
            HTMLElement.prototype,
            "getBoundingClientRect"
        )
        const delayChildren = stagger(0.1, { grid: "auto" })
        const List = ({ label }: { label: string }) => (
            <motion.ul
                animate={label}
                variants={{
                    a: { transition: { delayChildren } },
                    b: { transition: { delayChildren } },
                }}
            >
                {[0, 1, 2, 3].map((i) => (
                    <motion.li
                        key={i}
                        variants={{ a: { opacity: 0 }, b: { opacity: 1 } }}
                    />
                ))}
            </motion.ul>
        )
        const { rerender } = render(<List label="a" />)
        await nextFrame()
        measure.mockClear()
        rerender(<List label="b" />)
        await nextFrame()

        expect(measure).toHaveBeenCalledTimes(4)
        measure.mockRestore()
    })
})
