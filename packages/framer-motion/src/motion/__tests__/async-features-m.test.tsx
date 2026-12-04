import { visualElementStore } from "motion-dom"
import { act } from "react"
import { LazyMotion } from "../../components/LazyMotion"
import { render } from "../../jest.setup"
import { m } from "../../render/components/m/proxy"
import { featureLoaders } from "../../render/components/motion-async/loaders"
import { motion } from "../../render/components/motion-async/proxy"
import { domAnimation } from "../../render/dom/features-animation"

const settle = async () => {
    for (let i = 0; i < 5; i++) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0))
        })
    }
}

const projectionOf = (container: Element, id: string) =>
    visualElementStore.get(container.querySelector("#" + id)!)!.projection

/**
 * Features are shared by every component on the page. So once a motion
 * component has fetched the layout code, an m component with `layout`
 * animates its layout too, as it does beside a component that bundles the
 * code.
 */
describe("an m component beside a component that fetches the layout feature", () => {
    test("is driven from React once the code arrives", async () => {
        const { load } = featureLoaders.layout
        let arrive!: VoidFunction
        featureLoaders.layout.load = () =>
            new Promise((resolve) => {
                arrive = () => load().then(resolve)
            })

        const Component = ({ dependency = 0 }) => (
            <LazyMotion features={domAnimation}>
                <m.div id="m" layout layoutDependency={dependency} />
                <motion.div id="fetches" layout />
            </LazyMotion>
        )
        const { container, rerender } = render(<Component />)
        await settle()
        expect(projectionOf(container, "m")).toBeUndefined()

        arrive()
        await settle()
        rerender(<Component />)

        const projection = projectionOf(container, "m")
        expect(projection.instance === container.querySelector("#m")).toBe(
            true
        )

        const willUpdate = jest.spyOn(projection, "willUpdate")
        const didUpdate = jest.spyOn(projection.root, "didUpdate")
        rerender(<Component dependency={1} />)

        expect(willUpdate).toHaveBeenCalledTimes(1)
        expect(didUpdate).toHaveBeenCalled()
        expect(projection.options.onExitComplete).toBeTruthy()
    })
})
