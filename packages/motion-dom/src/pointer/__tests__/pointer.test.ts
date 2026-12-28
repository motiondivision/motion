import { frame } from "../../frameloop"
import { pose, type PoseLayout } from "../../pose/pose"
import { motionValue } from "../../value"
import { hits, intersects, sweep } from "../hits"
import { trackHits, type PoseHit } from "../observe-hits"
import { corners } from "../../geometry/rendered"
import {
    pointer,
    type PointerSample,
    type PointerSegment,
    type PointerStream,
} from "../pointer"

const nextFrame = () =>
    new Promise<void>((resolve) => frame.postRender(() => resolve()))

/**
 * JSDOM has no PointerEvent or layout, so client points are the stage's
 * own pixels.
 */
function fire(
    type: string,
    on: EventTarget,
    clientX: number,
    clientY = 0,
    timeStamp = 0,
    coalesced?: { clientX: number; clientY: number; timeStamp: number }[]
) {
    const e = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(e, "timeStamp", { value: timeStamp })
    Object.assign(e, {
        isPrimary: true,
        button: 0,
        pointerId: 1,
        pressure: 0.5,
        clientX,
        clientY,
        getCoalescedEvents: coalesced
            ? () => coalesced.map((c) => ({ ...c, pressure: 0.5 }))
            : undefined,
    })
    on.dispatchEvent(e)
}

const sample = (x: number, y: number, time = 0): PointerSample => ({
    x,
    y,
    clientX: x,
    clientY: y,
    pointerId: 1,
    pressure: 0.5,
    time,
})

const segment = (
    [x0, y0]: number[],
    [x1, y1]: number[],
    t0 = 0,
    t1 = 10
): PointerSegment => ({ from: sample(x0, y0, t0), to: sample(x1, y1, t1) })

/**
 * Keys 40 wide, 100 tall, laid in a row by a pose, each slot at the
 * parent's origin.
 */
function keyboard(count = 5) {
    const stage = document.createElement("div")
    const keys = Array.from({ length: count }, () => {
        const key = document.createElement("div")
        Object.defineProperty(key, "offsetWidth", { value: 40 })
        Object.defineProperty(key, "offsetHeight", { value: 100 })
        stage.appendChild(key)
        return key
    })
    document.body.appendChild(stage)
    return { stage, keys }
}

let stops: VoidFunction[] = []
afterEach(() => {
    stops.forEach((stop) => stop())
    stops = []
    document.body.innerHTML = ""
})

describe("sweep()", () => {
    const square = (x: number, y = 0, size = 10) => [
        x,
        y,
        x + size,
        y,
        x + size,
        y + size,
        x,
        y + size,
    ]
    const entries = sweep()

    test("finds a moving point entering a still quad", () => {
        const q = square(10)
        const [t] = entries(q, q, { x: 0, y: 5 }, { x: 20, y: 5 })
        expect(t).toBeCloseTo(0.5)
    })

    test("starting inside isn't an entry", () => {
        const q = square(10)
        expect(entries(q, q, { x: 12, y: 5 }, { x: 30, y: 5 })).toEqual([])
    })

    test("a press inside enters at 0", () => {
        const q = square(10)
        expect(entries(q, q, { x: 12, y: 5 }, { x: 12, y: 5 }, true)).toEqual([
            0,
        ])
    })

    test("finds a quad moving through a still point", () => {
        const p = { x: 25, y: 5 }
        const [t] = entries(square(0), square(40), p, p)
        // The quad's leading edge, 10 to 50, reaches 25 a little over a third of the way
        expect(t).toBeCloseTo(15 / 40)
    })

    test("finds a quad that passes wholly through a point within one step", () => {
        const p = { x: 25, y: 5 }
        // Neither end of the step has the point inside
        expect(entries(square(0), square(100), p, p)).toHaveLength(1)
    })

    test("finds a point and quad crossing while both move", () => {
        // Moving towards each other: point 0 -> 40, quad 40 -> 0
        const [t] = entries(
            square(40),
            square(0),
            { x: 0, y: 5 },
            { x: 40, y: 5 }
        )
        expect(t).toBeCloseTo(0.5)
    })

    test("finds a rotating quad sweeping a point", () => {
        // A 20 x 4 bar about the origin, turned from 0 to 90deg
        const bar = (deg: number) => {
            const r = (deg * Math.PI) / 180
            const c = Math.cos(r)
            const s = Math.sin(r)
            return [
                [-10, -2],
                [10, -2],
                [10, 2],
                [-10, 2],
            ].flatMap(([x, y]) => [x * c - y * s, x * s + y * c])
        }
        // Corners move in straight lines between samples, so sample finely
        const p = { x: 4, y: 6 }
        let count = 0
        for (let d = 0; d < 90; d += 5) {
            count += entries(bar(d), bar(d + 5), p, p).length
        }
        expect(count).toBe(1)
    })
})

