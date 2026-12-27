import { frame } from "../../frameloop"
import { motionValue } from "../../value"
import { paginate } from "../../value/paginate"
import { animateLayoutWithPoses as animateLayout } from "../layout-hook"
import { pose, type Arrangement } from "../pose"
import { dragPose as drag } from "../drag-pose"
import { pixelsPerUnit } from "../wheel-pose"

const pointer = (type: string, on: EventTarget, clientX: number) => {
    const e = new Event(type, { bubbles: true, cancelable: true })
    Object.assign(e, { isPrimary: true, button: 0, pointerId: 1, clientX, clientY: 0 })
    on.dispatchEvent(e)
}

const nextFrame = () =>
    new Promise<void>((resolve) => frame.postRender(() => resolve()))

const sleep = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms))

function collection(count = 4) {
    const parent = document.createElement("div")
    const cards = Array.from({ length: count }, (_, i) => {
        const card = document.createElement("div")
        card.id = "c" + i
        parent.appendChild(card)
        return card
    })
    document.body.appendChild(parent)
    return { parent, cards }
}

const x = (el: HTMLElement) =>
    parseFloat(el.style.transform.split("(")[1] || "0")
const scale = (el: HTMLElement) => {
    const m = el.style.transform.match(/scale\(([^)]+)\)/)
    return m ? parseFloat(m[1]) : 1
}
const order = (parent: HTMLElement) =>
    [...parent.children].map((el) => el.id).join(" ")

const row = (value = motionValue(0)): Arrangement => ({
    value,
    at: (i, p) => ({ x: (i - p) * 100 }),
})

let stops: VoidFunction[] = []
afterEach(() => {
    stops.forEach((stop) => stop())
    stops = []
    document.body.innerHTML = ""
})

