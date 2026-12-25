import { act } from "react"
import {
    drag as startDrag,
    MockDrag,
} from "../../gestures/drag/__tests__/utils"
import { pointerDown, pointerMove, pointerUp, render } from "../../jest.setup"
import { featureLoaders } from "../../render/components/motion-async/loaders"
import { motion } from "../../render/components/motion-async/proxy"
import { getInitializedFeatureDefinitions } from "../features/definitions"
import { drag as dragFeatures } from "../features/drag"
import { layout } from "../features/layout"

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

const transformOf = (container: Element, id: string) =>
    (container.querySelector("#" + id) as HTMLElement).style.transform

describe("a press made before drag's code arrives", () => {
    test("starts a drag when the code arrives, if it's still held", async () => {
        const arrive = hold()
        const onDragStart = jest.fn()

        const { container } = render(
            <MockDrag>
                <motion.div id="drag" drag onDragStart={onDragStart} />
            </MockDrag>
        )

        const pointer = startDrag(container.querySelector("#drag"))
        await arrive()

        await pointer.to(1, 1)
        await pointer.to(50, 50)
        pointer.end()

        expect(onDragStart).toHaveBeenCalledTimes(1)
        expect(transformOf(container, "drag")).toBe(
            "translateX(50px) translateY(50px)"
        )
    })

    test("starts a drag on a child of the draggable element", async () => {
        const arrive = hold()

        const { container } = render(
            <MockDrag>
                <motion.div id="drag" drag>
                    <div id="child" />
                </motion.div>
            </MockDrag>
        )

        const pointer = startDrag(
            container.querySelector("#drag"),
            container.querySelector("#child")
        )
        await arrive()

        await pointer.to(1, 1)
        await pointer.to(50, 50)
        pointer.end()

        expect(transformOf(container, "drag")).toBe(
            "translateX(50px) translateY(50px)"
        )
    })

    test("doesn't start a drag if it was released first", async () => {
        const arrive = hold()
        const onDragStart = jest.fn()

        const { container } = render(
            <MockDrag>
                <motion.div id="drag" drag onDragStart={onDragStart} />
            </MockDrag>
        )
        const element = container.querySelector("#drag")!

        pointerDown(element)
        pointerUp(element)
        await arrive()
        await act(async () => {
            pointerMove(document.body)
            await wait()
        })

        expect(onDragStart).not.toHaveBeenCalled()
    })

    test("doesn't start a drag on an element it wasn't made on", async () => {
        const arrive = hold()
        const onDragStart = jest.fn()

        const { container } = render(
            <MockDrag>
                <motion.div id="drag" drag onDragStart={onDragStart} />
                <div id="other" />
            </MockDrag>
        )

        const pointer = startDrag(
            container.querySelector("#drag"),
            container.querySelector("#other")
        )
        await arrive()
        await pointer.to(1, 1)
        await pointer.to(50, 50)
        pointer.end()

        expect(onDragStart).not.toHaveBeenCalled()
    })

    test("doesn't start a drag if dragListener is false", async () => {
        const arrive = hold()
        const onDragStart = jest.fn()

        const { container } = render(
            <MockDrag>
                <motion.div
                    id="drag"
                    drag
                    dragListener={false}
                    onDragStart={onDragStart}
                />
            </MockDrag>
        )

        const pointer = startDrag(container.querySelector("#drag"))
        await arrive()
        await pointer.to(1, 1)
        await pointer.to(50, 50)
        pointer.end()

        expect(onDragStart).not.toHaveBeenCalled()
    })
})
