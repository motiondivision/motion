// Ported from packages/framer-motion/src/projection/__tests__/layout-id-change.test.tsx
import "../../helpers/preload-features"
import { createRef, StrictMode } from "react"
import { motion } from "motion/react"
import { nextFrame } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

describe("changing layoutId after mount (#1411)", () => {

    /**
     * With layoutCrossfade={false}, a new lead hides the previous one, as it
     * would usually be unmounting. One that keeps rendering without the
     * layoutId, or moves to another layoutId, must stay visible, whichever
     * order the two update in.
     */
    test.each([
        ["a", "b"],
        ["b", "a"],
    ])(
        "keeps an element visible after its layoutId moves to another (%s to %s)",
        async (from, to) => {
            const refs = {
                a: createRef<HTMLDivElement>(),
                b: createRef<HTMLDivElement>(),
            }
            const App = ({
                selected,
                other,
            }: {
                selected: string
                other?: string
            }) => (
                <>
                    {(["a", "b"] as const).map((id) => (
                        <motion.div
                            key={id}
                            ref={refs[id]}
                            layout
                            layoutCrossfade={false}
                            layoutId={selected === id ? "selected" : other}
                        />
                    ))}
                </>
            )
            const { rerender } = render(<App selected={from} />)
            const prev = refs[from as "a"].current!

            rerender(<App selected={to} />)
            await nextFrame()
            const visible = [prev.style.visibility]

            rerender(<App selected={from} />)
            await nextFrame()
            rerender(<App selected={to} other="other" />)
            await nextFrame()
            visible.push(prev.style.visibility)

            expect(visible).not.toContain("hidden")
        }
    )
})