describe("layout.items()", () => {
    test("reorders at once, in the arrangement and the DOM", () => {
        const { parent, cards } = collection()
        const layout = pose(cards, row())
        stops.push(layout.stop)
        const [a, b, c, d] = cards
        layout.items([d, b, a, c])
        expect(layout.elements).toEqual([d, b, a, c])
        expect(order(parent)).toBe("c3 c1 c0 c2")
        expect(x(d)).toBe(0)
        expect(x(c)).toBe(300)
    })

    test("tells subscribers about new members", () => {
        const { cards } = collection(3)
        const layout = pose(cards, row())
        stops.push(layout.stop)
        const calls: [HTMLElement[], HTMLElement[]][] = []
        layout.on("items", (next, previous) => calls.push([next, previous]))
        layout.items([...cards])
        expect(calls.length).toBe(0)
        layout.items([cards[2], cards[0]])
        expect(calls).toEqual([[[cards[2], cards[0]], cards]])
    })

    test("removes at once: out of the DOM, styles given back", () => {
        const { parent, cards } = collection()
        cards[1].style.opacity = "0.5"
        const layout = pose(cards, row())
        stops.push(layout.stop)
        layout.items([cards[0], cards[2], cards[3]])
        expect(cards[1].isConnected).toBe(false)
        expect(cards[1].style.transform).toBe("")
        expect(cards[1].style.opacity).toBe("0.5")
        expect(order(parent)).toBe("c0 c2 c3")
        expect(x(cards[2])).toBe(100)
    })

    test("adds detached elements to the parent, in order", () => {
        const { parent, cards } = collection(2)
        const layout = pose(cards, row())
        stops.push(layout.stop)
        const extra = document.createElement("div")
        extra.id = "new"
        layout.items([cards[0], extra, cards[1]])
        expect(order(parent)).toBe("c0 new c1")
        expect(x(extra)).toBe(100)
        expect(x(cards[1])).toBe(200)
    })

    test("rejects elements of another parent", () => {
        const { cards } = collection(2)
        const layout = pose(cards, row())
        stops.push(layout.stop)
        const elsewhere = document.createElement("div")
        document.body.appendChild(elsewhere).appendChild(
            document.createElement("i")
        )
        expect(() =>
            layout.items([cards[0], elsewhere.firstElementChild!])
        ).toThrow()
    })

    test("pages from a count follow the item in view", () => {
        const { cards } = collection(5)
        const pages = paginate(2, { count: 5 })
        const layout = pose(cards, row(pages))
        stops.push(layout.stop)
        const [a, b, c, d, e] = cards
        // Reorder: c stays in view, now at index 0.
        layout.items([c, a, b, d, e])
        expect(pages.get()).toBe(0)
        expect(x(c)).toBe(0)
        // Remove c: the item that takes its place is in view.
        layout.items([a, b, d, e])
        expect(pages.count).toBe(4)
        expect(pages.get()).toBe(0)
        // Remove the last items: the page stays within the count.
        pages.jump(3)
        layout.items([a, b])
        expect(pages.count).toBe(2)
        expect(pages.get()).toBe(1)
        expect(pages.stops).toEqual([0, 1])
    })

    test("focus picks the item to keep in view", () => {
        const { cards } = collection(4)
        const pages = paginate(0, { count: 4 })
        const layout = pose(cards, row(pages))
        stops.push(layout.stop)
        const extra = document.createElement("div")
        layout.items([...cards, extra], { focus: extra })
        expect(pages.count).toBe(5)
        expect(pages.get()).toBe(4)
    })

    test("a window onto a longer collection passes the full index", () => {
        const { cards } = collection(3)
        const seen: number[] = []
        const layout = pose(cards, {
            value: motionValue(0),
            at: (i) => (seen.push(i), { x: i * 10 }),
        })
        stops.push(layout.stop)
        seen.length = 0
        layout.items(cards, { first: 100 })
        expect(layout.first).toBe(100)
        expect(seen).toEqual([100, 101, 102])
        expect(x(cards[2])).toBe(1020)
    })

    test("in animateLayout, removed items exit, then leave the DOM", async () => {
        const { parent, cards } = collection(3)
        const layout = pose(cards, row())
        stops.push(layout.stop)
        const [a, b, c] = cards
        await animateLayout(() => layout.items([a, c]), { duration: 0.2 })
        // Out of the order at once, still shown, out of the way.
        expect(layout.elements).toEqual([a, c])
        expect(b.isConnected).toBe(true)
        expect(b.inert).toBe(true)
        expect(b.style.position).toBe("absolute")
        expect(b.style.pointerEvents).toBe("none")
        expect(x(b)).toBe(100)
        await sleep(100)
        await nextFrame()
        const opacity = parseFloat(b.style.opacity)
        expect(opacity).toBeGreaterThan(0)
        expect(opacity).toBeLessThan(1)
        expect(scale(b)).toBeLessThan(1)
        // c moves from 200 to 100 at the same time.
        expect(x(c)).toBeGreaterThan(100)
        expect(x(c)).toBeLessThan(200)
        await sleep(200)
        await nextFrame()
        expect(b.isConnected).toBe(false)
        expect(b.style.position).toBe("")
        expect(b.inert).toBeFalsy()
        expect(order(parent)).toBe("c0 c2")
        expect(x(c)).toBe(100)
    })

    test("in animateLayout, new items enter", async () => {
        const { cards } = collection(2)
        const layout = pose(cards, row())
        stops.push(layout.stop)
        const extra = document.createElement("div")
        await animateLayout(() => layout.items([cards[0], extra, cards[1]]), {
            duration: 0.2,
        })
        expect(extra.style.opacity).toBe("0")
        expect(scale(extra)).toBeCloseTo(0.85)
        await sleep(100)
        await nextFrame()
        expect(parseFloat(extra.style.opacity)).toBeGreaterThan(0)
        await sleep(200)
        await nextFrame()
        expect(extra.style.opacity).toBe("")
        expect(scale(extra)).toBe(1)
        expect(x(extra)).toBe(100)
    })

    test("custom enter and exit poses", async () => {
        const { cards } = collection(2)
        const layout = pose(cards, row())
        stops.push(layout.stop)
        const extra = document.createElement("div")
        await animateLayout(
            () =>
                layout.items([cards[0], extra], {
                    enter: { y: -40, opacity: 0 },
                    exit: { y: 40, opacity: 0 },
                }),
            { duration: 0.2 }
        )
        expect(extra.style.transform).toBe("translate(100px, -40px)")
        await sleep(300)
        await nextFrame()
        expect(cards[1].isConnected).toBe(false)
        expect(extra.style.transform).toBe("translate(100px, 0px)")
    })

    test("an item added back while it exits comes back from where it is", async () => {
        const { parent, cards } = collection(3)
        const layout = pose(cards, row())
        stops.push(layout.stop)
        const [a, b, c] = cards
        animateLayout(() => layout.items([a, c]), { duration: 0.4 })
        await sleep(150)
        await nextFrame()
        const fading = parseFloat(b.style.opacity)
        expect(fading).toBeLessThan(1)
        await animateLayout(() => layout.items([a, b, c]), { duration: 0.2 })
        expect(b.inert).toBeFalsy()
        expect(b.style.position).toBe("")
        // No jump: it starts where it was shown.
        expect(Math.abs(parseFloat(b.style.opacity) - fading)).toBeLessThan(
            0.15
        )
        await sleep(500)
        await nextFrame()
        expect(b.isConnected).toBe(true)
        expect(order(parent)).toBe("c0 c1 c2")
        expect(b.style.opacity).toBe("")
        expect(x(b)).toBe(100)
    })

    test("a new element with a leaving element's data-layout-id takes over", async () => {
        const { cards } = collection(2)
        cards[1].setAttribute("data-layout-id", "card")
        const layout = pose(cards, row())
        stops.push(layout.stop)
        const replacement = document.createElement("div")
        replacement.setAttribute("data-layout-id", "card")
        await animateLayout(() => layout.items([cards[0], replacement]), {
            duration: 0.2,
        })
        expect(cards[1].isConnected).toBe(false)
        // It neither fades nor scales in.
        expect(parseFloat(replacement.style.opacity)).toBe(1)
        expect(scale(replacement)).toBe(1)
        expect(x(replacement)).toBe(100)
    })

    test("a CSS-placed collection filters with presence too", async () => {
        const { parent, cards } = collection(3)
        const layout = pose(cards)
        stops.push(layout.stop)
        await animateLayout(() => layout.items([cards[0], cards[2]]), {
            duration: 0.2,
        })
        expect(cards[1].style.position).toBe("absolute")
        await sleep(300)
        await nextFrame()
        expect(cards[1].isConnected).toBe(false)
        expect(order(parent)).toBe("c0 c2")
        expect(layout.arrangement).toBeUndefined()
        expect(cards[2].style.transform).toBe("")
    })

    test("stop() ends exits", async () => {
        const { cards } = collection(2)
        const layout = pose(cards, row())
        await animateLayout(() => layout.items([cards[0]]), { duration: 1 })
        layout.stop()
        expect(cards[1].isConnected).toBe(false)
    })

    test("a drag keeps hold of its item while a window moves under it", () => {
        const { parent, cards } = collection(5)
        const pages = paginate(2, { count: 1000 })
        const layout = pose(cards, row(pages))
        stops.push(layout.stop, drag(layout, { momentum: false }))
        let first = 0
        const extra = () => {
            const el = document.createElement("div")
            el.id = "x" + Math.random()
            return el
        }
        // Keep five cards around the page, as a virtual list would.
        pages.on("change", (v) => {
            const start = Math.max(0, Math.round(v) - 2)
            if (start === first) return
            const next = layout.elements.slice(start - first)
            while (next.length < 5) next.push(extra())
            first = start
            layout.items(next.slice(0, 5), { first: start })
        })
        // Grab the card in view (index 2, at the slot) and drag left.
        pointer("pointerdown", cards[2], 0)
        const seen: number[] = []
        for (let x = -10; x >= -600; x -= 10) {
            pointer("pointermove", window, x)
            seen.push(pages.get())
        }
        pointer("pointerup", window, -600)
        // 10 px moves 0.1 page, and never more.
        for (let i = 1; i < seen.length; i++) {
            expect(Math.abs(seen[i] - seen[i - 1])).toBeLessThan(0.15)
        }
        expect(pages.get()).toBeCloseTo(8, 1)
        expect(parent.children.length).toBe(5)
    })

    test("wheel measures the item in view, not one by local index", () => {
        const { cards } = collection(3)
        const pages = paginate(500, { count: 1000 })
        const layout = pose(cards, {
            value: pages,
            // Only items near the page are shown.
            at: (i, p) => (Math.abs(i - p) > 0.7 ? null : { x: (i - p) * 100 }),
        })
        stops.push(layout.stop)
        layout.items(cards, { first: 499 })
        pages.jump(499.6)
        expect(pixelsPerUnit(layout)).toBeCloseTo(-100, 3)
    })

    test("the same members during a page change don't stop it", async () => {
        const { cards } = collection(5)
        const pages = paginate(0, { count: 5 })
        const layout = pose(cards, row(pages))
        stops.push(layout.stop)
        pages.goTo(4, { duration: 0.3, ease: "linear" })
        await sleep(100)
        const before = pages.get()
        expect(before).toBeGreaterThan(0.2)
        layout.items([...cards])
        expect(pages.get()).toBeCloseTo(before, 5)
        expect(pages.isAnimating()).toBe(true)
        await sleep(300)
        expect(pages.get()).toBe(4)
    })

    test("a reorder during a page change carries the page on", async () => {
        const { cards } = collection(5)
        const pages = paginate(0, { count: 5 })
        const layout = pose(cards, row(pages))
        stops.push(layout.stop)
        const [a, b, c, d, e] = cards
        pages.goTo(3, { duration: 0.3, ease: "linear" })
        await sleep(100)
        const before = pages.get()
        // Heading for d: move a new card in front, d is now at 4.
        layout.items([e, a, b, c, d])
        expect(pages.get()).toBeCloseTo(before + 1, 5)
        expect(pages.isAnimating()).toBe(true)
        await sleep(800)
        expect(pages.get()).toBe(4)
        expect(layout.elements[4]).toBe(d)
    })

    test("an empty pose fills with items()", async () => {
        const { parent, cards } = collection(3)
        const pages = paginate(0, { count: 1 })
        const layout = pose([], row(pages))
        stops.push(layout.stop)
        expect(layout.elements).toEqual([])
        layout.items(cards)
        expect(layout.parent).toBe(parent)
        expect(pages.count).toBe(3)
        expect(x(cards[2])).toBe(200)
    })

    test("pose() and pose(arrangement) start empty", () => {
        const { parent, cards } = collection(2)
        const bare = pose()
        stops.push(bare.stop)
        expect(bare.elements).toEqual([])
        bare.items(cards)
        expect(bare.parent).toBe(parent)
        expect(bare.arrangement).toBeUndefined()

        const other = collection(2)
        const pages = paginate(0, { count: 1 })
        const shelf = pose(row(pages))
        stops.push(shelf.stop)
        shelf.items(other.cards)
        expect(pages.count).toBe(2)
        expect(x(other.cards[1])).toBe(100)

        // A selector is still elements.
        other.parent.id = "sel"
        const selected = pose("#sel > div")
        stops.push(selected.stop)
        expect(selected.elements.length).toBe(2)
    })

    test("detached items into an empty pose need a parent", () => {
        const layout = pose([], row())
        stops.push(layout.stop)
        expect(() => layout.items([document.createElement("div")])).toThrow()
    })

    test("undo during a CSS layout animation hands back to CSS", async () => {
        const { cards } = collection(3)
        const layout = pose(cards)
        stops.push(layout.stop)
        animateLayout(() => layout.items([cards[0], cards[2]]), { duration: 0.3 })
        await sleep(100)
        await animateLayout(() => layout.items(cards), { duration: 0.2 })
        await sleep(400)
        await nextFrame()
        expect(layout.arrangement).toBeUndefined()
        cards.forEach((c) => {
            expect(c.style.transform).toBe("")
            expect(c.style.opacity).toBe("")
            expect(c.isConnected).toBe(true)
        })
    })
})

