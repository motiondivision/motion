import { animate } from "motion/mini"

const createMock = () => {
    const animation: any = {
        playState: "running",
        playbackRate: 1,
        currentTime: 0,
        onfinish: null,
        cancel: vi.fn(() => (animation.playState = "idle")),
        play: vi.fn(),
        pause: vi.fn(),
        finish: vi.fn(() => animation.onfinish?.()),
        commitStyles: vi.fn(),
    }
    return animation
}

describe("mini animate()", () => {
    let mocks: any[]
    beforeEach(() => {
        mocks = []
        Element.prototype.animate = vi.fn(() => {
            const mock = createMock()
            mocks.push(mock)
            return mock
        }) as any
    })
    afterEach(() => {
        ;(Element.prototype as any).animate = undefined
    })

    test("adds px to numbers and commits the final keyframe", () => {
        const div = document.createElement("div")
        animate(div, { width: [100, 200], opacity: [0, 1] }, { duration: 1 })
        const [keyframes, options] = (Element.prototype.animate as any).mock
            .calls[0]
        expect(keyframes.width).toEqual(["100px", "200px"])
        expect(options.duration).toBe(1000)
        mocks.forEach((mock) => mock.onfinish())
        expect(div.style.width).toBe("200px")
        expect(div.style.opacity).toBe("1")
        expect(mocks[0].cancel).toHaveBeenCalled()
    })

    test("reads the current value for a single keyframe", () => {
        const div = document.createElement("div")
        div.style.opacity = "0.25"
        document.body.appendChild(div)
        animate(div, { opacity: 1 })
        const [keyframes] = (Element.prototype.animate as any).mock.calls[0]
        expect(keyframes.opacity).toEqual(["0.25", 1])
        div.remove()
    })

    test("ends on the first keyframe after an even number of reversed iterations", () => {
        const div = document.createElement("div")
        animate(
            div,
            { opacity: [0.2, 0.5] },
            { repeat: 1, repeatType: "reverse" }
        ).complete()
        expect(div.style.opacity).toBe("0.2")
    })

    test("a new animation of a value replaces the one playing it", async () => {
        const div = document.createElement("div")
        const first = animate(div, { opacity: [0, 1] }, { duration: 1 })
        animate(div, { opacity: [1, 0] }, { duration: 1 })
        expect(mocks[0].cancel).toHaveBeenCalled()
        expect(mocks[0].onfinish).toBeNull()
        first.play()
        expect(mocks[0].play).not.toHaveBeenCalled()
        mocks[1].onfinish()
        expect(div.style.opacity).toBe("0")
    })

    test("finished resolves once every value finished, not on stop or cancel", async () => {
        const div = document.createElement("div")
        const animation = animate(div, { opacity: [0, 1], width: [0, 1] })
        let resolved = false
        animation.then(() => (resolved = true))
        mocks[0].onfinish()
        await Promise.resolve()
        expect(resolved).toBe(false)
        mocks[1].onfinish()
        await animation
        expect(resolved).toBe(true)
        expect(animation.state).toBe("finished")

        const stopped = animate(div, { opacity: [0, 1] })
        let stopResolved = false
        stopped.then(() => (stopResolved = true))
        stopped.stop()
        await new Promise((r) => setTimeout(r, 10))
        expect(stopResolved).toBe(false)
    })
})