describe("hits()", () => {
    const rects = [0, 1, 2].map((i) => ({
        left: i * 20,
        right: i * 20 + 10,
        top: 0,
        bottom: 10,
    }))

    test("returns entries in travel order with interpolated times", () => {
        const found = hits(segment([60, 5], [-10, 5], 0, 70), rects)
        expect(found.map((h) => h.index)).toEqual([2, 1, 0])
        expect(found[0].time).toBeCloseTo(10)
        expect(found[0].clientX).toBeCloseTo(50)
    })

    test("a segment starting inside doesn't enter", () => {
        expect(hits(segment([5, 5], [8, 5]), rects)).toEqual([])
    })
})

describe("intersects()", () => {
    const box = (x: number, y: number, w = 10, h = 10) => [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
    ]

    test("overlapping, touching and apart", () => {
        expect(intersects(box(0, 0), box(5, 5))).toBe(true)
        expect(intersects(box(0, 0), box(10, 0))).toBe(true)
        expect(intersects(box(0, 0), box(11, 0))).toBe(false)
    })

    test("a diamond near a box's corner", () => {
        const diamond = (cx: number, cy: number) => [
            { x: cx, y: cy - 5 },
            { x: cx + 5, y: cy },
            { x: cx, y: cy + 5 },
            { x: cx - 5, y: cy },
        ]
        // Bounding boxes overlap but the shapes don't
        expect(intersects(box(0, 0), diamond(14, 14))).toBe(false)
        expect(intersects(box(0, 0), diamond(12, 12))).toBe(true)
    })

    test("degenerate polygons never overlap", () => {
        expect(intersects([{ x: 0, y: 0 }], box(0, 0))).toBe(false)
    })
})

describe("pointer()", () => {
    test("sends every coalesced step of a press as a segment", () => {
        const { stage } = keyboard()
        const pen = pointer(stage)
        stops.push(pen.stop)
        const segments: number[][] = []
        const starts: PointerSample[] = []
        let stroke: PointerSample[] | undefined
        pen.on("start", (p) => starts.push(p))
        pen.on("segment", ({ from, to }) => segments.push([from.x, to.x]))
        pen.on("end", (points) => (stroke = points))

        fire("pointerdown", stage, 0, 0, 1)
        fire("pointermove", stage, 30, 0, 3, [
            { clientX: 10, clientY: 0, timeStamp: 2 },
            { clientX: 30, clientY: 0, timeStamp: 3 },
        ])
        fire("pointerup", stage, 30, 0, 4)

        expect(starts).toHaveLength(1)
        expect(segments).toEqual([
            [0, 10],
            [10, 30],
            [30, 30],
        ])
        expect(stroke!.map((p) => p.x)).toEqual([0, 10, 30])
        expect(pen.pressed).toBeUndefined()
    })

    test("hovering sends segments only while something listens for them", () => {
        const { stage } = keyboard()
        const pen = pointer(stage)
        stops.push(pen.stop)
        const points: number[] = []
        pen.on("point", (p) => points.push(p.x))
        fire("pointermove", stage, 0)
        fire("pointermove", stage, 10)
        expect(points).toEqual([0, 10])

        const segments: number[][] = []
        const off = pen.on("segment", ({ from, to }) =>
            segments.push([from.x, to.x])
        )
        fire("pointermove", stage, 20)
        fire("pointermove", stage, 30)
        expect(segments).toEqual([[20, 30]])
        off()
    })

    test("a cancelled press breaks the stroke and sends no end", () => {
        const { stage } = keyboard()
        const pen = pointer(stage)
        stops.push(pen.stop)
        const ends: unknown[] = []
        pen.on("end", (s) => ends.push(s))
        fire("pointerdown", stage, 0)
        fire("pointermove", stage, 10)
        fire("pointercancel", stage, 10)
        expect(ends).toEqual([])
        expect(pen.pressed).toBeUndefined()
    })

    test("stop() releases listeners and touch-action", () => {
        const { stage } = keyboard()
        const pen = pointer(stage)
        expect(stage.style.touchAction).toBe("none")
        let stopped = false
        const points: number[] = []
        pen.on("stop", () => (stopped = true))
        pen.on("point", (p) => points.push(p.x))
        pen.stop()
        fire("pointermove", stage, 10)
        expect(stopped).toBe(true)
        expect(points).toEqual([])
        expect(stage.style.touchAction).toBe("")
    })
})

