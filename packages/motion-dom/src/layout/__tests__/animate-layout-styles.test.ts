import { MotionGlobalConfig } from "motion-utils"
import { animateLayout } from "../.."
import { frameData } from "../../frameloop"
import { processFrame } from "../../frameloop/process-frame"

/**
 * Styles that updateDom changes on a tracked element animate from their
 * old computed value to their new one, alongside its layout animation.
 */
const step = (ms: number) => processFrame(frameData.timestamp + ms)

function finish() {
    step(16)
    step(2000)
    step(16)
}

let sheet: HTMLStyleElement

function makeElement() {
    const element = document.createElement("div")
    element.setAttribute("data-layout", "")
    element.className = "a"
    document.body.appendChild(element)
    return element
}

const transition = { duration: 1, ease: "linear" } as const

describe("animateLayout() styles", () => {
    beforeEach(() => {
        MotionGlobalConfig.useManualTiming = true
        sheet = document.createElement("style")
        sheet.textContent = `
            .a { background-color: rgb(0, 0, 0); color: rgb(0, 0, 0); opacity: 1; }
            .b { background-color: rgb(255, 255, 255); color: rgb(255, 0, 0); opacity: 0; }
        `
        document.head.appendChild(sheet)
    })

    afterEach(() => {
        MotionGlobalConfig.useManualTiming = false
        document.body.innerHTML = ""
        sheet.remove()
    })

    test("animates a class swap, then hands the styles back to the stylesheet", async () => {
        const element = makeElement()

        const animation = await animateLayout(
            () => (element.className = "b"),
            transition
        )

        step(16)
        step(500)
        const { backgroundColor, color, opacity } = element.style
        expect(backgroundColor).not.toBe("")
        expect(backgroundColor).not.toBe("rgb(0, 0, 0)")
        expect(backgroundColor).not.toBe("rgb(255, 255, 255)")
        expect(color).not.toBe("")
        expect(parseFloat(opacity)).toBeGreaterThan(0.2)
        expect(parseFloat(opacity)).toBeLessThan(0.8)

        finish()
        await animation.finished

        expect(element.style.backgroundColor).toBe("")
        expect(element.style.color).toBe("")
        expect(element.style.opacity).toBe("")
        expect(getComputedStyle(element).backgroundColor).toBe(
            "rgb(255, 255, 255)"
        )
    })

    test("the returned animation controls the styles", async () => {
        const element = makeElement()

        const animation = await animateLayout(
            () => (element.className = "b"),
            transition
        )
        expect(animation.animations.length).toBeGreaterThan(0)

        step(16)
        step(250)
        animation.pause()
        const pausedAt = element.style.backgroundColor
        step(250)
        expect(element.style.backgroundColor).toBe(pausedAt)

        animation.time = 0.75
        step(16)
        expect(element.style.backgroundColor).not.toBe(pausedAt)

        animation.play()
        finish()
        await animation.finished
        expect(element.style.backgroundColor).toBe("")
    })

    test("styles: false opts out", async () => {
        const element = makeElement()

        await animateLayout(() => (element.className = "b"), {
            ...transition,
            styles: false,
        })

        step(16)
        step(500)
        expect(element.style.backgroundColor).toBe("")
        expect(element.style.opacity).toBe("")
    })

    test("styles sets which styles animate", async () => {
        const element = makeElement()

        const animation = await animateLayout(() => (element.className = "b"), {
            ...transition,
            styles: ["color"],
        })

        step(16)
        step(500)
        expect(element.style.color).not.toBe("")
        expect(element.style.backgroundColor).toBe("")
        expect(element.style.opacity).toBe("")

        finish()
        await animation.finished
        expect(element.style.color).toBe("")
    })

    test("a style transition overrides the layout transition", async () => {
        const element = makeElement()

        await animateLayout(() => (element.className = "b"), {
            ...transition,
            styles: ["color", "backgroundColor"],
            color: { duration: 0.2, ease: "linear" },
        })

        step(16)
        step(500)
        expect(element.style.color).toBe("rgb(255, 0, 0)")
        expect(element.style.backgroundColor).not.toBe("rgb(255, 255, 255)")
    })

    test("doesn't animate styles that didn't change", async () => {
        const element = makeElement()

        const animation = await animateLayout(() => {
            element.style.width = "100px"
        }, transition)

        expect(animation.animations).toHaveLength(0)
        step(16)
        expect(element.style.backgroundColor).toBe("")
    })

    test("an interrupting animateLayout() starts from the current value and reads the new target", async () => {
        const element = makeElement()

        await animateLayout(() => (element.className = "b"), transition)
        step(16)
        step(500)
        const midway = element.style.backgroundColor
        const midwayOpacity = parseFloat(element.style.opacity)

        const animation = await animateLayout(
            () => (element.className = "a"),
            transition
        )

        /**
         * It starts where the first left off, and heads back to the
         * stylesheet's value, not to the first one's inline value.
         */
        step(16)
        const channel = (color: string) => parseFloat(color.slice(4))
        expect(
            Math.abs(channel(element.style.backgroundColor) - channel(midway))
        ).toBeLessThan(5)
        step(500)
        expect(parseFloat(element.style.opacity)).toBeGreaterThan(midwayOpacity)

        finish()
        await animation.finished
        expect(element.style.backgroundColor).toBe("")
        expect(element.style.opacity).toBe("")
        expect(getComputedStyle(element).backgroundColor).toBe("rgb(0, 0, 0)")
    })

    test("keeps an inline style that updateDom set", async () => {
        const element = makeElement()

        const animation = await animateLayout(() => {
            element.style.backgroundColor = "rgb(0, 0, 255)"
        }, transition)

        step(16)
        step(500)
        expect(element.style.backgroundColor).not.toBe("rgb(0, 0, 255)")

        finish()
        await animation.finished
        expect(element.style.backgroundColor).toBe("rgb(0, 0, 255)")
    })

    test("a value that can't interpolate switches at the start", async () => {
        const element = makeElement()
        element.style.backgroundImage = "url(a.png)"

        const animation = await animateLayout(
            () => {
                element.style.backgroundImage = "url(b.png)"
            },
            { ...transition, styles: ["backgroundImage"] }
        )

        step(16)
        expect(element.style.backgroundImage).toBe("url(b.png)")

        finish()
        await animation.finished
        expect(element.style.backgroundImage).toBe("url(b.png)")
    })
})
