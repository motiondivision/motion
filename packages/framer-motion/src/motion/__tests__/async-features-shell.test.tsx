import { visualElementStore } from "motion-dom"
import { act } from "react"
import { AnimatePresence } from "../../components/AnimatePresence"
import { render } from "../../jest.setup"
import { featureLoaders } from "../../render/components/motion-async/loaders"
import { motion as asyncMotion } from "../../render/components/motion-async/proxy"

const settle = async () => {
    for (let i = 0; i < 5; i++) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0))
        })
    }
}

const projectionOf = (element: Element) =>
    visualElementStore.get(element)!.projection

/**
 * A component that fetches the layout feature mounts a shell of
 * MeasureLayout from its first render. The shell has no code of its own
 * to drive a projection node: it runs the methods that arrive with the
 * feature.
 *
 * Tests run in order and share the loaders, as an app's components do.
 */
describe("MeasureLayout of a component that fetches the layout feature", () => {
    const { load } = featureLoaders.layout
    let arrive: VoidFunction

    beforeAll(() => {
        /**
         * Hold the component's own fetch until a test lets it arrive.
         */
        featureLoaders.layout.load = () =>
            new Promise((resolve) => {
                arrive = () => load().then(resolve)
            })
    })

    afterAll(() => {
        featureLoaders.layout.load = load
    })

    test("lets a component exit while the feature hasn't arrived", async () => {
        const Component = ({ isVisible }: { isVisible: boolean }) => (
            <AnimatePresence>
                {isVisible && <asyncMotion.div id="exits" layout />}
            </AnimatePresence>
        )
        const { container, rerender } = render(<Component isVisible />)
        await settle()

        expect(container.querySelector("#exits")).toBeTruthy()
        expect(featureLoaders.layout.isLoaded).toBeFalsy()

        rerender(<Component isVisible={false} />)
        await settle()

        expect(container.querySelector("#exits")).toBeNull()
    })

    test("lets a component with only drag exit", async () => {
        const Component = ({ isVisible }: { isVisible: boolean }) => (
            <AnimatePresence>
                {isVisible && <asyncMotion.div id="drags" drag />}
            </AnimatePresence>
        )
        const { container, rerender } = render(<Component isVisible />)
        await settle()

        /**
         * Its node only measures, so there's no layout animation to wait
         * for.
         */
        expect(projectionOf(container.querySelector("#drags")!)).toBeTruthy()

        rerender(<Component isVisible={false} />)
        await settle()

        expect(container.querySelector("#drags")).toBeNull()
    })

    test("drives a node made after it mounted, without a render", async () => {
        const { container, rerender } = render(
            <asyncMotion.div id="waits" layout />
        )
        await settle()
        const element = container.querySelector("#waits")!

        expect(projectionOf(element)).toBeUndefined()

        await act(async () => arrive())
        await settle()

        const projection = projectionOf(element)
        expect(projection.instance === element).toBe(true)

        /**
         * The methods that arrived set the node up as a MeasureLayout
         * that mounts with the feature does.
         */
        expect(projection.options.layout).toBe(true)
        expect(typeof projection.options.onExitComplete).toBe("function")

        const willUpdate = jest.spyOn(projection, "willUpdate")
        const didUpdate = jest.spyOn(projection.root, "didUpdate")

        rerender(<asyncMotion.div id="waits" layout="position" />)

        expect(willUpdate).toHaveBeenCalledTimes(1)
        expect(didUpdate).toHaveBeenCalledTimes(1)
        expect(projection.options.layout).toBe("position")
        expect(projectionOf(element) === projection).toBe(true)
    })

    test("unmounts as the feature's MeasureLayout does", async () => {
        const { container, unmount } = render(
            <asyncMotion.div id="leaves" layout />
        )
        await settle()

        const projection = projectionOf(container.querySelector("#leaves")!)
        const check = jest.spyOn(projection, "scheduleCheckAfterUnmount")

        unmount()

        expect(check).toHaveBeenCalledTimes(1)
    })
})
