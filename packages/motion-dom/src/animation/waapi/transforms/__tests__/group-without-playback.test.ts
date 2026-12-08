import { frame } from "../../../../frameloop"
import { HTMLVisualElement } from "../../../../render/html/HTMLVisualElement"
import { supportsFlags } from "../../../../utils/supports/flags"
import { animateVisualElement } from "../../../interfaces/visual-element"
import { ValueTrack } from "../../../MultiValueAnimation"
import { supportPlayback } from "../../../playback"
import { groupSupport } from "../TransformAnimation"

/**
 * A component animates with animateVisualElement(), which hands out no
 * controls, so nothing here gives animations their playback controls
 * until the last test does. Its transforms still run as one WAAPI
 * animation per element.
 *
 * JSDOM has no WAAPI, so record the animations made with the Animation
 * and KeyframeEffect constructors.
 */
interface MockAnimation {
    element: Element
    keyframes: { transform?: string[]; opacity?: number[] } | null
    options: KeyframeAnimationOptions
    startTime: number | null
    currentTime: number | null
    playbackRate: number
    playState: string
    onfinish: (() => void) | null
    oncancel: (() => void) | null
    cancel: jest.Mock
}

let animations: MockAnimation[] = []

const createAnimation = (
    element: Element,
    keyframes: MockAnimation["keyframes"],
    options: any
) => {
    const animation: MockAnimation = {
        element,
        keyframes,
        options,
        startTime: null,
        currentTime: null,
        playbackRate: 1,
        playState: "running",
        onfinish: null,
        oncancel: null,
        cancel: jest.fn(),
    }
    animations.push(animation)
    return animation
}

const running = (element: Element) =>
    animations.filter(
        (animation) =>
            animation.element === element &&
            animation.keyframes &&
            !animation.cancel.mock.calls.length
    )

const nextFrame = () =>
    new Promise<void>((resolve) => frame.postRender(() => resolve()))

const mount = () => {
    const element = document.createElement("div")
    const visualElement = new HTMLVisualElement({
        props: {},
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
    visualElement.mount(element)
    return { element, visualElement }
}

beforeAll(() => {
    supportsFlags.linearEasing = true

    Object.defineProperty(Element.prototype, "animate", {
        configurable: true,
        writable: true,
        value(this: Element, keyframes: any, options: any) {
            return createAnimation(this, keyframes, options)
        },
    })

    const global = globalThis as any
    global.KeyframeEffect = class {
        constructor(
            public target: Element,
            public keyframes: MockAnimation["keyframes"],
            public options: any
        ) {}
    }
    global.Animation = class {
        constructor(effect: any) {
            return createAnimation(
                effect.target,
                effect.keyframes,
                effect.options
            )
        }
    }
})

afterAll(() => {
    supportsFlags.linearEasing = undefined
    delete (Element.prototype as any).animate
    delete (globalThis as any).KeyframeEffect
    delete (globalThis as any).Animation
})

beforeEach(() => {
    animations = []
})

describe("transform groups of animations without playback controls", () => {
    it("has no playback controls until code that hands them out asks", () => {
        expect(groupSupport.retime).toBeUndefined()
        expect("pause" in ValueTrack.prototype).toBe(false)
        expect("time" in ValueTrack.prototype).toBe(false)
    })

    it("composes a component's transforms into one WAAPI animation", async () => {
        const { element, visualElement } = mount()

        animateVisualElement(visualElement, {
            x: 100,
            scale: 2,
            transition: { duration: 1, ease: "linear" },
        })
        await nextFrame()

        expect(running(element)).toHaveLength(1)
        const { transform } = running(element)[0].keyframes!
        expect(transform![transform!.length - 1]).toBe(
            "translateX(100px) scale(2) "
        )
    })

    it("rebuilds the WAAPI animation when another transform joins it", async () => {
        const { element, visualElement } = mount()

        animateVisualElement(visualElement, {
            x: 100,
            transition: { duration: 1, ease: "linear" },
        })
        await nextFrame()

        expect(running(element)).toHaveLength(1)
        const [first] = running(element)
        expect(first.keyframes!.transform!.join()).not.toContain("rotate")

        animateVisualElement(visualElement, {
            rotate: 90,
            transition: { duration: 1, ease: "linear" },
        })
        await nextFrame()

        /**
         * One WAAPI animation, with both transforms, until the first of
         * them ends. The first WAAPI animation is cancelled, not left
         * running under it.
         */
        expect(first.cancel).toHaveBeenCalled()
        expect(running(element)).toHaveLength(1)
        const { transform } = running(element)[0].keyframes!
        expect(transform![transform!.length - 1]).toMatch(
            /^translateX\(100px\) rotate\([\d.]+deg\) $/
        )
    })

    it("writes the final transform when the animation finishes", async () => {
        const { element, visualElement } = mount()

        const finished = animateVisualElement(visualElement, {
            x: 100,
            transition: { duration: 0.05, ease: "linear" },
        })
        await nextFrame()
        expect(running(element)).toHaveLength(1)

        /**
         * WAAPI finishes the animation.
         */
        await new Promise((resolve) => setTimeout(resolve, 80))
        running(element)[0]?.onfinish?.()
        await finished

        expect(running(element)).toHaveLength(0)
        expect(element.style.transform).toBe("translateX(100px)")
    })

    it("finishes a value that ends first without rebuilding", async () => {
        const { element, visualElement } = mount()

        animateVisualElement(visualElement, {
            x: 100,
            y: 50,
            transition: {
                x: { duration: 0.05, ease: "linear" },
                y: { duration: 1, ease: "linear" },
            },
        })
        await nextFrame()

        expect(running(element)).toHaveLength(1)
        const [native] = running(element)
        expect(native.keyframes!.transform).toHaveLength(3)

        await new Promise((resolve) => setTimeout(resolve, 100))
        await nextFrame()

        /**
         * x has finished, and the WAAPI animation it shares with y runs on.
         */
        expect(visualElement.getValue("x")!.get()).toBe(100)
        expect(visualElement.getValue("x")!.animation).toBeUndefined()
        expect(animations.filter((a) => a.element === element)).toEqual([
            native,
        ])
        expect(native.cancel).not.toHaveBeenCalled()
    })

    it("gives animations that are already running their controls", async () => {
        const { element, visualElement } = mount()

        animateVisualElement(visualElement, {
            x: 100,
            transition: { duration: 1, ease: "linear" },
        })
        await nextFrame()

        const animation = visualElement.getValue("x")!.animation as any
        expect(animation.pause).toBeUndefined()

        supportPlayback()

        expect(groupSupport.retime).toBeDefined()
        expect(running(element)).toHaveLength(1)
        const [native] = running(element)
        native.startTime = performance.now()

        animation.pause()
        await nextFrame()

        /**
         * The same WAAPI animation, held where it is.
         */
        expect(animation.state).toBe("paused")
        expect(running(element)).toEqual([native])
        expect(native.startTime).toBe(null)
    })
})
