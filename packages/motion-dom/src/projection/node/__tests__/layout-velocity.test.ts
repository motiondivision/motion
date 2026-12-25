import { Box, MotionGlobalConfig } from "motion-utils"
import { supportPlayback } from "../../../animation/playback"
import { spring } from "../../../animation/generators/spring"
import { frameData } from "../../../frameloop"
import { processFrame } from "../../../frameloop/process-frame"
import { createTestNode, TestRootNode } from "./TestProjectionNode"

/**
 * A layout spring starts at the velocity the element had when it was
 * measured. JSDOM has no layout, so each node measures where it's drawn
 * before a change and its new layout after it.
 */
const frameLength = 10
const start = { stiffness: 400, damping: 30 }
const physics = { type: "spring", ...start }

const makeBox = (
    left: number,
    top: number,
    width: number,
    height: number
): Box => ({
    x: { min: left, max: left + width },
    y: { min: top, max: top + height },
})

const copyBox = ({ x, y }: Box): Box => ({ x: { ...x }, y: { ...y } })

const toEdges = ({ x, y }: Box) => [x.min, x.max, y.min, y.max]

const expectClose = (actual: number[], expected: number[], maxError: number) =>
    actual.forEach((value, i) =>
        expect(Math.abs(value - expected[i])).toBeLessThan(maxError)
    )

function createScene() {
    const root = new TestRootNode() as any
    root.mount({})
    const nodes: any[] = []
    let isSnapshot = false

    return {
        add(layout: Box, transition: any, options: any = {}) {
            const { parent = root, velocity = {}, ...rest } = options
            const node: any = createTestNode(parent)
            node.box = layout
            /** Where it's drawn. */
            node.drawn = () =>
                node.currentAnimation && node.target ? node.target : node.box
            node.transition = transition
            node.setOptions({
                layout: true,
                ...rest,
                visualElement: {
                    current: {},
                    props: {},
                    latestValues: {},
                    getProps: () => ({}),
                    getDefaultTransition: () => node.transition,
                    getValue: (key: string) => ({
                        getVelocity: () => velocity[key],
                    }),
                    measureViewportBox: () =>
                        copyBox(isSnapshot ? node.drawn() : node.box),
                    notify: () => {},
                    scheduleRender: () => {},
                    requestFlush: () => {},
                },
            })
            node.mount({})
            nodes.push(node)
            return node
        },
        async change(update: VoidFunction) {
            isSnapshot = true
            nodes.forEach((node) => node.willUpdate())
            isSnapshot = false
            update()
            root.didUpdate()
            await flush()
        },
    }
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve))

async function step(frames = 1) {
    for (let i = 0; i < frames; i++) {
        processFrame(frameData.timestamp + frameLength)
        await Promise.resolve()
    }
}

