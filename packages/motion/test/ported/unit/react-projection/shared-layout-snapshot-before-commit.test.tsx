// Ported from packages/framer-motion/src/projection/__tests__/shared-layout-snapshot-before-commit.test.tsx
import "../../helpers/preload-features"
import { act, createRef, memo, Suspense } from "react"
import { frame, motion } from "motion/react"
import { render } from "../../helpers/jest-setup"

const itemHeight = 52

function box(top: number, height: number) {
    return {
        x: 0,
        y: top,
        top,
        left: 0,
        width: 100,
        height,
        right: 100,
        bottom: top + height,
        toJSON() {},
    } as DOMRect
}

/**
 * #content comes first and its height pushes the nav down. Each item is
 * itemHeight tall, and the indicator is a 4px bar along the bottom of its item.
 */
function rect(element: HTMLElement): DOMRect {
    const navTop =
        parseFloat(document.getElementById("content")?.style.height || "") ||
        0
    const item = element.closest<HTMLElement>("[data-index]")

    if (!item) return box(0, 0)

    const top = navTop + Number(item.dataset.index) * itemHeight
    return element === item ? box(top, itemHeight) : box(top + itemHeight - 4, 4)
}

const transition = { type: "tween", ease: "linear", duration: 10 } as const

function App({ selected }: { selected: number }) {
    return (
        <div>
            <div id="content" style={{ height: (selected + 1) * 100 }} />
            {[0, 1, 2].map((index) => (
                <div key={index} data-index={index}>
                    {selected === index && (
                        <motion.div
                            id="indicator"
                            layoutId="indicator"
                            transition={transition}
                        />
                    )}
                </div>
            ))}
        </div>
    )
}

async function nextFrame() {
    return new Promise<void>((resolve) => {
        frame.postRender(() => resolve())
    })
}

async function frames(count: number) {
    for (let i = 0; i < count; i++) await nextFrame()
}

/**
 * The indicator's current on-screen top: its layout plus its projection
 * transform.
 */
function visualTop() {
    const element = document.getElementById("indicator")!
    const translateY = parseFloat(element.style.transform.split(",")[1]) || 0
    return rect(element).top + translateY
}

describe("layoutId swap snapshots the outgoing element before React commits (#2514)", () => {
    beforeEach(() => {
        vi.spyOn(
            HTMLElement.prototype,
            "getBoundingClientRect"
        ).mockImplementation(function (this: HTMLElement) {
            return rect(this)
        })
    })

    afterEach(() => vi.restoreAllMocks())

    test("animates from where the outgoing element was on screen", async () => {
        const { rerender } = render(<App selected={0} />)
        await frames(2)

        const from = visualTop()
        expect(from).toBe(100 + itemHeight - 4)

        await act(async () => rerender(<App selected={2} />))
        await frames(2)

        // A 10s linear animation has barely started, so the indicator should
        // still be (almost) where the outgoing one was, not shifted down by
        // the 200px that #content grew by.
        expect(Math.abs(visualTop() - from)).toBeLessThan(5)
    })
})
