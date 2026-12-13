/**
 * Review R3: measure/write interleaving at scale.
 *
 * Each draggable with element constraints measures them in its own
 * `frame.read` callback (and again on every window resize):
 * `measureUntransformed()` writes `transform: none`, reads the box, then
 * writes the transform back. With many draggables the reads and writes
 * alternate once per element, so the browser lays out the page again for
 * every element (forced synchronous layout), inside the frame's read step.
 *
 * Batched, the writes for every element come first, then every read,
 * then the restores: a constant number of read/write switches.
 */
import { drag, frame } from "motion"

const nextFrame = () =>
    new Promise<void>((resolve) => frame.postRender(() => resolve()))

afterEach(() => {
    document.body.innerHTML = ""
})

/**
 * Records "w" for transform writes and "r" for box reads during `fn`, and
 * returns how many times a read follows a write.
 */
const countSwitches = async (fn: () => Promise<void>) => {
    const log: string[] = []
    const proto = CSSStyleDeclaration.prototype
    const descriptor = Object.getOwnPropertyDescriptor(proto, "transform")!
    const { getBoundingClientRect } = Element.prototype
    Object.defineProperty(proto, "transform", {
        ...descriptor,
        set(value) {
            log.push("w")
            descriptor.set!.call(this, value)
        },
    })
    Element.prototype.getBoundingClientRect = function () {
        log.push("r")
        return getBoundingClientRect.call(this)
    }
    try {
        await fn()
    } finally {
        Object.defineProperty(proto, "transform", descriptor)
        Element.prototype.getBoundingClientRect = getBoundingClientRect
    }
    let switches = 0
    for (let i = 1; i < log.length; i++) {
        log[i] === "r" && log[i - 1] === "w" && switches++
    }
    return switches
}

test("many draggables measure their constraints without layout thrashing", async () => {
    const container = document.body.appendChild(document.createElement("div"))
    const items: HTMLElement[] = []
    for (let i = 0; i < 20; i++) {
        items.push(container.appendChild(document.createElement("div")))
    }

    const switches = await countSwitches(async () => {
        drag(items, { constraints: container })
        await nextFrame()
    })

    expect(switches).toBeLessThanOrEqual(2)
})

test("a window resize re-measures many draggables without layout thrashing", async () => {
    const container = document.body.appendChild(document.createElement("div"))
    const items: HTMLElement[] = []
    for (let i = 0; i < 20; i++) {
        items.push(container.appendChild(document.createElement("div")))
    }
    drag(items, { constraints: container })
    await nextFrame()

    const switches = await countSwitches(async () => {
        window.dispatchEvent(new Event("resize"))
        await nextFrame()
    })

    expect(switches).toBeLessThanOrEqual(2)
})
