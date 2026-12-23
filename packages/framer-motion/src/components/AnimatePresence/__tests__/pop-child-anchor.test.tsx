import { act } from "react"
import { AnimatePresence, motion } from "../../.."
import { nextFrame } from "../../../gestures/__tests__/utils"
import { render } from "../../../jest.setup"

/**
 * The sides a popped element is pinned to. `anchorX` is a logical side, so
 * it's flipped in a right-to-left layout.
 */
describe("AnimatePresence popLayout anchor", () => {
    const pop = async (
        direction: "ltr" | "rtl",
        anchorX?: "left" | "right",
        anchorY?: "top" | "bottom"
    ) => {
        const Component = ({ isVisible }: { isVisible: boolean }) => (
            <AnimatePresence
                mode="popLayout"
                anchorX={anchorX}
                anchorY={anchorY}
            >
                {isVisible && (
                    <motion.div
                        style={{ width: "50px", height: "50px", direction }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.5 }}
                    />
                )}
            </AnimatePresence>
        )
        const { rerender, unmount } = render(<Component isVisible />)
        await nextFrame()
        await act(async () => rerender(<Component isVisible={false} />))

        const [{ style }] = Array.from(
            document.head.querySelectorAll("style")
        ).flatMap(({ sheet }) => Array.from(sheet!.cssRules) as CSSStyleRule[])
        const sides = ["left", "right", "top", "bottom"].filter((side) =>
            style.getPropertyValue(side)
        )
        unmount()
        expect(document.head.querySelector("style")).toBeNull()
        return sides
    }

    test("pins to the anchored sides", async () => {
        expect(await pop("ltr")).toEqual(["left", "top"])
        expect(await pop("ltr", "left", "bottom")).toEqual(["left", "bottom"])
        expect(await pop("ltr", "right")).toEqual(["right", "top"])
    })

    test("flips anchorX in a right-to-left layout", async () => {
        expect(await pop("rtl")).toEqual(["right", "top"])
        expect(await pop("rtl", "right")).toEqual(["left", "top"])
    })
})
