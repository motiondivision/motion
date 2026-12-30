import { motionValue } from "../../../value"
import { HTMLVisualElement } from "../../html/HTMLVisualElement"
import { setTarget } from "../setters"

const createVisualElement = (props = {}) =>
    new HTMLVisualElement({
        props,
        presenceContext: null,
        visualState: { latestValues: {} },
    } as any)

describe("setTarget", () => {
    test("sets the values there are, and makes the others", () => {
        const visualElement = createVisualElement()
        const x = motionValue(0)
        visualElement.addValue("x", x)

        setTarget(visualElement, { x: 100, opacity: 0.5 })

        expect(visualElement.getValue("x")).toBe(x)
        expect(x.get()).toBe(100)
        expect(visualElement.getValue("opacity")!.get()).toBe(0.5)
    })

    test("sets the last keyframe, or 0 if there isn't one to set", () => {
        const visualElement = createVisualElement()

        setTarget(visualElement, { x: [0, 50, 20], y: [10, null], scale: [] })

        expect(visualElement.getValue("x")!.get()).toBe(20)
        expect(visualElement.getValue("y")!.get()).toBe(0)
        expect(visualElement.getValue("scale")!.get()).toBe(0)
    })

    test("sets transitionEnd over the target, without changing either", () => {
        const variant = {
            x: 100,
            opacity: 1,
            transition: { duration: 1 },
            transitionEnd: { x: 200, display: "none" },
        }
        const visualElement = createVisualElement({ variants: { variant } })

        setTarget(visualElement, "variant")

        expect(visualElement.latestValues).toEqual({
            x: 200,
            opacity: 1,
            display: "none",
        })
        expect(variant.x).toBe(100)
    })

    test("sets nothing for a variant that doesn't exist", () => {
        const visualElement = createVisualElement()
        setTarget(visualElement, "missing")
        expect(visualElement.latestValues).toEqual({})
    })
})
