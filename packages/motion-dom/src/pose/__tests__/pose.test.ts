import { animateSingleValue } from "../../animation/animate/single-value"
import { frame, frameData } from "../../frameloop"
import { time } from "../../frameloop/sync-time"
import { dragPose as drag } from "../drag-pose"
import { wheelPose as wheel } from "../wheel-pose"
import { motionValue, type MotionValue } from "../../value"
import { paginate } from "../../value/paginate"
import { scopeMotion } from "../../scope"
import { animatePose } from "../animate-pose"
import { curve } from "../curve"
import { animateLayoutWithPoses as animateLayout } from "../layout-hook"
import { placePoint, project, unprojectPoint } from "../math"
import { pose, type Arrangement } from "../pose"
import { solve } from "../solve"
import { sphere } from "../sphere"
import { plane } from "../surface"

const nextFrame = () =>
    new Promise<void>((resolve) => frame.postRender(() => resolve()))

const sleep = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * JSDOM has no PointerEvent or layout: items share a slot at (0, 0) and
 * client points are the parent's own pixels.
 */
const pointer = (type: string, on: EventTarget, clientX: number, clientY = 0) => {
    const e = new Event(type, { bubbles: true, cancelable: true })
    Object.assign(e, { isPrimary: true, button: 0, pointerId: 1, clientX, clientY })
    on.dispatchEvent(e)
}

const scroll = (on: EventTarget, deltaX: number) => {
    const e = new Event("wheel", { bubbles: true, cancelable: true })
    Object.assign(e, { deltaX, deltaY: 0, deltaMode: 0 })
    on.dispatchEvent(e)
}

function collection(count = 8) {
    const parent = document.createElement("div")
    const cards = Array.from({ length: count }, () => {
        const card = document.createElement("div")
        parent.appendChild(card)
        return card
    })
    document.body.appendChild(parent)
    return { parent, cards }
}

/**
 * Every change a value publishes.
 */
function record(value: MotionValue<number>) {
    const changes: number[] = []
    value.on("change", (v) => changes.push(v))
    return changes
}

let stops: VoidFunction[] = []
afterEach(() => {
    stops.forEach((stop) => stop())
    stops = []
    document.body.innerHTML = ""
})

describe("solve()", () => {
    test("solves a linear arrangement in one step", () => {
        let calls = 0
        const sample = ([p]: number[]) => {
            calls++
            return { x: (3 - p) * 180, y: 0 }
        }
        const [p] = solve(sample, { x: -45, y: 0 }, [3])
        expect(p).toBeCloseTo(3.25, 6)
        expect(calls).toBeLessThan(8)
    })

    test("follows a curved path", () => {
        const sample = ([p]: number[]) => ({
            x: 200 * Math.sin(p),
            y: 100 * Math.cos(p),
        })
        const [p] = solve(sample, sample([0.7])!, [0.2])
        expect(p).toBeCloseTo(0.7, 3)
    })

    test("respects hard bounds", () => {
        const [p] = solve(([p]) => ({ x: p * 100, y: 0 }), { x: 900, y: 0 }, [0], [[0, 5]])
        expect(p).toBe(5)
    })
})

describe("math", () => {
    test("unprojectPoint inverts placePoint through a camera", () => {
        const pose = { x: 40, y: -10, z: -120, rotateY: 35, rotateX: -12, scale: 0.8 }
        const origin = { x: 300, y: 200 }
        const camera = { d: 800, x: 300, y: 200 }
        const screen = project(placePoint(pose, origin, 30, -20), camera)!
        const [u, v] = unprojectPoint(pose, origin, screen, camera)!
        expect(u).toBeCloseTo(30, 6)
        expect(v).toBeCloseTo(-20, 6)
    })
})

