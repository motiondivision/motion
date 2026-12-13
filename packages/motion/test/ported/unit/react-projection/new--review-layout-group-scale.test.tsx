/**
 * Review R3: layout work at scale inside a LayoutGroup.
 *
 * Every layout node that renders calls `group.dirty()`, which queues a
 * snapshot of every node in the group, and every node that unmounts calls
 * `group.remove()`, which does the same. A group of n nodes that renders
 * (or unmounts) together does n * n node visits: 1,000,000 for 1,000 items.
 *
 * Counted here through Set.prototype.forEach callbacks (the group's node
 * set): the work for 4x the nodes should be about 4x, not 16x.
 */
import "../../helpers/preload-features"
import { act, useState } from "react"
import { LayoutGroup, motion } from "motion/react"
import { stepFrames } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

let setTick: (n: number) => void

function List({ count, group = true }: { count: number; group?: boolean }) {
    const [tick, set] = useState(0)
    setTick = set
    const items = []
    for (let i = 0; i < count; i++) {
        items.push(<motion.div key={i} layout data-tick={tick} />)
    }
    return group ? <LayoutGroup>{items}</LayoutGroup> : <div>{items}</div>
}

/**
 * Callbacks run by Set.prototype.forEach during `fn`.
 */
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

const rerenderVisits = async (count: number, group = true) => {
    const { unmount } = render(<List count={count} group={group} />)
    await stepFrames(5)
    const visits = await countVisits(() => act(async () => setTick(1)))
    await stepFrames(5)
    unmount()
    return visits
}

const unmountVisits = async (count: number, group = true) => {
    const { unmount } = render(<List count={count} group={group} />)
    await stepFrames(5)
    const visits = await countVisits(() => act(async () => unmount()))
    await stepFrames(5)
    return visits
}

describe("LayoutGroup at scale", () => {
    test("control: without a LayoutGroup the same work is linear", async () => {
        const small = await rerenderVisits(100, false)
        const large = await rerenderVisits(400, false)
        expect(large).toBeLessThan(6 * small + 100)
        const smallUnmount = await unmountVisits(100, false)
        const largeUnmount = await unmountVisits(400, false)
        expect(largeUnmount).toBeLessThan(6 * smallUnmount + 100)
    })

    test("re-rendering a group does work linear in its size", async () => {
        const small = await rerenderVisits(100)
        const large = await rerenderVisits(400)
        expect(large).toBeLessThan(6 * small + 100)
    })

    test("unmounting a group does work linear in its size", async () => {
        const small = await unmountVisits(100)
        const large = await unmountVisits(400)
        expect(large).toBeLessThan(6 * small + 100)
    })
})
