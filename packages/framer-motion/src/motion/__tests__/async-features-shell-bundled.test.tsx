import { visualElementStore } from "motion-dom"
import { act } from "react"
import { render } from "../../jest.setup"
import { featureLoaders } from "../../render/components/motion-async/loaders"
import { motion as asyncMotion } from "../../render/components/motion-async/proxy"
import { motion } from "../../render/components/motion/proxy"

const settle = async () => {
    for (let i = 0; i < 5; i++) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0))
        })
    }
}

const projectionOf = (element: Element) =>
    visualElementStore.get(element)!.projection

describe("MeasureLayout of a component whose fetch hasn't arrived", () => {
    test("drives a node made with the feature of a component that bundles it", async () => {
        featureLoaders.layout.load = () => new Promise(() => {})

        const { container, rerender } = render(
            <asyncMotion.div id="waits" layout />
        )
        await settle()
        const element = container.querySelector("#waits")!

        expect(projectionOf(element)).toBeUndefined()

        /**
         * A motion component that bundles its features loads them when
         * it first renders.
         */
        const Bundled = motion.div
        render(<Bundled layout />)

        rerender(<asyncMotion.div id="waits" layout />)

        const projection = projectionOf(element)
        expect(projection.instance === element).toBe(true)
        expect(projection.options.layout).toBe(true)

        const willUpdate = jest.spyOn(projection, "willUpdate")
        const didUpdate = jest.spyOn(projection.root, "didUpdate")

        rerender(<asyncMotion.div id="waits" layout="position" />)

        expect(willUpdate).toHaveBeenCalledTimes(1)
        expect(didUpdate).toHaveBeenCalledTimes(1)
        expect(projection.options.layout).toBe("position")
    })
})