describe("pose()", () => {
    test("places items and follows every motion value it reads", async () => {
        const { cards } = collection(3)
        const pages = paginate(0, { count: 3 })
        const pitch = motionValue(100)
        const layout = pose(cards, {
            value: pages,
            at: (i, p) => ({ x: (i - p) * pitch.get() }),
        })
        stops.push(layout.stop)
        expect(cards[2].style.transform).toBe("translate(200px, 0px)")

        pitch.set(150)
        await nextFrame()
        expect(cards[2].style.transform).toBe("translate(300px, 0px)")

        pages.jump(1)
        await nextFrame()
        expect(cards[2].style.transform).toBe("translate(150px, 0px)")
    })

    test("pose(elements) leaves CSS in charge; remove() restores it; stop() releases", async () => {
        const { cards } = collection(2)
        cards[1].style.transform = "rotate(3deg)"
        const x = motionValue(0)
        const layout = pose(cards)
        expect(cards[1].style.transform).toBe("rotate(3deg)")

        layout.set({ value: x, at: (i, p) => ({ x: i * 10 + p }) })
        expect(cards[1].style.transform).toBe("translate(10px, 0px)")

        layout.remove()
        expect(cards[1].style.transform).toBe("rotate(3deg)")
        x.set(50)
        await nextFrame()
        expect(cards[1].style.transform).toBe("rotate(3deg)")

        layout.set({ value: x, at: (i, p) => ({ x: i * 10 + p }) })
        expect(cards[1].style.transform).toBe("translate(60px, 0px)")

        layout.stop()
        expect(cards[1].style.transform).toBe("rotate(3deg)")
        expect((x as any).events?.change?.getSize() ?? 0).toBe(0)
    })

    test("a scope stops the layout and its gestures", () => {
        const { parent, cards } = collection(2)
        const x = motionValue(0)
        const scope = scopeMotion(parent, () => {
            const layout = pose(cards, { value: x, at: (_, p) => ({ x: p }) })
            drag(layout)
        })
        scope.stop()
        expect(cards[0].style.transform).toBe("")
        pointer("pointerdown", cards[0], 0)
        expect(x.holder).toBeUndefined()
    })
})

