/**
 * Review R3: Reorder at scale.
 *
 * `shownItems(g)` filters the group's items with `values.includes` and
 * sorts them with a `values.indexOf` comparator (O(n^2 log n)). It runs
 * from `stopOf(g)` in every Item render (`tabIndexOf`), in every Item's
 * mount and unmount effect (`applyStops`), and in every drag frame
 * (`dragItem`). Mounting a group of n items costs about n^3 array scans.
 *
 * Counted here as Array.prototype.includes / indexOf calls: mounting 4x
 * the items should cost about 4x, not 16x or more.
 */
import "../../helpers/preload-features"
import { act } from "react"
import { Reorder } from "motion/react"
import { render } from "../../helpers/jest-setup"

function List({ count }: { count: number }) {
    const values = Array.from({ length: count }, (_, i) => i)
    return (
        <Reorder.Group axis="y" values={values} onReorder={() => {}}>
            {values.map((v) => (
                <Reorder.Item key={v} value={v} />
            ))}
        </Reorder.Group>
    )
}

const countScans = async (fn: () => Promise<void> | void) => {
    const proto = Array.prototype as any
    const { includes, indexOf } = proto
    let calls = 0
    proto.includes = function (...args: any[]) {
        calls++
        return includes.apply(this, args)
    }
    proto.indexOf = function (...args: any[]) {
        calls++
        return indexOf.apply(this, args)
    }
    try {
        await fn()
    } finally {
        proto.includes = includes
        proto.indexOf = indexOf
    }
    return calls
}

const mountScans = async (count: number) => {
    let unmount!: VoidFunction
    const calls = await countScans(async () => {
        await act(async () => {
            unmount = render(<List count={count} />).unmount
        })
    })
    unmount()
    return calls
}

test("mounting a Reorder.Group does work linear in its size", async () => {
    const small = await mountScans(50)
    const large = await mountScans(200)
    expect(large).toBeLessThan(6 * small + 100)
})
