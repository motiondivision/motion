import { frame, frameData, scroll } from "motion"

const measure = (name: string) => {
    let value = 0
    Object.defineProperty(document.documentElement, name, {
        get: () => value,
        set: () => {},
        configurable: true,
    })
    return (v: number) => (value = v)
}

Object.defineProperty(document, "scrollingElement", {
    value: document.documentElement,
    configurable: true,
})
const setClientHeight = measure("clientHeight")
const setScrollHeight = measure("scrollHeight")
const setScrollTop = measure("scrollTop")

const fireScroll = (y: number) => {
    setScrollTop(y)
    window.dispatchEvent(new window.Event("scroll"))
    return new Promise((resolve) => frame.postRender(resolve))
}

describe("scroll() offsets without a target", () => {
    test("a single length is that far into the scroll", async () => {
        setClientHeight(1000)
        setScrollHeight(5000)
        let progress = -1
        let offsets: number[] = []
        const stop = scroll(
            (p, info) => {
                progress = p
                offsets = [...info.y.offset]
            },
            { offset: ["1000px", "2000px"] }
        )
        await fireScroll(1500)
        expect(offsets).toEqual([1000, 2000])
        expect(progress).toBeCloseTo(0.5)
        await fireScroll(500)
        expect(progress).toBe(0)
        stop()
    })

    test("a single fraction is that much of the scroll length", async () => {
        setClientHeight(1000)
        setScrollHeight(3000)
        let offsets: number[] = []
        const stop = scroll(
            (_p, info) => {
                offsets = [...info.y.offset]
            },
            { offset: [0.5, "100%"] }
        )
        await fireScroll(100)
        expect(offsets).toEqual([1000, 2000])
        stop()
    })
})

describe("scroll() callbacks", () => {
    test("run at most once per frame when the window resizes", async () => {
        setClientHeight(1000)
        setScrollHeight(3000)
        const timestamps: number[] = []
        const stop = scroll(() => timestamps.push(frameData.timestamp))
        await fireScroll(500)
        await fireScroll(600)
        setClientHeight(2000)
        window.dispatchEvent(new window.Event("resize"))
        await new Promise((resolve) => frame.postRender(resolve))
        expect(timestamps.length).toBeGreaterThan(1)
        expect(new Set(timestamps).size).toBe(timestamps.length)
        stop()
    })
})