describe("drag(layout)", () => {
    const shelfOf = (pages: MotionValue<number>, pitch: MotionValue<number>, log?: number[]): Arrangement => ({
        value: pages,
        at(i, p) {
            log?.push(p)
            return { x: (i - p) * pitch.get() }
        },
    })
    const helixOf = (pages: MotionValue<number>, pitch: MotionValue<number>): Arrangement => ({
        value: pages,
        at(i, p) {
            const d = i - p
            return {
                x: d * pitch.get(),
                y: 100 * Math.sin(d),
                z: 150 * (Math.cos(d) - 1),
                rotateY: 25 * Math.sin(d),
            }
        },
    })

    test("acceptance: one accepted change per input sample, ownership kept across a change of arrangement", async () => {
        const { parent, cards } = collection(8)
        const pages = paginate(3, { count: 8 })
        const pitch = motionValue(180)
        const tried: number[] = []
        const committed: number[] = []
        const shelf: Arrangement = {
            value: pages,
            at(i, p) {
                tried.push(p)
                committed.push(pages.get())
                return { x: (i - p) * pitch.get() }
            },
        }
        const helix = helixOf(pages, pitch)

        const layout = pose(cards, shelf)
        stops.push(layout.stop, drag(layout), wheel(layout))
        const changes = record(pages)
        const pitchChanges = record(pitch)

        pointer("pointerdown", cards[3], 0)
        expect(pages.held).toBe(true)

        tried.length = committed.length = 0
        pointer("pointermove", document.body, -45)

        // The solver tried several candidate positions...
        expect(new Set(tried).size).toBeGreaterThan(2)
        // ...while the public value stayed at 3 throughout.
        expect(new Set(committed)).toEqual(new Set([3]))
        // Then it published exactly one change, to 3.25.
        expect(changes.length).toBe(1)
        expect(changes[0]).toBeCloseTo(3.25, 5)
        expect(pitchChanges).toEqual([])
        expect(pitch.get()).toBe(180)

        // Switch to the helix while the pointer is held.
        layout.set(helix)
        expect(pages.held).toBe(true)
        expect(pages.get()).toBeCloseTo(3.25, 5)

        // Buttons and the wheel can't take the value from the drag.
        const target = pages.target
        pages.next()
        pages.prev()
        scroll(parent, 300)
        await nextFrame()
        expect(pages.target).toBe(target)
        expect(pages.get()).toBeCloseTo(3.25, 5)

        // The same press carries on along the helix, without a jump.
        pointer("pointermove", document.body, -50)
        expect(pages.get()).toBeGreaterThan(3.25)
        expect(pages.get()).toBeLessThan(3.3)
        pointer("pointermove", document.body, -90)

        await sleep(120)
        pointer("pointerup", document.body, -90)
        expect(pages.held).toBe(false)
        await sleep(900)
        expect(pages.stops).toContain(pages.get())
        expect(pages.get()).toBe(pages.target)
    })

    test("a slow release settles on the nearest page", async () => {
        const { cards } = collection(8)
        const pages = paginate(3, { count: 8 })
        const layout = pose(cards, shelfOf(pages, motionValue(180)))
        stops.push(layout.stop, drag(layout))
        pointer("pointerdown", cards[3], 0)
        pointer("pointermove", document.body, -70)
        await sleep(150)
        pointer("pointerup", document.body, -70)
        await sleep(900)
        expect(pages.get()).toBe(3)
    })

    test("a fast flick projects its throw before choosing a page", async () => {
        const { cards } = collection(12)
        const pages = paginate(3, { count: 12 })
        const layout = pose(cards, shelfOf(pages, motionValue(180)))
        stops.push(layout.stop, drag(layout))
        /**
         * Pointer events 16ms apart on the gesture's clock, so a slow
         * test machine can't turn the flick into a pause.
         */
        const start = performance.now()
        time.set(start)
        pointer("pointerdown", cards[3], 0)
        for (let i = 1; i <= 4; i++) {
            time.set(start + 16 * i)
            pointer("pointermove", document.body, -60 * i)
        }
        time.set(start + 64)
        pointer("pointerup", document.body, -240)
        await sleep(1500)
        // Moved 240 px = 1.33 pages by hand; the throw carries it further.
        expect(pages.get()).toBeGreaterThanOrEqual(6)
        expect(Number.isInteger(pages.get())).toBe(true)
    })

    test("momentum: false still lands on a page within the limits", async () => {
        const { cards } = collection(4)
        const pages = paginate(1, { count: 4 })
        const layout = pose(cards, shelfOf(pages, motionValue(100)))
        stops.push(layout.stop, drag(layout, { momentum: false }))
        pointer("pointerdown", cards[1], 0)
        for (let i = 1; i <= 4; i++) {
            pointer("pointermove", document.body, -100 * i)
            await sleep(16)
        }
        // Past the last page, the elastic edge resists the pull.
        expect(pages.get()).toBeGreaterThan(3)
        expect(pages.get()).toBeLessThan(5)
        pointer("pointerup", document.body, -400)
        await sleep(900)
        expect(pages.get()).toBe(3)
    })

    test("grabbing mid-throw stops the throw without a jump", async () => {
        const { cards } = collection(12)
        const pages = paginate(0, { count: 12 })
        const layout = pose(cards, shelfOf(pages, motionValue(100)))
        stops.push(layout.stop, drag(layout))
        const started = time.now()
        animateSingleValue(pages, 10, { duration: 1, ease: "linear" })
        await sleep(300)
        const at = pages.get()
        expect(at).toBeGreaterThan(0)
        pointer("pointerdown", cards[0], 0)
        const elapsed = (performance.now() - started) / 1000
        expect(pages.isAnimating()).toBe(false)
        /**
         * Stopping catches up to the instant of the press, at 10 pages a
         * second, and never jumps back or on to the destination. Bounded
         * by the time since the start, so a slow machine can't fail it.
         */
        const caught = pages.get()
        expect(caught).toBeGreaterThanOrEqual(at)
        expect(caught).toBeLessThanOrEqual(10 * elapsed + 0.05)
        expect(caught).toBeLessThan(10)
        await sleep(100)
        expect(pages.get()).toBe(caught)
        pointer("pointerup", document.body, 0)
    })

    test("a press in a gap moves the nearest item with the pointer", () => {
        const { parent, cards } = collection(8)
        const pages = paginate(3, { count: 8 })
        const layout = pose(cards, shelfOf(pages, motionValue(180)))
        stops.push(layout.stop, drag(layout))
        // 80 px from item 3 at x = 0: a gap if items are narrower.
        pointer("pointerdown", parent, 80)
        pointer("pointermove", document.body, 80 - 90)
        expect(pages.get()).toBeCloseTo(3.5, 4)
        pointer("pointerup", document.body, -10)
    })

    test("keeps the grip when the geometry changes under a held pointer", async () => {
        const { cards } = collection(8)
        const pages = paginate(3, { count: 8 })
        const pitch = motionValue(180)
        const layout = pose(cards, shelfOf(pages, pitch))
        stops.push(layout.stop, drag(layout))
        pointer("pointerdown", cards[3], 10)
        pointer("pointermove", document.body, -80)
        // Item 3's grabbed point is at -80. Widen the spacing.
        pitch.set(240)
        // It's still under the pointer: (3 - p) * 240 + 10 = -80.
        expect(pages.get()).toBeCloseTo(3 + 90 / 240, 4)
        expect(pitch.get()).toBe(240)
        pointer("pointerup", document.body, -80)
    })

    test("a plane surface maps the pointer in proportion", () => {
        const { cards } = collection(8)
        const pages = paginate(3, { count: 8 })
        const pitch = motionValue(180)
        const layout = pose(cards, {
            ...helixOf(pages, pitch),
            surface: plane({ axis: "x", distance: pitch }),
        })
        stops.push(layout.stop, drag(layout))
        pointer("pointerdown", cards[3], 0)
        pointer("pointermove", document.body, -90, 300)
        expect(pages.get()).toBeCloseTo(3.5, 6)
        pointer("pointerup", document.body, -90)
    })

    test("stop() releases a held value", () => {
        const { cards } = collection(4)
        const pages = paginate(1, { count: 4 })
        const layout = pose(cards, shelfOf(pages, motionValue(100)))
        stops.push(drag(layout))
        pointer("pointerdown", cards[1], 0)
        expect(pages.held).toBe(true)
        layout.stop()
        expect(pages.held).toBe(false)
    })
})

