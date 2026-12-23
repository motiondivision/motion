import { calcChildStagger } from "../../../animation/utils/calc-child-stagger"
import { motionValue } from "../../../value"
import { HTMLVisualElement } from "../HTMLVisualElement"

const createVisualElement = (element?: HTMLElement) => {
    const visualElement = new HTMLVisualElement({
        props: {},
        presenceContext: null,
        visualState: {
            latestValues: {},
            renderState: {
                style: {},
                vars: {},
                transform: {},
                transformOrigin: {},
            },
        },
    } as any)
    if (element) visualElement.mount(element)
    return visualElement
}

describe("HTMLVisualElement.readValue", () => {
    test("parses numerical strings into numbers", () => {
        const element = document.createElement("div")
        element.style.opacity = "0.5"
        expect(createVisualElement(element).readValue("opacity", 1)).toBe(0.5)
    })

    test("leaves animatable values as read", () => {
        const element = document.createElement("div")
        element.style.backgroundColor = "rgb(255, 0, 0)"
        element.style.width = "100px"
        const visualElement = createVisualElement(element)

        expect(visualElement.readValue("backgroundColor", "#fff")).toBe(
            "rgb(255, 0, 0)"
        )
        expect(visualElement.readValue("width", "50%")).toBe("100px")
    })

    test("replaces unanimatable values with an animatable none for the target", () => {
        const element = document.createElement("div")
        element.style.boxShadow = "none"
        const visualElement = createVisualElement(element)

        expect(visualElement.readValue("boxShadow", "10px 20px #000")).toBe(
            "0px 0px rgba(0, 0, 0, 0)"
        )
        // Numerical targets can't provide a template, so the value is kept
        expect(visualElement.readValue("boxShadow", 10)).toBe("none")
    })

    test("prefers latest values over the DOM", () => {
        const element = document.createElement("div")
        element.style.width = "100px"
        const visualElement = createVisualElement(element)
        visualElement.latestValues.width = 200

        expect(visualElement.readValue("width", "50%")).toBe(200)
    })

    test("reads independent transforms from the computed transform", () => {
        const getComputedStyle = jest
            .spyOn(window, "getComputedStyle")
            .mockReturnValue({
                transform: "matrix(1, 0, 0, 1, 100, 0)",
            } as CSSStyleDeclaration)
        const visualElement = createVisualElement(document.createElement("div"))
        const x = visualElement.readValue("x", 200)
        getComputedStyle.mockRestore()

        expect(x).toBe(100)
    })
})

describe("HTMLVisualElement.addValue", () => {
    test("doesn't render a value until it has resolved", () => {
        const visualElement = createVisualElement(document.createElement("div"))
        const x = motionValue<number | undefined>(undefined)
        visualElement.addValue("x", x as any)

        expect("x" in visualElement.latestValues).toBe(false)

        x.set(5)
        expect(visualElement.latestValues.x).toBe(5)
    })
})

describe("HTMLVisualElement.sortNodePosition", () => {
    test("sorts mounted elements by document position", () => {
        const parent = document.createElement("div")
        const a = parent.appendChild(document.createElement("div"))
        const b = parent.appendChild(document.createElement("div"))
        const first = createVisualElement(a)
        const second = createVisualElement(b)

        expect(first.sortNodePosition(second)).toBe(-1)
        expect(second.sortNodePosition(first)).toBe(1)
    })

    test("doesn't throw when either element hasn't mounted", () => {
        const mounted = createVisualElement(document.createElement("div"))
        const unmounted = createVisualElement()

        expect(mounted.sortNodePosition(unmounted)).toBe(0)
        expect(unmounted.sortNodePosition(mounted)).toBe(0)
    })

    test("calcChildStagger doesn't throw with an unmounted entering sibling", () => {
        const unmounted = createVisualElement()
        const mounted = createVisualElement(document.createElement("div"))

        expect(
            calcChildStagger(new Set([unmounted, mounted]), mounted, 0, 0.1)
        ).toBe(0.1)
    })
})

describe("HTMLVisualElement.notify", () => {
    test("calls the listener in the latest props, and subscribers", () => {
        const first = jest.fn()
        const second = jest.fn()
        const subscriber = jest.fn()
        const visualElement = createVisualElement(document.createElement("div"))
        visualElement.on("AnimationComplete", subscriber)

        visualElement.update({ onAnimationComplete: first }, null)
        visualElement.notify("AnimationComplete", "a")
        visualElement.update({ onAnimationComplete: second }, null)
        visualElement.notify("AnimationComplete", "b")
        visualElement.update({}, null)
        visualElement.notify("AnimationComplete", "c")

        expect(first.mock.calls).toEqual([["a"]])
        expect(second.mock.calls).toEqual([["b"]])
        expect(subscriber.mock.calls).toEqual([["a"], ["b"], ["c"]])
    })

    test("calls no listeners once unmounted", () => {
        const listener = jest.fn()
        const subscriber = jest.fn()
        const element = document.createElement("div")
        const visualElement = createVisualElement(element)
        visualElement.update({ onAnimationComplete: listener }, null)
        visualElement.on("AnimationComplete", subscriber)

        visualElement.unmount()
        visualElement.notify("AnimationComplete", "a")
        expect(listener).not.toHaveBeenCalled()
        expect(subscriber).not.toHaveBeenCalled()

        visualElement.mount(element)
        visualElement.notify("AnimationComplete", "b")
        expect(listener.mock.calls).toEqual([["b"]])
    })
})
