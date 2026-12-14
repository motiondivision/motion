/**
 * The drag controls object keeps the members code outside the gesture uses.
 */
import {
    drag,
    elementDragControls,
    visualElementStore,
} from "../../../index"
import { createElement } from "./utils"

let stops: VoidFunction[] = []
afterEach(() => {
    stops.forEach((stop) => stop())
    stops = []
    document.body.innerHTML = ""
})

const setup = () => {
    const element = createElement()
    stops.push(drag(element, { axis: "x", momentum: false }))
    const controls = elementDragControls.get(
        visualElementStore.get(element)!
    )! as any
    return { element, controls }
}

describe("drag controls object", () => {
    test("scalePositionWithinConstraints is still callable", () => {
        const { controls } = setup()
        expect(typeof controls.scalePositionWithinConstraints).toBe(
            "function"
        )
    })
})