describe("wheel(layout)", () => {
    test("scrolls by pixels along the front item's path", async () => {
        const { parent, cards } = collection(8)
        const x = motionValue(3)
        const layout = pose(cards, { value: x, at: (i, p) => ({ x: (i - p) * 200 }) })
        stops.push(layout.stop, wheel(layout))
        scroll(parent, 50)
        await nextFrame()
        expect(x.get()).toBeCloseTo(3.25, 4)
    })

    test("scrolls a sphere's focus, after a shelf on the same value", async () => {
        const { parent, cards } = collection(8)
        const x = motionValue(3)
        const layout = pose(cards, { value: x, at: (i, p) => ({ x: (i - p) * 200 }) })
        stops.push(layout.stop, wheel(layout))
        const globe = sphere({ count: 8, radius: 200, focus: x })
        layout.set(globe)
        scroll(parent, 75)
        await nextFrame()
        expect(x.get()).toBeCloseTo(3.5, 4)
    })
})

describe("animatePose()", () => {
    test("starts from what's shown and ends on the live arrangement", async () => {
        const { cards } = collection(3)
        const p = motionValue(0)
        const layout = pose(cards, { value: p, at: (i, v) => ({ x: (i - v) * 100 }) })
        stops.push(layout.stop)
        const spread = { value: p, at: (i: number, v: number) => ({ x: (i - v) * 300, y: 50 }) }
        const animation = animatePose(layout, spread, { duration: 0.2, travel: "all" })
        expect(cards[2].style.transform).toBe("translate(200px, 0px)")
        await sleep(100)
        const mid = new DOMMatrixReadOnlyStub(cards[2].style.transform)
        expect(mid.x).toBeGreaterThan(200)
        expect(mid.x).toBeLessThan(600)
        // The live value still moves the arrangement during the transition.
        p.set(1)
        await animation
        await nextFrame()
        expect(cards[2].style.transform).toBe("translate(300px, 50px)")
        expect(layout.transition).toBeUndefined()
    })
})

