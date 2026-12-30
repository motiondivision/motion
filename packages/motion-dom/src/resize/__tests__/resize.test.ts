import { resize } from ".."

type Entry = { target: Element; borderBoxSize?: unknown }

let notify: (entries: Entry[]) => void
const observed = new Set<Element>()

window.ResizeObserver = class {
    constructor(callback: typeof notify) {
        notify = callback
    }
    observe(element: Element) {
        observed.add(element)
    }
    unobserve(element: Element) {
        observed.delete(element)
    }
} as any

describe("resize", () => {
    const sizes: number[][] = []
    const onResize = (_: Element, { width, height }: any) =>
        sizes.push([width, height])

    beforeEach(() => {
        sizes.length = 0
    })

    test("Reports an element's border box", () => {
        const element = document.createElement("div")
        const stop = resize(element, onResize)
        const borderBoxSize = [{ inlineSize: 10, blockSize: 20 }]
        notify([{ target: element, borderBoxSize }])
        expect(sizes).toEqual([[10, 20]])
        stop()
    })

    test("Measures the element when the border box isn't reported as an array", () => {
        const element = document.createElement("div")
        Object.defineProperty(element, "offsetWidth", { value: 30 })
        Object.defineProperty(element, "offsetHeight", { value: 40 })
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "g")
        ;(svg as any).getBBox = () => ({ width: 50, height: 60 })

        const stop = resize([element, svg], onResize)
        const borderBoxSize = { inlineSize: 10, blockSize: 20 }
        notify([{ target: element, borderBoxSize }, { target: element }])
        notify([{ target: svg }])
        expect(sizes).toEqual([
            [30, 40],
            [30, 40],
            [50, 60],
        ])
        stop()
    })

    test("Observes an element until its last handler stops", () => {
        const element = document.createElement("div")
        const stopA = resize(element, () => {})
        const stopB = resize(element, () => {})
        stopA()
        stopA()
        expect(observed.has(element)).toBe(true)
        stopB()
        expect(observed.has(element)).toBe(false)
    })

    test("Shares one window listener, removed with the last handler", () => {
        const add = jest.spyOn(window, "addEventListener")
        const remove = jest.spyOn(window, "removeEventListener")
        const calls: string[] = []
        const stopA = resize(({ width }) => calls.push("a" + width))
        const stopB = resize(({ width }) => calls.push("b" + width))

        window.dispatchEvent(new Event("resize"))
        expect(calls).toEqual(["a" + innerWidth, "b" + innerWidth])

        stopA()
        window.dispatchEvent(new Event("resize"))
        expect(calls.length).toBe(3)
        expect(remove).not.toHaveBeenCalled()

        stopB()
        window.dispatchEvent(new Event("resize"))
        expect(calls.length).toBe(3)
        expect(new Set(add.mock.calls.map(([, listener]) => listener)).size).toBe(1)
        add.mockRestore()
        remove.mockRestore()
    })
})