describe("layout velocity", () => {
    beforeEach(() => {
        MotionGlobalConfig.useManualTiming = true
    })
    afterEach(() => {
        MotionGlobalConfig.useManualTiming = false
    })

    test("each edge of a thrown element moves like a spring of its own", async () => {
        const scene = createScene()
        const velocity = { x: 1500, y: 400 }
        scene.add(makeBox(300, 100, 100, 100), physics, {
            layoutId: "card",
            velocity,
        })

        let detail: any
        await scene.change(() => {
            detail = scene.add(makeBox(50, 400, 250, 180), physics, {
                layoutId: "card",
            })
        })

        const layout = toEdges(detail.box)
        const springs = [300, 400, 100, 200].map((from, i) =>
            spring({
                ...start,
                keyframes: [from - layout[i], 0],
                velocity: i < 2 ? velocity.x : velocity.y,
            })
        )

        await step()
        for (let t = frameLength; t < 1000; t += frameLength) {
            expectClose(
                toEdges(detail.drawn()),
                springs.map(({ next }, i) => layout[i] + next(t).value),
                0.6
            )
            // The throw moves both edges, so the size only travels
            // between the two elements' sizes.
            const { x } = detail.drawn()
            expect(x.max - x.min).toBeGreaterThan(99)
            await step()
        }
        expect(detail.currentAnimation).toBeUndefined()
        expect(toEdges(detail.drawn())).toEqual(layout)
    })

    test("a spring that's interrupted again and again keeps its velocity", async () => {
        const scene = createScene()
        // Stiff, so its speed changes a lot within a frame.
        const stiff = { stiffness: 5000, damping: 60 }
        const layouts = [makeBox(100, 0, 400, 100), makeBox(100, 0, 700, 100)]
        const node = scene.add(layouts[0], { type: "spring", ...stiff })
        const right = () => node.drawn().x.max
        const t = 3 * frameLength
        let velocity = 0

        for (let i = 1; i < 6; i++) {
            const expected = spring({
                ...stiff,
                keyframes: [right(), layouts[i % 2].x.max],
                velocity,
            })
            await scene.change(() => (node.box = layouts[i % 2]))
            await step(2)
            await step()

            expectClose([right()], [expected.next(t).value], 1)
            // Only the right edge ever moves.
            expect(node.drawn().x.min).toBeCloseTo(100)

            velocity = expected.velocity!(t)
        }
    })

    test.each([
        ["spring", physics],
        ["tween", { duration: 0.4 }],
    ])(
        "a child keeps in step with its parent when a %s is interrupted by a spring",
        async (_name, first) => {
            const scene = createScene()
            const parent = scene.add(makeBox(0, 0, 300, 300), first)
            const child = scene.add(makeBox(20, 20, 40, 40), first, { parent })

            await scene.change(() => {
                parent.box = makeBox(200, 0, 600, 600)
                child.box = makeBox(420, 20, 80, 40)
            })
            await step(15)
            await scene.change(() => {
                parent.box = makeBox(0, 0, 300, 300)
                child.box = makeBox(20, 20, 40, 40)
                parent.transition = child.transition = physics
            })

            /**
             * From small to big, the parent's left edge moves 200px and the
             * child's 200px inside it, so they're always the same.
             */
            for (let i = 0; i < 60; i++) {
                const { min } = parent.drawn().x
                expectClose([child.drawn().x.min - min - 20], [min], 1.5)
                await step()
            }
        }
    )

    test("a child holds its place when its parent starts to move during its animation", async () => {
        const scene = createScene()
        const parent = scene.add(makeBox(0, 0, 400, 300), physics)
        const child = scene.add(makeBox(20, 20, 100, 100), physics, { parent })
        const expectHeld = async (frames: number) => {
            for (let i = 0; i < frames; i++) {
                await step()
                expectClose([child.drawn().x.min], [20], 0.1)
            }
        }

        await scene.change(() => (child.box = makeBox(20, 60, 100, 100)))
        await expectHeld(4)

        // The parent starts from rest, and its child is mid-spring.
        await scene.change(() => {
            parent.box = makeBox(400, 0, 400, 300)
            child.box = makeBox(20, 100, 100, 100)
        })
        await expectHeld(4)

        await scene.change(() => {
            parent.box = makeBox(0, 0, 400, 300)
            child.box = makeBox(20, 20, 100, 100)
        })
        await expectHeld(60)
    })

    test.each([0.5, 2])(
        "a spring playing at speed %s hands on the speed it's seen to move at",
        async (speed) => {
            supportPlayback()
            const scene = createScene()
            const node = scene.add(makeBox(0, 0, 100, 100), physics)
            const left = () => node.drawn().x.min

            await scene.change(() => (node.box = makeBox(400, 0, 100, 100)))
            await step()
            node.currentAnimation.speed = speed
            await step(6)
            const t = (1 + 6 * speed) * frameLength
            const first = spring({ ...start, keyframes: [0, 400] })
            const from = left()
            expectClose([from], [first.next(t).value], 1)

            await scene.change(() => (node.box = makeBox(0, 0, 100, 100)))
            const second = spring({
                ...start,
                keyframes: [from, 0],
                velocity: first.velocity!(t) * speed,
            })
            await step(5)
            expectClose([left()], [second.next(5 * frameLength).value], 2)
        }
    )
})