describe("animateLayout() with a pose", () => {
    test("animates posed items from where they're shown to a new arrangement", async () => {
        const { cards } = collection(3)
        const p = motionValue(0)
        const row = { value: p, at: (i: number, v: number) => ({ x: (i - v) * 100 }) }
        const spread = { value: p, at: (i: number, v: number) => ({ x: (i - v) * 300, y: 50 }) }
        const layout = pose(cards, row)
        stops.push(layout.stop)
        cards[2].setAttribute("data-layout", "")
        await animateLayout(() => layout.set(spread), { duration: 0.2 })
        // It starts where it was shown, not at the new arrangement.
        expect(cards[2].style.transform).toBe("translate(200px, 0px)")
        await sleep(100)
        const mid = new DOMMatrixReadOnlyStub(cards[2].style.transform)
        expect(mid.x).toBeGreaterThan(200)
        expect(mid.x).toBeLessThan(600)
        await sleep(200)
        expect(cards[2].style.transform).toBe("translate(600px, 50px)")
    })

    test("hands posed items back to CSS when the update removes the pose", async () => {
        const { cards } = collection(2)
        const layout = pose(cards, { at: (i) => ({ x: 40 + i }) })
        stops.push(layout.stop)
        await animateLayout(() => layout.remove(), { duration: 0.1 })
        expect(cards[0].style.transform).toBe("translate(40px, 0px)")
        expect(layout.arrangement).toBeDefined()
        await sleep(250)
        expect(layout.arrangement).toBeUndefined()
        expect(cards[0].style.transform).toBe("")
    })
})

describe("curve()", () => {
    test("measures a straight cubic and extrapolates past the ends", () => {
        const path = curve([
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 200, y: 0 },
            { x: 300, y: 0 },
        ])
        expect(path.length).toBeCloseTo(300, 3)
        expect(path.at(150).x).toBeCloseTo(150, 3)
        expect(path.at(-50).x).toBeCloseTo(-50, 3)
        expect(path.at(350).x).toBeCloseTo(350, 3)
    })

    test("turns continuously along a bend", () => {
        // A quarter circle: the tangent turns 90deg over its length.
        const k = 0.5523 * 100
        const path = curve([
            { x: 0, y: 0 },
            { x: k, y: 0 },
            { x: 100, y: 100 - k },
            { x: 100, y: 100 },
        ])
        const step = path.length / 400
        let previous = path.at(0).rotateZ!
        let largest = 0
        for (let d = step; d <= path.length; d += step) {
            const angle = path.at(d).rotateZ!
            largest = Math.max(largest, Math.abs(angle - previous))
            previous = angle
        }
        // 400 steps over 90deg is about 0.23deg each.
        expect(largest).toBeLessThan(0.5)
        expect(path.at(0).rotateZ).toBeCloseTo(0, 1)
        expect(path.at(path.length).rotateZ).toBeCloseTo(90, 1)
    })

    test("follows motion value control points", async () => {
        const end = motionValue(300)
        const path = curve([
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 200, y: 0 },
            { x: end, y: 0 },
        ])
        const { cards } = collection(1)
        const layout = pose(cards, { at: () => path.at(path.length) })
        stops.push(layout.stop)
        expect(cards[0].style.transform).toBe("translate(300px, 0px)")
        end.set(400)
        await nextFrame()
        expect(cards[0].style.transform).toBe("translate(400px, 0px)")
    })
})

