import { frameData, processFrame, visualElementStore } from "motion-dom"
import { act, useState } from "react"
import { stepFrames, withManualFrames } from "../../gestures/__tests__/utils"
import { render } from "../../jest.setup"
import { motion } from "../../render/components/motion"

/**
 * A projection frame doesn't work on children that a moving parent carries.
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

function Card({ width = 100, grandchild = 20, shared = false, originX = 0.5 }) {
    const [moved, setMoved] = useState(false)
    toggle = () => setMoved((value) => !value)
    const left = moved ? 200 : 0
    const layout = { layout: true, transition }
    const parent = (
        <motion.div
            {...layout}
            layoutId={shared ? "shared" : undefined}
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
                initial={false}
                animate={{ originX: moved ? originX : 0.5 }}
            >
                <motion.div
                    {...layout}
                    id="grandchild"
                    data-left={left + (moved ? grandchild : 20)}
                    data-width={10}
                />
            </motion.div>
        </motion.div>
    )

    return shared ? (
        <>
            <motion.div
                {...layout}
                id="outer"
                data-left={left}
                data-width={100}
            >
                {parent}
            </motion.div>
            {moved && (
                <motion.div
                    {...layout}
                    layoutId="shared"
                    data-left={400}
                    data-width={100}
                />
            )}
        </>
    ) : (
        parent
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
        const { layoutCorrected } = projection("child")
        layoutCorrected!.x.min = -1
        await frames(10)

        expect(parent.mock.calls.length).toBeGreaterThanOrEqual(10)
        expect(child).not.toBeCalled()
        expect(grandchild).not.toBeCalled()
        expect(layoutCorrected!.x.min).toBe(-1)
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

    test("carried children have the right target once the parent stops", async () => {
        await start()
        await frames(70)

        expect(projection("parent").target!.x.min).toBeCloseTo(200)
        expect(projection("child").target!.x.min).toBeCloseTo(210)
    })

    test("children of a parent that's drawn in another element's place are corrected every frame", async () => {
        await start({ shared: true })
        const child = countRenders("child")
        await frames(10)

        expect(child.mock.calls.length).toBeGreaterThanOrEqual(10)
        const [outer, parent, offset] = ["outer", "parent", "child"].map(
            (id) => projection(id).projectionDelta!.x.translate
        )
        expect(parent).toBeGreaterThan(10)
        expect(210 + outer + parent + offset).toBeCloseTo(
            projection("child").target!.x.min
        )
    })

    test("a carried child whose origin animates keeps it up to date", async () => {
        await start({ originX: 1 })
        await frames(5)
        const { latestValues } = projection("child")
        expect(latestValues.originX).toBeGreaterThan(0.55)
        expect(
            parseFloat(get("child").style.transformOrigin) / 100
        ).toBeCloseTo(latestValues.originX as number)
    })

    test("a carried child gets a new target when a drag starts", async () => {
        await start({ grandchild: 40 })
        // As VisualElementDragControls does when a drag starts
        projection("child").target = undefined
        await frames(10)

        const child = projection("child").target!
        const parent = projection("parent").target!
        expect(child.x.min).toBeCloseTo(parent.x.min + 10)
        const { target } = projection("grandchild")
        const progress = parent.x.min / 200
        expect(target!.x.min).toBeCloseTo(parent.x.min + 20 + 20 * progress)
    })

    test("a carried child is in the right place when two updates share a timestamp", async () => {
        function Group() {
            const [moved, setMoved] = useState(false)
            toggle = () => setMoved(true)
            return (
                <motion.div
                    layout
                    transition={{ duration: 0 }}
                    data-left={moved ? 200 : 0}
                    data-width={300}
                >
                    <motion.div
                        layout
                        transition={transition}
                        id="parent"
                        data-left={moved ? 300 : 0}
                        data-width={100}
                    >
                        {moved && (
                            <motion.div
                                layout
                                id="child"
                                data-left={310}
                                data-width={50}
                            />
                        )}
                    </motion.div>
                </motion.div>
            )
        }

        render(<Group />)
        await frames(2)
        await act(async () => toggle())
        await act(async () => processFrame(frameData.timestamp))
        await frames(10)

        expect(get("child").style.transform).toBe("none")
        expect(projection("child").projectionDelta!.x.translate).toBeCloseTo(0)
    })
})
