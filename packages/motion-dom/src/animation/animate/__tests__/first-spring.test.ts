import { frame } from "../../../frameloop"
import { animateElement } from "../element"

/**
 * In a file of its own, as a spring shares what the last one worked out.
 */
test("the first spring on a page shares its easing between transforms", async () => {
    const transforms: string[][] = []
    const animation = (keyframes: any) => {
        keyframes.transform && transforms.push(keyframes.transform)
        return { cancel() {}, effect: {} }
    }
    const global = globalThis as any
    Element.prototype.animate = animation as any
    global.KeyframeEffect = class {
        constructor(_: Element, public keyframes: any) {}
    }
    global.Animation = class {
        constructor({ keyframes }: any) {
            return animation(keyframes)
        }
    }

    // None of the options that set a spring's curve
    const running = animateElement(
        document.createElement("div"),
        { x: [0, 30], y: [0, 80] },
        { type: "spring" }
    )
    await new Promise<void>((resolve) => frame.postRender(() => resolve()))
    running.forEach((value) => value.stop())

    expect(transforms[0]).toEqual([
        "translateX(0px) translateY(0px) ",
        "translateX(30px) translateY(80px) ",
    ])
})