describe('layout.on("hit", pointer)', () => {
    function row(keys: HTMLElement[]) {
        const offset = motionValue(0)
        const layout = pose(keys, {
            value: offset,
            // Keys 50 apart; key i's centre at 50i + 20 + offset, slots are at (20, 50)
            at: (i, o) => ({ x: i * 50 + o }),
        })
        stops.push(layout.stop)
        return { layout, offset }
    }

    test("corners() reads the shown pose", () => {
        const { keys } = keyboard()
        const { layout } = row(keys)
        expect(corners(layout, 1)).toEqual([
            { x: 50, y: 0 },
            { x: 90, y: 0 },
            { x: 90, y: 100 },
            { x: 50, y: 100 },
        ])
    })

    test("a fast sweep enters every key it crosses, in order", () => {
        const { stage, keys } = keyboard()
        const { layout } = row(keys)
        const pen = pointer(stage)
        stops.push(pen.stop)
        const found: PoseHit[] = []
        layout.on("hit", pen, (hit: PoseHit) => found.push(hit))

        fire("pointerdown", stage, -10, 50, 0)
        // One native event crosses all five keys
        fire("pointermove", stage, 250, 50, 26)

        expect(found.map((h) => h.index)).toEqual([0, 1, 2, 3, 4])
        expect(found.every((h) => h.cause === "pointer")).toBe(true)
        expect(found[0].element).toBe(keys[0])
        // Key 2 starts at 100: 110 of 260 px, so 11 ms into a 26 ms move
        expect(found[2].time).toBeCloseTo(11)
        expect(found[2].x).toBeCloseTo(100)
    })

    test("an out-and-back inside one event enters twice", () => {
        const { stage, keys } = keyboard()
        const { layout } = row(keys)
        const pen = pointer(stage)
        stops.push(pen.stop)
        const found: number[] = []
        layout.on("hit", pen, (hit: PoseHit) => found.push(hit.index))

        fire("pointerdown", stage, 45, 50, 0)
        fire("pointermove", stage, 45, 50, 3, [
            { clientX: 60, clientY: 50, timeStamp: 1 },
            { clientX: 45, clientY: 50, timeStamp: 2 },
            { clientX: 60, clientY: 50, timeStamp: 3 },
        ])
        // The latest position is where the pointer was before the frame
        // ended inside key 1, but it entered twice
        expect(found).toEqual([1, 1])
    })

    test("a press on a key is a press", () => {
        const { stage, keys } = keyboard()
        const { layout } = row(keys)
        const pen = pointer(stage)
        stops.push(pen.stop)
        const found: PoseHit[] = []
        layout.on("hit", pen, (hit: PoseHit) => found.push(hit))
        fire("pointerdown", stage, 120, 50, 0)
        expect(found.map((h) => [h.index, h.cause])).toEqual([[2, "press"]])
    })

    test("keys moving under a held, still pointer are hits", async () => {
        const { stage, keys } = keyboard()
        const { layout, offset } = row(keys)
        const pen = pointer(stage)
        stops.push(pen.stop)
        const found: PoseHit[] = []
        layout.on("hit", pen, (hit: PoseHit) => found.push(hit))

        // Hold in the gap between keys 0 and 1
        fire("pointerdown", stage, 45, 50, 0)
        expect(found).toEqual([])

        // Slide the row right by 100 in one frame: keys 0 and... pass under
        offset.set(100)
        await nextFrame()
        await nextFrame()

        // Key 0 spans 0..40 -> 100..140, passing 45
        expect(found.map((h) => [h.index, h.cause])).toEqual([[0, "layout"]])
    })

    test("a hidden key isn't hit", () => {
        const { stage, keys } = keyboard()
        const layout = pose(keys, {
            value: motionValue(0),
            at: (i) => (i === 1 ? null : { x: i * 50 }),
        })
        stops.push(layout.stop)
        const pen = pointer(stage)
        stops.push(pen.stop)
        const found: number[] = []
        layout.on("hit", pen, (hit: PoseHit) => found.push(hit.index))
        fire("pointerdown", stage, -10, 50, 0)
        fire("pointermove", stage, 250, 50, 10)
        expect(found).toEqual([0, 2, 3, 4])
    })

    test("unsubscribing and stopping the stream end detection", () => {
        const { stage, keys } = keyboard()
        const { layout } = row(keys)
        const pen = pointer(stage)
        const found: number[] = []
        const off = layout.on("hit", pen, (hit: PoseHit) =>
            found.push(hit.index)
        )
        off()
        fire("pointerdown", stage, -10, 50, 0)
        fire("pointermove", stage, 250, 50, 10)
        expect(found).toEqual([])
        pen.stop()
    })

    test("trackHits() answers recorded segments", () => {
        const { keys } = keyboard()
        const { layout } = row(keys)
        const query = trackHits(layout)
        expect(query(segment([-10, 50], [60, 50])).map((h) => h.index)).toEqual(
            [0, 1]
        )
        query.stop()
    })
})

