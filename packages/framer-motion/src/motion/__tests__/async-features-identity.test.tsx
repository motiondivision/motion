import { visualElementStore } from "motion-dom"
import { act, useState } from "react"
import { LazyMotion } from "../../components/LazyMotion"
import { render } from "../../jest.setup"
import { m } from "../../render/components/m/proxy"
import { motion as fetching } from "../../render/components/motion-async/proxy"
import { motion as bundled } from "../../render/components/motion/proxy"
import { domMax } from "../../render/dom/features-max"

const settle = async () => {
    for (let i = 0; i < 5; i++) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0))
        })
    }
}

const projectionOf = (container: Element, id: string) =>
    visualElementStore.get(container.querySelector("#" + id)!)!.projection!

/**
 * Features are shared by every component on the page. Components that
 * fetch layout code load a MeasureLayout of their own for all of them,
 * the first time each tag is used. A mounted component given another
 * MeasureLayout would mount it in place of the first, and a mount takes
 * no snapshot of the layout before it changes.
 */
describe("a mounted layout component, when a component that fetches features is first used", () => {
    test("an m component with domMax keeps its MeasureLayout", async () => {
        let setDependency!: (dependency: number) => void
        const Box = () => {
            const [dependency, set] = useState(0)
            setDependency = set
            return <m.div id="m" layout layoutDependency={dependency} />
        }
        const { container } = render(
            <LazyMotion features={domMax}>
                <Box />
            </LazyMotion>
        )
        await settle()

        const projection = projectionOf(container, "m")
        const willUpdate = jest.spyOn(projection, "willUpdate")
        const unmounted = jest.spyOn(projection, "scheduleCheckAfterUnmount")

        /**
         * As a module that loads later does, like that of a route.
         */
        void fetching.article

        /**
         * Only the m component renders, not its LazyMotion.
         */
        act(() => setDependency(1))

        expect(unmounted).not.toHaveBeenCalled()
        expect(willUpdate).toHaveBeenCalledTimes(1)
    })

    test("a component that bundles its features keeps its MeasureLayout", async () => {
        const Bundled = bundled.section
        const { container, rerender } = render(
            <Bundled id="bundled" layout layoutDependency={0} />
        )
        await settle()

        const projection = projectionOf(container, "bundled")
        const willUpdate = jest.spyOn(projection, "willUpdate")
        const unmounted = jest.spyOn(projection, "scheduleCheckAfterUnmount")

        void fetching.aside

        rerender(<Bundled id="bundled" layout layoutDependency={1} />)

        expect(unmounted).not.toHaveBeenCalled()
        expect(willUpdate).toHaveBeenCalledTimes(1)
    })
})
