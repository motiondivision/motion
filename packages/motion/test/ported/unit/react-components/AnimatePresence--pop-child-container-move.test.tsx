// Ported from packages/framer-motion/src/components/AnimatePresence/__tests__/pop-child-container-move.test.tsx
import "../../helpers/preload-features"
import { act, createRef } from "react"
import { render } from "@testing-library/react"
import { AnimatePresence, motion } from "motion/react"
import { nextFrame } from "../../helpers/frame-utils"

const getPopRule = () => {
    for (const style of Array.from(document.head.querySelectorAll("style"))) {
        for (const rule of Array.from(style.sheet?.cssRules ?? [])) {
            if (rule.cssText.includes("data-motion-pop-id")) {
                return (rule as CSSStyleRule).style
            }
        }
    }
}

/**
 * Regression test for #2348.
 *
 * PopChild pins the popped element to its offsetParent's edges. If popping
 * the element out of the layout moves the offsetParent (a bottom-anchored or
 * centred container shrinking around its remaining children), the element
 * moved with it. JSDOM has no layout, so the move is mocked: once popped, the
 * element is laid out `drop` pixels lower than before.
 */
describe("AnimatePresence popLayout when popping moves the container", () => {
    const { getBoundingClientRect } = HTMLElement.prototype

    afterEach(() => {
        HTMLElement.prototype.getBoundingClientRect = getBoundingClientRect
    })

    async function popWithDrop(drop: number, anchorY?: "top" | "bottom") {
        HTMLElement.prototype.getBoundingClientRect = function () {
            const top =
                this.dataset?.testid === "item"
                    ? 100 + (this.dataset.motionPopId ? drop : 0)
                    : 0
            return { left: 20, top } as DOMRect
        }

        const ref = createRef<HTMLDivElement>()

        const Component = ({ isVisible }: { isVisible: boolean }) => (
            <AnimatePresence mode="popLayout" anchorY={anchorY}>
                {isVisible && (
                    <motion.div
                        ref={ref}
                        data-testid="item"
                        style={{ width: "50px", height: "50px" }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.5 }}
                    />
                )}
            </AnimatePresence>
        )

        const { rerender, unmount } = render(<Component isVisible />)
        await nextFrame()

        await act(async () => {
            rerender(<Component isVisible={false} />)
        })

        expect(ref.current!.dataset.motionPopId).toBeDefined()
        const rule = getPopRule()!
        unmount()
        return rule
    }

    test("offsets the popped element back to where it was", async () => {
        const rule = await popWithDrop(70)
        expect(rule.getPropertyValue("top")).toBe("-70px")
        expect(rule.getPropertyPriority("top")).toBe("important")
    })

    test("offsets a bottom-anchored popped element back to where it was", async () => {
        const rule = await popWithDrop(70, "bottom")
        // offsetParent height (0) - height (50) - offsetTop (0) + 70
        expect(rule.getPropertyValue("bottom")).toBe("20px")
    })

    test("leaves the popped element in place if the container didn't move", async () => {
        const rule = await popWithDrop(0)
        expect(rule.getPropertyValue("top")).toBe("0px")
    })

    test("measures every popped element before correcting any", async () => {
        const log: string[] = []
        const { deleteRule } = CSSStyleSheet.prototype

        HTMLElement.prototype.getBoundingClientRect = function () {
            if (this.dataset?.testid !== "item")
                return { left: 0, top: 0 } as DOMRect
            log.push("read")
            return {
                left: 20,
                top: this.dataset.motionPopId ? 170 : 100,
            } as DOMRect
        }
        CSSStyleSheet.prototype.deleteRule = function (index: number) {
            log.push("write")
            return deleteRule.call(this, index)
        }

        const Component = ({ isVisible }: { isVisible: boolean }) => (
            <AnimatePresence mode="popLayout">
                {isVisible &&
                    [0, 1, 2].map((i) => (
                        <motion.div
                            key={i}
                            data-testid="item"
                            style={{ width: "50px", height: "50px" }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.5 }}
                        />
                    ))}
            </AnimatePresence>
        )

        const { rerender, unmount } = render(<Component isVisible />)
        await nextFrame()
        log.length = 0

        await act(async () => {
            rerender(<Component isVisible={false} />)
        })

        CSSStyleSheet.prototype.deleteRule = deleteRule
        unmount()

        // Each popped element is measured before and after popping, then
        // all three are corrected: no write sits between two reads.
        expect(log).toEqual([
            ...Array(6).fill("read"),
            ...Array(3).fill("write"),
        ])
    })
})
