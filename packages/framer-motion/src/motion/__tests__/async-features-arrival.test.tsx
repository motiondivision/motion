import { visualElementStore } from "motion-dom"
import { act, Suspense } from "react"
import { LazyMotion } from "../../components/LazyMotion"
import { SwitchLayoutGroupContext } from "../../context/SwitchLayoutGroupContext"
import {
    drag as startDrag,
    MockDrag,
} from "../../gestures/drag/__tests__/utils"
import { render } from "../../jest.setup"
import { m } from "../../render/components/m/proxy"
import { featureLoaders } from "../../render/components/motion-async/loaders"
import { motion } from "../../render/components/motion-async/proxy"
import { domAnimation } from "../../render/dom/features-animation"
import { getInitializedFeatureDefinitions } from "../features/definitions"
import { drag as dragFeatures } from "../features/drag"
import { layout } from "../features/layout"
import { loadFeatures } from "../features/load-features"

const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Start with nothing loaded, and loaders that resolve when the test lets
 * the features arrive.
 */
function hold() {
    let arrive!: VoidFunction
    const held = new Promise<void>((resolve) => (arrive = resolve))
    const definitions = getInitializedFeatureDefinitions() as any
    for (const key of ["layout", "drag", "pan"]) {
        definitions[key] = { isEnabled: definitions[key].isEnabled }
    }
    for (const name of ["layout", "drag"]) {
        featureLoaders[name].isLoaded = false
        featureLoaders[name].promise = undefined
    }
    featureLoaders.layout.load = () => held.then(() => layout)
    featureLoaders.drag.load = () => held.then(() => dragFeatures)

    return () =>
        act(async () => {
            arrive()
            await wait()
        })
}

const visualElementOf = (container: Element, id: string) =>
    visualElementStore.get(container.querySelector("#" + id)!)!

const transformOf = (container: Element, id: string) =>
    (container.querySelector("#" + id) as HTMLElement).style.transform

describe("async features that arrive before a component's effects", () => {
    test("drag mounts when its code arrives during the render that mounts the element", async () => {
        hold()

        /**
         * Features can arrive from elsewhere while a tree renders, like a
         * component that bundles them and is first made further down.
         */
        const Arrives = () => {
            loadFeatures(dragFeatures)
            return null
        }

        const { container } = render(
            <MockDrag>
                <motion.div id="drag" drag />
                <Arrives />
            </MockDrag>
        )
        await act(async () => {
            await wait()
        })

        const visualElement = visualElementOf(container, "drag")
        expect(visualElement.projection).toBeFalsy()
        expect(visualElement.features.drag).toBeTruthy()

        const pointer = await startDrag(container.querySelector("#drag")).to(
            1,
            1
        )
        await pointer.to(50, 50)
        pointer.end()

        expect(transformOf(container, "drag")).toBe(
            "translateX(50px) translateY(50px)"
        )
    })
})

describe("async features and hidden elements", () => {
    test("an element is draggable after its code arrived while Suspense hid it", async () => {
        const arrive = hold()

        let show!: VoidFunction
        const shown = new Promise<void>((resolve) => (show = resolve))
        let isShown = false
        shown.then(() => (isShown = true))
        const Suspends = ({ suspend }: { suspend: boolean }) => {
            if (suspend && !isShown) throw shown
            return null
        }

        const Component = ({ suspend = false }) => (
            <MockDrag>
                <Suspense fallback={<div id="fallback" />}>
                    <motion.div id="drag" drag />
                    <Suspends suspend={suspend} />
                </Suspense>
            </MockDrag>
        )

        const { container, rerender } = render(<Component />)
        rerender(<Component suspend />)
        expect(container.querySelector("#fallback")).toBeTruthy()

        await arrive()
        await act(async () => {
            show()
            await wait()
        })
        expect(container.querySelector("#fallback")).toBeNull()

        const pointer = await startDrag(container.querySelector("#drag")).to(
            1,
            1
        )
        await pointer.to(50, 50)
        pointer.end()

        expect(transformOf(container, "drag")).toBe(
            "translateX(50px) translateY(50px)"
        )
    })
})

describe("async features and unmounted elements", () => {
    test("an element that unmounted before the code arrived isn't given a node", async () => {
        const arrive = hold()

        const Component = ({ isVisible = false }) => (
            <motion.div id="parent">
                {isVisible && <motion.div id="leaves" layout drag />}
            </motion.div>
        )
        const { container, rerender } = render(<Component isVisible />)
        const leaves = visualElementOf(container, "leaves")
        rerender(<Component />)
        await arrive()

        expect(leaves.projection).toBeUndefined()
        expect(leaves.features.drag?.isMounted).toBeFalsy()
        expect(visualElementOf(container, "parent").projection).toBeTruthy()
    })
})

describe("async features and SwitchLayoutGroupContext", () => {
    test("nodes made when the code arrives are promoted as the group says", async () => {
        const arrive = hold()
        const group = { transition: { duration: 2 } }

        const { container } = render(
            <LazyMotion features={domAnimation}>
                <SwitchLayoutGroupContext.Provider value={group}>
                    <m.div id="lazy">
                        <motion.div id="fetches" layoutId="a" />
                    </m.div>
                </SwitchLayoutGroupContext.Provider>
            </LazyMotion>
        )
        await arrive()

        for (const id of ["lazy", "fetches"]) {
            expect(
                visualElementOf(container, id).projection.options
                    .initialPromotionConfig
            ).toBe(group)
        }
    })
})

describe("async features and components that don't fetch them", () => {
    test("an m component between two motion components joins the tree between them", async () => {
        const arrive = hold()

        const { container } = render(
            <LazyMotion features={domAnimation}>
                <motion.div id="a" layout>
                    <m.div id="b">
                        <motion.div id="c" layout />
                    </m.div>
                </motion.div>
            </LazyMotion>
        )
        await arrive()

        const a = visualElementOf(container, "a").projection
        const b = visualElementOf(container, "b").projection
        const c = visualElementOf(container, "c").projection

        expect(a).toBeTruthy()
        expect(b.parent === a).toBe(true)
        expect(c.parent === b).toBe(true)
        expect(b.instance === container.querySelector("#b")).toBe(true)
    })

    test("a component that stopped using layout before the code arrived isn't set up for it", async () => {
        const arrive = hold()

        const Component = ({ hasLayout = false }) => (
            <motion.div id="box" layout={hasLayout} />
        )
        const { container, rerender } = render(<Component hasLayout />)
        rerender(<Component />)
        await arrive()

        expect(
            visualElementOf(container, "box").projection.hasListeners(
                "animationComplete"
            )
        ).toBe(false)
    })
})
