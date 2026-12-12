import { animate as animateMini } from "motion/mini"

const timings: any[] = []

beforeEach(() => {
    timings.length = 0
    Element.prototype.animate = function (_keyframes: any, options: any) {
        const timing = { ...options }
        timings.push(timing)
        return {
            currentTime: 0,
            playbackRate: 1,
            playState: "running",
            pause() {},
            play() {},
            cancel() {},
            effect: {
                getComputedTiming: () => timing,
                updateTiming: (t: any) => Object.assign(timing, t),
            },
        } as any
    }
})

afterEach(() => {
    Element.prototype.animate = undefined as any
})

const attach = (animation: any) =>
    animation.attachTimeline({
        observe: (a: any) => {
            a.pause()
            return () => {}
        },
    })

describe("WAAPI animations linked to a timeline", () => {
    test("follow it linearly without an easing of their own", () => {
        const element = document.createElement("div")
        attach(animateMini(element, { opacity: [0, 1] }))
        expect(timings[0].easing).toBe("linear")
    })

    test("keep their own easing", () => {
        const element = document.createElement("div")
        attach(animateMini(element, { opacity: [0, 1] }, { ease: "easeIn" }))
        expect(timings[0].easing).not.toBe("linear")
    })
})
