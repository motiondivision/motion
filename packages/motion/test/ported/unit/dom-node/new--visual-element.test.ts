import {
    adoptElement,
    frame,
    HTMLVisualElement,
    motionValue,
    styleEffect,
    SVGVisualElement,
    visualElementStore,
} from "motion"

const nextFrame = () =>
    new Promise<void>((resolve) => frame.postRender(() => resolve()))

const createElement = (props: any = {}) =>
    new HTMLVisualElement({
        props,
        presenceContext: null,
        visualState: {
            latestValues: {},
            renderState: {
                transform: {},
                transformOrigin: {},
                style: {},
                vars: {},
            },
        },
    } as any)

describe("VisualElement", () => {
    test("is stored on mount and removed on unmount", () => {
        const element = document.createElement("div")
        const ve = createElement()
        expect(visualElementStore.get(element)).toBeUndefined()
        ve.mount(element)
        expect(visualElementStore.get(element)).toBe(ve)
        ve.unmount()
        expect(visualElementStore.get(element)).toBeUndefined()
    })

    test("doesn't touch the DOM or bind before mount", () => {
        const bind = vi.fn()
        class Custom extends HTMLVisualElement {
            bind = bind
        }
        const ve = new Custom({
            props: {},
            presenceContext: null,
            visualState: { latestValues: {} },
        } as any)
        ve.addValue("x", motionValue(1))
        expect(bind).not.toHaveBeenCalled()
        expect(ve.latestValues.x).toBe(1)
    })

    test("tracks latestValues synchronously and writes changed values", async () => {
        const element = document.createElement("div")
        const onUpdate = vi.fn()
        const ve = createElement({ onUpdate })
        const x = motionValue(0)
        const opacity = motionValue(1)
        ve.addValue("x", x)
        ve.addValue("opacity", opacity)
        expect(x.owner).toBe(ve)
        ve.mount(element)
        await nextFrame()

        // No write on mount
        expect(element.style.transform).toBe("")

        x.set(10)
        opacity.set(0.5)
        expect(ve.latestValues.x).toBe(10)
        expect(element.style.transform).toBe("")
        await nextFrame()
        expect(element.style.transform).toBe("translateX(10px)")
        expect(element.style.opacity).toBe("0.5")
        expect(onUpdate).toHaveBeenCalledTimes(1)
        expect(onUpdate).toHaveBeenCalledWith(ve.latestValues)
    })

    test("bind override with node.set tracks without writing", async () => {
        const element = document.createElement("div")
        const onUpdate = vi.fn()
        class Canvas extends HTMLVisualElement {
            bind = (el: any, node: any, key: string, value: any) =>
                key === "x" || key === "opacity"
                    ? node.set(key, value)
                    : super.bind(el, node, key, value)
        }
        const ve = new Canvas({
            props: { onUpdate },
            presenceContext: null,
            visualState: { latestValues: {} },
        } as any)
        ve.mount(element)
        const x = ve.getValue("x", 0)!
        const opacity = ve.getValue("opacity", 1)!
        const bg = ve.getValue("backgroundColor", "#000")!
        const hue = ve.getValue("--hue", 0)!
        const blur = ve.getValue("motionBlur.amount", 0)!
        x.set(50)
        opacity.set(0.5)
        bg.set("rgb(255, 0, 0)")
        hue.set(20)
        blur.set(0.25)
        await nextFrame()

        expect(ve.latestValues).toMatchObject({
            x: 50,
            opacity: 0.5,
            "motionBlur.amount": 0.25,
        })
        expect(element.style.transform).toBe("")
        expect(element.style.opacity).toBe("")
        expect(element.style.backgroundColor).toBe("rgb(255, 0, 0)")
        expect(element.style.getPropertyValue("--hue")).toBe("20")
        expect(element.getAttribute("style")).not.toContain("motionBlur")
        expect(onUpdate).toHaveBeenCalled()

        ve.scheduleRender()
        await nextFrame()
        expect(element.style.transform).toBe("")
    })

    test("calls overrides through the instance and restores them on delete", async () => {
        const element = document.createElement("div")
        const ve = createElement()
        const flush = vi.fn()
        ;(ve as any).flush = flush
        ve.mount(element)
        ve.getValue("opacity", 1)!.set(0.5)
        await nextFrame()
        expect(flush).toHaveBeenCalledTimes(1)
        expect(element.style.opacity).toBe("")

        delete (ve as any).flush
        ve.getValue("opacity")!.set(0.4)
        await nextFrame()
        expect(element.style.opacity).toBe("0.4")

        const getProps = () => ({ onUpdate: () => {} })
        ;(ve as any).getProps = getProps
        expect(ve.getProps()).toHaveProperty("onUpdate")
        delete (ve as any).getProps
        expect(ve.getProps()).toEqual({})
    })

    test("stops writing after unmount and writes again after remount", async () => {
        const element = document.createElement("div")
        const ve = createElement()
        const opacity = motionValue(1)
        ve.addValue("opacity", opacity)
        ve.mount(element)
        ve.unmount()
        opacity.set(0.5)
        await nextFrame()
        expect(element.style.opacity).toBe("")

        ve.mount(element)
        opacity.set(0.3)
        await nextFrame()
        expect(element.style.opacity).toBe("0.3")
        expect(ve.latestValues.opacity).toBe(0.3)
    })

    test("rewrites the transform when a transform value is removed", async () => {
        const element = document.createElement("div")
        const ve = createElement()
        ve.mount(element)
        ve.getValue("x", 0)!.set(10)
        ve.getValue("scale", 1)!.set(2)
        await nextFrame()
        expect(element.style.transform).toBe("translateX(10px) scale(2)")
        ve.removeValue("scale")
        await nextFrame()
        expect(element.style.transform).toBe("translateX(10px)")
    })

    test("applies transformTemplate", async () => {
        const element = document.createElement("div")
        const ve = createElement({
            transformTemplate: (_: any, generated: string) =>
                `translateY(5px) ${generated}`,
        })
        ve.scheduleRender()
        ve.mount(element)
        await nextFrame()
        expect(element.style.transform).toBe("translateY(5px) ")
        ve.getValue("x", 0)!.set(10)
        await nextFrame()
        expect(element.style.transform).toBe("translateY(5px) translateX(10px)")
    })

    test("writes static values", async () => {
        const element = document.createElement("div")
        const ve = createElement()
        ve.mount(element)
        ve.setStaticValue("opacity", 0.2)
        await nextFrame()
        expect(element.style.opacity).toBe("0.2")
    })

    test("adds and removes motion values from the style prop", async () => {
        const element = document.createElement("div")
        const ve = createElement()
        const x = motionValue(5)
        ve.update({ style: { x } }, null)
        expect(ve.getValue("x")).toBe(x)
        ve.mount(element)
        x.set(20)
        await nextFrame()
        expect(element.style.transform).toBe("translateX(20px)")
        ve.update({ style: {} }, null)
        expect(ve.hasValue("x")).toBe(false)
    })

    test("reads values from the element", () => {
        const element = document.createElement("div")
        element.style.width = "50px"
        element.style.opacity = "0.5"
        const ve = createElement()
        ve.mount(element)
        expect(ve.readValue("width")).toBe("50px")
        expect(ve.readValue("opacity")).toBe(0.5)
        expect(ve.getBaseTarget("opacity")).toBe(0.5)
    })

    test("measureViewportBox measures the element", () => {
        const element = document.createElement("div")
        element.getBoundingClientRect = () =>
            ({ left: 1, right: 11, top: 2, bottom: 22 } as DOMRect)
        const ve = createElement()
        ve.mount(element)
        expect(ve.measureViewportBox()).toEqual({
            x: { min: 1, max: 11 },
            y: { min: 2, max: 22 },
        })
    })

    test("styleEffect binds to a mounted visual element", async () => {
        const element = document.createElement("div")
        const ve = createElement()
        ve.mount(element)
        const x = motionValue(30)
        const cleanup = styleEffect(element, { x })
        expect(ve.getValue("x")).toBe(x)
        expect(styleEffect.state(element)).toBe(ve)
        await nextFrame()
        expect(element.style.transform).toBe("translateX(30px)")
        cleanup()
        expect(ve.hasValue("x")).toBe(false)
    })

    test("SVG visual elements write like svgEffect", async () => {
        const rect = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "rect"
        )
        const ve = new SVGVisualElement({
            props: {},
            presenceContext: null,
            visualState: { latestValues: {} },
        } as any)
        ve.mount(rect)
        ve.getValue("attrX", 0)!.set(10)
        ve.getValue("rotate", 0)!.set(45)
        ve.getValue("pathLength", 0)!.set(0.5)
        await nextFrame()
        expect(rect.getAttribute("x")).toBe("10px")
        expect(rect.style.transform).toBe("rotate(45deg)")
        expect(rect.style.transformBox).toBe("fill-box")
        expect(rect.getAttribute("stroke-dasharray")).toBe("0.5 0.5")
    })
})

