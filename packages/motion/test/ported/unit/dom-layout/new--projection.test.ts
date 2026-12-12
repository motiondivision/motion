import {
    MotionGlobalConfig,
    animateLayout,
    frameData,
    motionValue,
    processFrame,
    styleEffect,
} from "motion"

/**
 * Layout projection details: interruption from a paused and moved
 * animation, `data-layout="preserve-aspect"` and border radius blending
 * in shared transitions.
 */
function setRect(
    element: Element,
    left: number,
    width: number,
    height = 100
) {
    element.getBoundingClientRect = () =>
        ({
            left,
            top: 0,
            width,
            height,
            right: left + width,
            bottom: height,
            x: left,
            y: 0,
        } as DOMRect)
}

function track(attribute: string, value = "") {
    const element = document.createElement("div")
    element.setAttribute(attribute, value)
    document.body.appendChild(element)
    return element
}

const step = (ms: number) => processFrame(frameData.timestamp + ms)

const linear = { duration: 1, ease: "linear" as const }

describe("layout projection", () => {
    beforeEach(() => {
        MotionGlobalConfig.useManualTiming = true
    })
    afterEach(() => {
        MotionGlobalConfig.useManualTiming = false
        document.body.innerHTML = ""
    })

    test("an animation started after a paused one was moved starts from where it was moved to", async () => {
        const element = track("data-layout")
        setRect(element, 0, 100)
        const first = await animateLayout(
            () => setRect(element, 100, 100),
            linear
        )
        first.pause()
        first.time = 0.5

        // No frame runs before the next layout animation snapshots
        const second = await animateLayout(
            () => setRect(element, 200, 100),
            linear
        )
        second.pause()
        second.time = 0
        step(16)

        expect(element.style.transform).toBe("translate(-150px, 0px)")
        first.stop()
        second.stop()
    })

    test("preserve-aspect animates position only when the aspect ratio changes", async () => {
        const element = track("data-layout", "preserve-aspect")
        setRect(element, 0, 100)
        const animation = await animateLayout(
            () => setRect(element, 100, 200),
            linear
        )
        animation.pause()
        animation.time = 0.5
        step(16)

        expect(element.style.transform).toBe("translate(-50px, 0px)")
        animation.stop()
    })

    test("preserve-aspect animates size too when the aspect ratio barely changes", async () => {
        const element = track("data-layout", "preserve-aspect")
        setRect(element, 0, 100)
        const animation = await animateLayout(
            () => setRect(element, 0, 110),
            linear
        )
        animation.pause()
        animation.time = 0.5
        step(16)

        expect(element.style.transform).toContain("scale(")
        animation.stop()
    })

    test("a shared element blends its border radius from the element it replaces", async () => {
        const a = track("data-layout-id", "card")
        setRect(a, 0, 100)
        styleEffect(a, { borderRadius: motionValue(20) })
        let b!: HTMLElement

        const animation = await animateLayout(() => {
            a.remove()
            b = track("data-layout-id", "card")
            setRect(b, 100, 200)
            styleEffect(b, { borderRadius: motionValue(0) })
        }, linear)
        animation.pause()
        animation.time = 0.5
        step(16)

        // 10px shown in a 150 x 100 box
        expect(b.style.borderRadius).toBe("6.666666666666667% / 10%")
        animation.stop()
    })

    test("a paused animation moved to its end doesn't finish", async () => {
        const element = track("data-layout")
        setRect(element, 0, 100)
        const animation: any = await animateLayout(
            () => setRect(element, 100, 100),
            linear
        )
        animation.pause()
        animation.time = 1
        step(16)
        step(16)

        const [clock] = animation.animations
        expect(clock.state).toBe("paused")
        expect(element.style.transform).toBe("none")
        animation.play()
        step(16)
        expect(clock.state).toBe("finished")
    })
})
