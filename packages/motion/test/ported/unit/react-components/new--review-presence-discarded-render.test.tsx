/**
 * Review R2: PresenceChild updates its exit bookkeeping (isPresent, which
 * registered children finished) during render. A render React discards
 * (here: a transition that suspends) marks the child present and resets
 * the children that already finished; the next committed render (still
 * exiting) resets them again, so their completions are lost and the
 * child is never removed.
 */
import "../../helpers/preload-features"
import { act, startTransition, Suspense, useState } from "react"
import { AnimatePresence, motion, MotionGlobalConfig } from "motion/react"
import { stepFrames } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

let promise: Promise<void> | null = null
let resolveSuspense = () => {}
const Suspender = ({ suspend }: { suspend: boolean }) => {
    if (suspend) {
        promise ||= new Promise<void>(
            (resolve) =>
                (resolveSuspense = () => {
                    promise = null
                    resolve()
                })
        )
        throw promise
    }
    return null
}

describe("AnimatePresence with a discarded concurrent render", () => {
    afterEach(() => {
        MotionGlobalConfig.useManualTiming = false
    })

    test("an exiting child is still removed after a transition that re-added it is abandoned", async () => {
        MotionGlobalConfig.useManualTiming = true
        let setShow: (v: boolean) => void = () => {}
        let setSuspend: (v: boolean) => void = () => {}

        const App = () => {
            const [show, s1] = useState(true)
            const [suspend, s2] = useState(false)
            setShow = s1
            setSuspend = s2
            return (
                <Suspense fallback={null}>
                    <AnimatePresence>
                        {show && (
                            <div key="a" data-testid="a">
                                <motion.div
                                    // jsdom reads opacity as 0, and an exit
                                    // to the current value ends at once.
                                    initial={{ opacity: 1 }}
                                    exit={{
                                        opacity: 0,
                                        transition: { duration: 0.05 },
                                    }}
                                />
                                <motion.span
                                    initial={{ opacity: 1 }}
                                    exit={{
                                        opacity: 0,
                                        transition: { duration: 0.5 },
                                    }}
                                />
                            </div>
                        )}
                    </AnimatePresence>
                    <Suspender suspend={suspend} />
                    <i data-testid="show">{String(show)}</i>
                </Suspense>
            )
        }

        const { queryByTestId } = render(<App />, false)
        await stepFrames(50)

        act(() => setShow(false))
        // The short exit finishes, the long one still runs
        await stepFrames(200)
        expect(queryByTestId("a")).not.toBeNull()

        // A transition re-adds the child but suspends: React discards it
        act(() =>
            startTransition(() => {
                setShow(true)
                setSuspend(true)
            })
        )
        // The user removes it again before the transition commits
        act(() => setShow(false))

        await stepFrames(1000)
        await act(async () => {
            resolveSuspense()
            await promise
        })
        await stepFrames(100)

        expect(queryByTestId("show")!.textContent).toBe("false")
        expect(queryByTestId("a")).toBeNull()
    })
})