describe("layout.on types", () => {
    test("only accepts hit sources for hit", () => {
        const check = (layout: PoseLayout, stream: PointerStream) => {
            layout.on("hit", stream, (hit) => hit.element)
            // @ts-expect-error: only "hit" takes a source
            layout.on("hti", stream, () => {})
        }
        expect(typeof check).toBe("function")
    })
})

describe("hit streams", () => {
    const setup = () => {
        const parent = document.createElement("div")
        document.body.appendChild(parent)
        const cards = [0, 1].map(() => {
            const c = document.createElement("div")
            parent.appendChild(c)
            return c
        })
        return { parent, cards }
    }

    test("a stream observed again straight away keeps running", async () => {
        const { parent, cards } = setup()
        const layout = pose(cards, { value: motionValue(0), at: () => ({}) })
        const stream = pointer(parent)
        layout.on("hit", stream, () => {})()
        layout.on("hit", stream, () => {})
        await Promise.resolve()
        expect(stream.stopped).toBe(false)
        layout.stop()
        stream.stop()
    })

    test("an inline stream stops with its last observer, or its layout", async () => {
        const { parent, cards } = setup()
        const layout = pose(cards, { value: motionValue(0), at: () => ({}) })
        const stream = pointer(parent)
        layout.on("hit", stream, () => {})
        layout.stop()
        await Promise.resolve()
        expect(stream.stopped).toBe(true)
    })

    test("an empty pose doesn't throw on a press", () => {
        const { parent } = setup()
        const layout = pose([])
        layout.on("hit", pointer(parent), () => {})
        expect(() =>
            parent.dispatchEvent(
                new (window.PointerEvent || MouseEvent)("pointerdown", {
                    bubbles: true,
                    button: 0,
                    isPrimary: true,
                    pointerId: 1,
                } as any)
            )
        ).not.toThrow()
        layout.stop()
    })
})
