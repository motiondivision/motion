/**
 * Review R3: layout work at scale when many layout children of one
 * AnimatePresence exit together. Each exiting node's unmount queues a
 * snapshot of every other node of the presence (Measure
 * componentWillUnmount), so n exits do about n * n / 2 node visits.
 *
 * Counted through Set.prototype.forEach callbacks: the work for 4x the
 * exiting nodes should be about 4x, not 16x.
 */
import "../../helpers/preload-features"
import { act, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { stepFrames } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

let setShown: (shown: boolean) => void

function List({ count }: { count: number }) {
    const [shown, set] = useState(true)
    setShown = set
    const items = []
    if (shown) {
        for (let i = 0; i < count; i++) {
            items.push(
                <motion.div
                    key={i}
                    layout
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.01 }}
                />
            )
        }
    }
    return <AnimatePresence>{items}</AnimatePresence>
}

const countVisits = async (fn: () => Promise<void> | void) => {
    const proto = Set.prototype
    const original = proto.forEach
    let visits = 0
    proto.forEach = function (this: Set<any>, callback: any, thisArg?: any) {
        return original.call(
            this,
            (...args: any[]) => {
                visits++
                return callback.apply(thisArg, args)
            },
            thisArg
        )
    }
    try {
        await fn()
    } finally {
        proto.forEach = original
    }
    return visits
}

const exitVisits = async (count: number) => {
    const { container, unmount } = render(<List count={count} />)
    await stepFrames(5)
    const visits = await countVisits(async () => {
        await act(async () => setShown(false))
        for (let i = 0; i < 20 && container.querySelector("div"); i++) {
            await act(async () => {
                await stepFrames(5)
            })
        }
    })
    expect(container.querySelector("div")).toBeNull()
    unmount()
    return visits
}

test("many layout children exiting together do linear work", async () => {
    const small = await exitVisits(100)
    const large = await exitVisits(400)
    expect(large).toBeLessThan(6 * small + 100)
})