describe("visualElementStore light nodes", () => {
    test("styleEffect stores a node without scheduleRender or latestValues", () => {
        const element = document.createElement("div")
        styleEffect(element, { opacity: motionValue(1) })
        const node: any = visualElementStore.get(element)
        expect(node).toBeDefined()
        expect(node.scheduleRender).toBeUndefined()
        expect(node.latestValues).toBeUndefined()
        expect(typeof node.set).toBe("function")
    })

    test("adoptElement moves the node's values to a visual element", async () => {
        const element = document.createElement("div")
        const opacity = motionValue(1)
        styleEffect(element, { opacity })
        await nextFrame()
        expect(element.style.opacity).toBe("1")

        class Canvas extends HTMLVisualElement {
            bind = (_el: any, node: any, key: string, value: any) =>
                node.set(key, value)
        }
        const ve = new Canvas({
            props: {},
            presenceContext: null,
            visualState: { latestValues: {} },
        } as any)
        adoptElement(element, ve)
        ve.mount(element)
        expect(visualElementStore.get(element)).toBe(ve)
        expect(ve.getValue("opacity")).toBe(opacity)

        opacity.set(0.5)
        await nextFrame()
        expect(ve.latestValues.opacity).toBe(0.5)
        expect(element.style.opacity).toBe("1")
    })
})