describe("sphere()", () => {
    test("rotates the grabbed point with the pointer", () => {
        const { cards } = collection(12)
        const globe = sphere({ count: 12, radius: 200 })
        const layout = pose(cards, globe)
        stops.push(layout.stop, drag(layout))
        // Item 0 starts at the front of the sphere.
        expect(cards[0].style.transform).toContain("translate3d(0px, 0px, 200px)")
        pointer("pointerdown", cards[0], 0, 0)
        pointer("pointermove", document.body, 100, 0)
        const q = layout.read()
        expect(Math.hypot(...q)).toBeCloseTo(1, 6)
        const front = globe.at(0, q)!
        expect(front.x).toBeCloseTo(100, 3)
        pointer("pointerup", document.body, 100, 0)
    })

    test("follows a focus value: next() turns the next card to the front", async () => {
        const { cards } = collection(12)
        const pages = paginate(0, { count: 12 })
        const globe = sphere({ count: 12, radius: 200, focus: pages })
        const layout = pose(cards, globe)
        stops.push(layout.stop)
        pages.next({ duration: 0.05 })
        await sleep(800)
        expect(globe.at(1, layout.read())!.z).toBeCloseTo(200, 0)
        pages.goTo(5, { duration: 0.05 })
        await sleep(800)
        expect(globe.at(5, layout.read())!.z).toBeCloseTo(200, 0)
    })

    test("a turn by hand moves the focus to the card in front", () => {
        const { cards } = collection(12)
        const pages = paginate(0, { count: 12 })
        const globe = sphere({ count: 12, radius: 200, focus: pages })
        const layout = pose(cards, globe)
        stops.push(layout.stop)
        // Bring card 3 to the front, as a drag would, then let go.
        const front = globe.at(3, [1, 0, 0, 0])!
        const [x, y, z] = [front.x!, front.y!, front.z!].map((n) => n / 200)
        const axis = [y, -x, 0]
        const angle = Math.acos(z)
        const l = Math.hypot(...axis)
        const q = [Math.cos(angle / 2), ...axis.map((n) => (n / l) * Math.sin(angle / 2))]
        layout.values.forEach((v, i) => v.set(q[i]))
        globe.surface!.release!(layout, [0, 0, 0, 0])
        expect(globe.at(3, layout.read())!.z).toBeCloseTo(200, 0)
        expect(pages.target).toBe(3)
    })

    test("a slow throw keeps its speed as it spins on", async () => {
        const { cards } = collection(12)
        const globe = sphere({ count: 12, radius: 200 })
        const layout = pose(cards, globe)
        stops.push(layout.stop)
        // Turning about y at 0.8 rad/s: dq/dt = [0, 0, 0.4, 0].
        /**
         * The spin runs on frame time from the release, so measure against
         * the frame the angle was read in, not the wall clock.
         */
        const start = time.now()
        globe.surface!.release!(layout, [0, 0, 0.4, 0])
        await sleep(100)
        await nextFrame()
        const elapsed = (frameData.timestamp - start) / 1000
        const angle = 2 * Math.asin(layout.read()[2])
        // Still turning at close to 0.8 rad/s, not cut short.
        expect(angle).toBeGreaterThan(0.8 * elapsed * 0.6)
        expect(angle).toBeLessThan(0.8 * elapsed * 1.2)
        await new Promise((resolve) => setTimeout(resolve, 100))
        expect(2 * Math.asin(layout.read()[2])).toBeGreaterThan(angle)
    })
})

/**
 * Read translate(x, y) from a style string.
 */
class DOMMatrixReadOnlyStub {
    x: number
    constructor(transform: string) {
        this.x = parseFloat(transform.split("(")[1])
    }
}
