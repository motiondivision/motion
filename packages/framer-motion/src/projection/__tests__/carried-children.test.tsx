import { visualElementStore } from "motion-dom"
import { act, useState } from "react"
import { stepFrames, withManualFrames } from "../../gestures/__tests__/utils"
import { render } from "../../jest.setup"
import { motion } from "../../render/components/motion"

/**
 * A projection frame only works on the elements it changes: not on children
 * that a moving parent carries, nor on layout elements at rest.
 *
 * JSDOM has no layout, so getBoundingClientRect is mocked from data
 * attributes.
 */
const frames = (count: number) => stepFrames((count * 1000) / 60)

const transition = {
    type: "tween" as const,
    ease: "linear" as const,
    duration: 1,
}

let toggle: VoidFunction

function Card({ width = 100, grandchild = 20 }) {
    const [moved, setMoved] = useState(false)
    toggle = () => setMoved((value) => !value)
    const left = moved ? 200 : 0
    const layout = { layout: true, transition }
    return (
        <>
            <motion.div
                {...layout}
                id="parent"
                data-left={left}
                data-width={moved ? width : 100}
            >
                <motion.div
                    {...layout}
                    id="child"
                    data-left={left + 10}
                    data-width={50}
                    style={{ borderRadius: 10 }}
                >
                    <motion.div
                        {...layout}
                        id="grandchild"
                        data-left={left + (moved ? grandchild : 20)}
                        data-width={10}
                    />
                </motion.div>
            </motion.div>
            <motion.div
                {...layout}
                layoutDependency={0}
                id="idle"
                data-left={0}
                data-width={100}
            />
        </>
    )
}

const get = (id: string) => document.getElementById(id)!
const projection = (id: string) => visualElementStore.get(get(id))!.projection!

function countRenders(id: string) {
    return jest.spyOn(projection(id), "applyProjectionStyles")
}

describe("work in a projection frame", () => {
    withManualFrames()

    beforeEach(() => {
        jest.spyOn(
            HTMLElement.prototype,
            "getBoundingClientRect"
        ).mockImplementation(function (this: HTMLElement) {
            const left = Number(this.dataset.left || 0)
            const width = Number(this.dataset.width || 0)
            return {
                x: left,
                y: 0,
                top: 0,
                left,
                width,
                height: 100,
                right: left + width,
                bottom: 100,
                toJSON() {},
            } as DOMRect
        })
    })

    afterEach(() => jest.restoreAllMocks())

    async function start(props = {}) {
        render(<Card {...props} />)
        await frames(2)
        await act(async () => toggle())
        await frames(3)
    }

    test("children that a moving parent carries aren't calculated or rendered", async () => {
        await start()
        const parent = countRenders("parent")
        const child = countRenders("child")
        const grandchild = countRenders("grandchild")
        await frames(10)

        expect(parent.mock.calls.length).toBeGreaterThanOrEqual(10)
        expect(child).not.toBeCalled()
        expect(grandchild).not.toBeCalled()
        expect(get("parent").style.transform).toContain("translate")
        expect(get("child").style.transform).toBe("none")
    })

    test("children of a resizing parent are corrected every frame", async () => {
        await start({ width: 200 })
        const child = countRenders("child")
        await frames(10)

        expect(child.mock.calls.length).toBeGreaterThanOrEqual(10)
        const { x } = projection("child").projectionDelta!
        const parent = projection("parent").projectionDelta!
        expect(x.scale * parent.x.scale).toBeCloseTo(1)
    })

    test("an element that moves inside a carried child ends up in the right place", async () => {
        await start({ grandchild: 40 })
        const { target } = projection("grandchild")
        await frames(10)

        const parent = projection("parent").target!
        const progress = 1 - (200 - parent.x.min) / 200
        expect(progress).toBeGreaterThan(0.1)
        expect(target!.x.min).toBeCloseTo(parent.x.min + 20 + 20 * progress)
        expect(get("grandchild").style.transform).toContain(
            `translate(${
                projection("grandchild").projectionDelta!.x.translate
            }px, 0px)`
        )
    })

    test("a layout element at rest is left out of projection frames", async () => {
        await start()
        const resolve = jest.spyOn(projection("idle"), "resolveTargetDelta")
        const calc = jest.spyOn(projection("idle"), "calcProjection")
        await frames(10)

        expect(resolve).not.toBeCalled()
        expect(calc).not.toBeCalled()
    })
})
