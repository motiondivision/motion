import { HTMLVisualElement } from "../../../render/html/HTMLVisualElement"
import type { VisualElement } from "../../../render/VisualElement"
import { animateVariant } from "../../interfaces/visual-element-variant"
import { calcChildStagger } from "../calc-child-stagger"

const parentElement = document.createElement("div")

function createNode(props = {}, element = document.createElement("div")) {
    const node = new HTMLVisualElement({
        props,
        presenceContext: null,
        visualState: { latestValues: {} },
    } as any)
    node.mount(element)
    return node as unknown as VisualElement
}

function createChild(props = {}) {
    const child = createNode(props)
    parentElement.append(child.current as Element)
    return child
}

const getIndex = (children: Set<VisualElement>, child: VisualElement) =>
    calcChildStagger(children, child, undefined, 1)

describe("calcChildStagger", () => {
    test("staggers children in document order, not the order they were added", () => {
        const [a, b, c] = [createChild(), createChild(), createChild()]
        const children = new Set([c, a, b])
        const delayChildren = jest.fn((index: number) => index)

        expect(getIndex(children, a)).toBe(0)
        expect(getIndex(children, c)).toBe(2)
        expect(calcChildStagger(children, b, delayChildren)).toBe(1)
        expect(delayChildren).toBeCalledWith(1, 3)
        expect(calcChildStagger(children, a, 0, 0.5, -1)).toBe(1)
    })

    test("finds the place of children that are added and removed in the same task", () => {
        const [a, b, c] = [createChild(), createChild(), createChild()]
        const children = new Set([a, b])
        expect(getIndex(children, b)).toBe(1)

        children.add(c)
        expect(getIndex(children, c)).toBe(2)

        children.delete(a)
        expect(getIndex(children, c)).toBe(1)

        // As many children as before, but not the same ones
        children.delete(b)
        children.add(a)
        expect(getIndex(children, a)).toBe(0)
        expect(getIndex(children, c)).toBe(1)
    })

    test("finds the new place of children that moved", async () => {
        const [a, b] = [createChild(), createChild()]
        const children = new Set([a, b])
        expect(getIndex(children, a)).toBe(0)

        await Promise.resolve()
        parentElement.append(a.current as Element)
        expect(getIndex(children, a)).toBe(1)
    })

    test("each variant dispatch uses the latest order, even in one task", () => {
        const order: string[] = []
        const delayChildren = (index: number) => {
            order.push("place " + index)
            return 0
        }
        const variants = { show: { opacity: 1, transition: { delayChildren } } }
        const parent = createNode({ variants }, parentElement)
        const [a, b] = ["a", "b"].map((name) => {
            const child = createChild({ variants: { show: {} } })
            child.on("AnimationStart", () => order.push(name))
            parent.variantChildren!.add(child)
            return child
        })

        animateVariant(parent, "show")
        expect(order).toEqual(["a", "place 0", "b", "place 1"])

        order.length = 0
        parentElement.insertBefore(b.current as Element, a.current as Element)
        animateVariant(parent, "show")
        expect(order).toEqual(["a", "place 1", "b", "place 0"])
    })
})
