import { animateSingleValue } from "../../animation/animate/single-value"
import { frame } from "../../frameloop"
import { constrain } from "../../gestures/constrain"
import { drag } from "../../gestures/drag"
import { wheel } from "../../gestures/wheel"
import { motionValue } from ".."
import { scopeMotion } from "../../scope"
import { holdValue } from "../hold"
import { paginate } from "../paginate"
import { resolveSnap, snap } from "../snap-value"

const nextFrame = () =>
    new Promise<void>((resolve) => frame.postRender(() => resolve()))

const sleep = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms))

let stops: VoidFunction[] = []

afterEach(() => {
    stops.forEach((stop) => stop())
    stops = []
    document.body.innerHTML = ""
})

const pointer = (type: string, on: EventTarget, pageX: number) => {
    const e = new Event(type, { bubbles: true, cancelable: true })
    Object.assign(e, { isPrimary: true, button: 0, pageX, pageY: 0 })
    on.dispatchEvent(e)
}

/**
 * Press `target`, move the pointer to `dx` in `steps` frames, then
 * release unless `hold`.
 */
async function dragFrom(target: Element, dx: number, steps = 6, hold = false) {
    pointer("pointerdown", target, 0)
    for (let i = 1; i <= steps; i++) {
        pointer("pointermove", document.body, (dx * i) / steps)
        await nextFrame()
    }
    /**
     * Rest a while before releasing, so the throw has no velocity.
     */
    await sleep(120)
    pointer("pointermove", document.body, dx)
    await nextFrame()
    hold || pointer("pointerup", target, dx)
}

function viewport() {
    const element = document.createElement("div")
    document.body.appendChild(element)
    return element
}

describe("snap()", () => {
    test("resolveSnap is pure", () => {
        expect(resolveSnap(1, 7.4)).toBe(7)
        expect(resolveSnap(100, 260)).toBe(300)
        expect(resolveSnap([0, 80, 300], 200)).toBe(300)
        expect(resolveSnap((v) => Math.floor(v), 7.9)).toBe(7)
    })

    test("animate() lands on the nearest resting point", async () => {
        const position = snap(0, 1)
        await animateSingleValue(position, 7.4, { duration: 0.05 })
        expect(position.get()).toBe(7)
    })

    test("resting points stay within constrain() limits", () => {
        const position = snap(constrain(0, { min: 0, max: 10 }), 1)
        expect(position.destination!(14)).toBe(10)
        expect(position.destination!(-3)).toBe(0)
    })

    test("set() settles on the nearest resting point", async () => {
        const position = snap(0, 1)
        position.set(3.4)
        expect(position.get()).toBe(3.4)
        await sleep(800)
        expect(position.get()).toBeCloseTo(3, 2)
    })

    test("set() on a constrained value settles on a resting point", async () => {
        const position = snap(constrain(0, { min: 0, max: 10 }), 1)
        position.set(3.4)
        await sleep(1000)
        expect(position.get()).toBeCloseTo(3, 1)
    })

    test("jump() places the value exactly", async () => {
        const position = snap(0, 1)
        position.jump(3.4)
        await sleep(400)
        expect(position.get()).toBe(3.4)
    })
})

describe("snap() within constrain()", () => {
    test("rests on the nearest multiple inside the limits", () => {
        const value = snap(constrain(0, { min: -100, max: 100 }), 90)
        expect(value.destination!(100)).toBe(90)
        expect(value.destination!(140)).toBe(90)
        expect(value.destination!(-100)).toBe(-90)
        const odd = snap(constrain(1, { min: 1, max: 6 }), 4)
        expect(odd.destination!(6)).toBe(4)
        expect(odd.destination!(1)).toBe(4)
    })

    test("rests on the nearest point inside the limits", () => {
        const value = snap(constrain(3, { min: 1, max: 6 }), [0, 2, 3, 5, 7])
        expect(value.destination!(1)).toBe(2)
        expect(value.destination!(0)).toBe(2)
        expect(value.destination!(6.9)).toBe(5)
    })
})

describe("snap() and paginate() edges", () => {
    test("a decimal step rests on max", () => {
        expect(
            snap(constrain(0, { min: 0, max: 0.6 }), 0.2).destination!(0.6)
        ).toBeCloseTo(0.6)
        expect(
            snap(constrain(0, { min: -0.3, max: 0 }), 0.1).destination!(-0.3)
        ).toBeCloseTo(-0.3)
        expect(
            paginate(snap(constrain(0, { min: 0, max: 0.6 }), 0.2), {
                count: 4,
            }).count
        ).toBe(4)
    })

    test("a negative step pages as its size", () => {
        const pages = paginate(snap(constrain(0, { min: 0, max: 10 }), -2))
        expect(pages.stops).toEqual([0, 2, 4, 6, 8, 10])
    })

    test("no stops inside the limits throws", () => {
        expect(() =>
            paginate(snap(constrain(3, { min: 1, max: 6 }), [0, 7]))
        ).toThrow(/no resting points/)
    })

    test("duplicate points are one page", () => {
        const pages = paginate(
            snap(constrain(0, { min: 0, max: 2 }), [0, 1, 1, 2])
        )
        expect(pages.stops).toEqual([0, 1, 2])
    })

    test("inertia from rest targets where the value rests", () => {
        const pages = paginate(2, { count: 11 })
        const owner = {}
        holdValue(pages, owner, true)
        pages.updateAndNotify(0)
        expect(pages.target).toBe(2)
        animateSingleValue(pages, 0, { type: "inertia", velocity: 0 })
        holdValue(pages, owner, false)
        expect(pages.target).toBe(0)
    })
})

describe("paginate() over uneven stops", () => {
    const lab = () =>
        paginate(
            snap(
                constrain(3, { min: 1, max: 6, elastic: true }),
                [0, 2, 3, 5, 7]
            )
        )

    test("pages are the resting points inside the limits", () => {
        const pages = lab()
        expect(pages.stops).toEqual([2, 3, 5])
        expect(pages.count).toBe(3)
        expect(pages.target).toBe(3)
        expect(pages.index).toBe(1)
    })

    test("resolve() takes and returns a position", () => {
        const pages = lab()
        expect(pages.resolve(4.2)).toBe(5)
        expect(pages.resolve(1)).toBe(2)
        expect(pages.resolve(0)).toBe(2)
    })

    test("goTo() takes an index into the stops", () => {
        const pages = lab()
        expect(pages.goTo(2)).toBe(5)
        expect(pages.index).toBe(2)
        expect(pages.goTo(0)).toBe(2)
        expect(pages.goTo(9)).toBe(5)
    })
})

describe("paginate()", () => {
    test("paginate(number) is constrain + snap + paginate", () => {
        const pages = paginate(0, { count: 11 })
        expect(pages.count).toBe(11)
        expect(pages.limits).toMatchObject({ min: 0, max: 10 })
        expect(pages.target).toBe(0)
        expect(pages.held).toBe(false)
    })

    test("the long form builds the same pages", async () => {
        const range = constrain(0, { min: 0, max: 10, elastic: true })
        const position = snap(range, 1)
        const pages = paginate(position, { count: 11 })
        expect(pages).toBe(range)
        expect(pages.count).toBe(11)
        expect(pages.resolve(12)).toBe(10)
    })

    test("count can come from constrain()", () => {
        expect(paginate(constrain(0, { min: 0, max: 4 })).count).toBe(5)
    })

    test("a count that disagrees with constrain() throws", () => {
        expect(() =>
            paginate(constrain(0, { min: 0, max: 10 }), { count: 12 })
        ).toThrow(/count 12 disagrees/)
        expect(() =>
            paginate(snap(constrain(2, { min: 2, max: 5 }), [2, 3, 5]), {
                count: 4,
            })
        ).toThrow(/count 4 disagrees/)
    })

    test("pages can start at any position", () => {
        const pages = paginate(constrain(1, { min: 1, max: 11 }), { count: 11 })
        expect(pages.count).toBe(11)
        expect(pages.prev()).toBe(1)
        expect(pages.resolve(0)).toBe(1)
        expect(pages.next()).toBe(2)
    })

    test("next() and prev() step between irregular stops", () => {
        const stopsAt = [2, 3, 5]
        const pages = paginate(
            snap(constrain(3, { min: 2, max: 5, elastic: true }), stopsAt)
        )
        expect(pages.count).toBe(3)
        expect(pages.target).toBe(3)
        expect(pages.next()).toBe(5)
        expect(pages.next()).toBe(5)
        expect(pages.prev()).toBe(3)
        expect(pages.prev()).toBe(2)
        expect(pages.prev()).toBe(2)
    })

    test("next() isn't stuck where the next stop is two away", () => {
        const pages = paginate(
            snap(constrain(1, { min: 0, max: 5 }), [0, 1, 3, 5])
        )
        expect(pages.next()).toBe(3)
        expect(pages.next()).toBe(5)
        expect(pages.prev()).toBe(3)
        expect(pages.prev()).toBe(1)
    })

    test("next() steps by a snap() step", () => {
        const pages = paginate(snap(constrain(0, { min: 0, max: 1 }), 0.25))
        expect(pages.count).toBe(5)
        expect(pages.next()).toBe(0.25)
        expect(pages.next()).toBe(0.5)
    })

    test("next() passes stops a snap() function lands between", () => {
        const pages = paginate(
            snap(constrain(0, { min: 0, max: 9 }), (v) => Math.round(v / 3) * 3)
        )
        expect(pages.next()).toBe(3)
        expect(pages.next()).toBe(6)
        expect(pages.prev()).toBe(3)
    })

    test("without a count or limits, it throws", () => {
        expect(() => paginate(motionValue(0))).toThrow(/needs/)
        expect(() => paginate(0)).toThrow(/needs a count/)
    })

    test("animate(pages, 7.4) lands on 7 and targets it at once", async () => {
        const pages = paginate(0, { count: 11 })
        const animation = animateSingleValue(pages, 7.4, { duration: 0.05 })
        expect(pages.target).toBe(7)
        await animation
        expect(pages.get()).toBe(7)
    })

    test("next() twice counts from target, not the position", async () => {
        const pages = paginate(0, { count: 11 })
        expect(pages.next()).toBe(1)
        await nextFrame()
        expect(pages.get()).toBeLessThan(1)
        expect(pages.next()).toBe(2)
        await sleep(800)
        expect(pages.get()).toBeCloseTo(2, 2)
    })

    test("next() and prev() stop at the ends", () => {
        const pages = paginate(10, { count: 11 })
        expect(pages.next()).toBe(10)
        pages.jump(0)
        expect(pages.prev()).toBe(0)
    })

    test("goTo() clamps to the pages", () => {
        const pages = paginate(0, { count: 11 })
        expect(pages.goTo(40)).toBe(10)
        expect(pages.goTo(-2)).toBe(0)
    })

    test("on('target') fires once for each new target", async () => {
        const pages = paginate(0, { count: 11 })
        const targets: number[] = []
        stops.push(pages.on("target", (i) => targets.push(i)))
        pages.next()
        pages.next()
        pages.goTo(2)
        await animateSingleValue(pages, 5, { duration: 0.05 })
        expect(targets).toEqual([1, 2, 5])
    })

    test("resolve() moves nothing", () => {
        const pages = paginate(0, { count: 11 })
        expect(pages.resolve(6.6)).toBe(7)
        expect(pages.target).toBe(0)
        expect(pages.get()).toBe(0)
    })

    test("set(3.4) settles on page 3 and targets it", async () => {
        const pages = paginate(0, { count: 11 })
        pages.set(3.4)
        expect(pages.target).toBe(3)
        await sleep(1000)
        expect(pages.get()).toBeCloseTo(3, 1)
    })

    test("jump() moves the target with it", () => {
        const pages = paginate(0, { count: 11 })
        pages.jump(4)
        expect(pages.target).toBe(4)
    })

    test("prev() doesn't break the value's velocity", async () => {
        const pages = paginate(0, { count: 11 })
        pages.set(1)
        await nextFrame()
        pages.set(2)
        expect(typeof pages.getVelocity()).toBe("number")
        expect(pages.getPrevious()).toBe(1)
    })
})

describe("paginate() with gestures", () => {
    const width = 300

    test("drag moves pages by distance, and lands on the nearest", async () => {
        const element = viewport()
        const pages = paginate(0, { count: 11 })
        stops.push(drag(element, { axis: "x", x: pages, distance: -width }))

        const held: boolean[] = []
        stops.push(pages.on("held", (h) => held.push(h)))

        await dragFrom(element, -width * 1.6, 6, true)
        expect(pages.get()).toBeCloseTo(1.6, 1)
        expect(pages.held).toBe(true)
        expect(pages.target).toBe(0)

        pointer("pointerup", element, -width * 1.6)
        await nextFrame()
        expect(pages.target).toBe(2)
        expect(pages.held).toBe(false)
        expect(held).toEqual([true, false])

        await sleep(3500)
        expect(pages.get()).toBeCloseTo(2, 1)
    })

    test("drag past the first page stretches with elastic", async () => {
        const element = viewport()
        const pages = paginate(0, { count: 11 })
        stops.push(drag(element, { axis: "x", x: pages, distance: -width }))

        await dragFrom(element, width, 6, true)
        // A page's pull past the start, at 0.35 resistance
        expect(pages.get()).toBeCloseTo(-0.35, 1)
        pointer("pointerup", element, width)
    })

    test("next() does nothing while held", async () => {
        const element = viewport()
        const pages = paginate(0, { count: 11 })
        stops.push(drag(element, { axis: "x", x: pages, distance: -width }))

        await dragFrom(element, -width * 0.4, 6, true)
        expect(pages.next()).toBe(0)
        pointer("pointerup", element, -width * 0.4)
    })

    test("grabbing mid-animation without moving lands on a page", async () => {
        const element = viewport()
        const pages = paginate(0, { count: 11 })
        stops.push(drag(element, { axis: "x", x: pages, distance: -width }))

        pages.goTo(3, { duration: 1, ease: "linear" })
        await sleep(400)
        pointer("pointerdown", element, 0)
        await nextFrame()
        const caught = pages.get()
        expect(caught).toBeGreaterThan(0.5)
        expect(caught).toBeLessThan(2.5)
        pointer("pointerup", element, 0)

        await sleep(3500)
        expect(pages.get()).toBeCloseTo(Math.round(caught), 1)
        expect(pages.target).toBe(Math.round(caught))
    })

    const scroll = (element: Element, deltaX: number, deltaY = 0) => {
        const e = new Event("wheel", { cancelable: true }) as any
        Object.assign(e, { deltaX, deltaY, deltaMode: 0, shiftKey: false })
        element.dispatchEvent(e)
        return e
    }

    test("wheel moves pages directly under the swipe threshold", async () => {
        const element = viewport()
        const pages = paginate(0, { count: 11 })
        stops.push(wheel(element, { x: pages, distance: -width, idle: 50 }))

        scroll(element, 30)
        scroll(element, 30)
        expect(pages.get()).toBeCloseTo(0.2, 5)
        expect(pages.held).toBe(true)

        await sleep(80)
        expect(pages.held).toBe(false)
        await sleep(800)
        expect(pages.get()).toBeCloseTo(0, 2)
    })

    test("a swipe past the threshold moves one page, and momentum nothing", async () => {
        const element = viewport()
        const pages = paginate(0, { count: 11 })
        /**
         * An idle longer than any gap a slow test run can leave between
         * events, so the momentum stays one gesture.
         */
        stops.push(wheel(element, { x: pages, distance: -width, idle: 400 }))

        // A fast swipe, then decaying momentum
        for (const d of [40, 50, 60, 50, 40, 30, 20, 10, 5, 2]) {
            scroll(element, d)
            await sleep(16)
        }
        expect(pages.target).toBe(1)
        expect(pages.held).toBe(false)
        await sleep(900)
        expect(pages.get()).toBeCloseTo(1, 2)
    })

    test("a swipe the other way is a new gesture", async () => {
        const element = viewport()
        const pages = paginate(3, { count: 11 })
        stops.push(wheel(element, { x: pages, distance: -width, idle: 50 }))

        for (const d of [60, 60]) scroll(element, d)
        expect(pages.target).toBe(4)
        for (const d of [-60, -60]) scroll(element, d)
        expect(pages.target).toBe(3)
    })

    test("a swipe that speeds up again is a new gesture", async () => {
        const element = viewport()
        const pages = paginate(0, { count: 11 })
        stops.push(wheel(element, { x: pages, distance: -width, idle: 200 }))

        for (const d of [60, 60, 40, 20, 10]) scroll(element, d)
        expect(pages.target).toBe(1)
        for (const d of [20, 40, 60, 80, 100]) scroll(element, d)
        expect(pages.target).toBe(2)
    })

    test("shift+wheel scrolls a horizontal value", () => {
        const element = viewport()
        const pages = paginate(0, { count: 11 })
        stops.push(wheel(element, { x: pages, distance: -width }))

        const e = new Event("wheel", { cancelable: true }) as any
        Object.assign(e, {
            deltaX: 0,
            deltaY: 30,
            deltaMode: 0,
            shiftKey: true,
        })
        element.dispatchEvent(e)
        expect(e.defaultPrevented).toBe(true)
        expect(pages.get()).toBeCloseTo(0.1, 5)
    })

    test("wheel on a plain value moves it and settles on a resting point", async () => {
        const element = viewport()
        const position = snap(0, 100)
        stops.push(wheel(element, { x: position, idle: 50 }))

        for (let i = 0; i < 6; i++) scroll(element, -25)
        expect(position.get()).toBe(150)
        await sleep(800)
        expect(position.get()).toBeCloseTo(200, 0)
    })

    test("wheel interrupts an animation", async () => {
        const element = viewport()
        const pages = paginate(0, { count: 11 })
        stops.push(wheel(element, { x: pages, distance: -width, idle: 50 }))

        pages.goTo(5, { duration: 2, ease: "linear" })
        await sleep(200)
        const e = new Event("wheel", { cancelable: true }) as any
        Object.assign(e, { deltaX: 30, deltaY: 0, deltaMode: 0 })
        element.dispatchEvent(e)

        expect(pages.isAnimating()).toBe(false)
        expect(pages.held).toBe(true)
        const caught = pages.get()
        await sleep(30)
        expect(pages.get()).toBe(caught)
    })

    test("wheel interrupts a drag's throw", async () => {
        const element = viewport()
        const pages = paginate(0, { count: 11 })
        stops.push(drag(element, { axis: "x", x: pages, distance: -width }))
        stops.push(wheel(element, { x: pages, distance: -width, idle: 50 }))

        pointer("pointerdown", element, 0)
        for (let i = 1; i <= 4; i++) {
            pointer("pointermove", document.body, -i * 60)
            await nextFrame()
        }
        pointer("pointerup", element, -240)
        await sleep(50)
        expect(pages.isAnimating()).toBe(true)

        const e = new Event("wheel", { cancelable: true }) as any
        Object.assign(e, { deltaX: 10, deltaY: 0, deltaMode: 0 })
        element.dispatchEvent(e)
        expect(pages.isAnimating()).toBe(false)
        const caught = pages.get()
        await sleep(30)
        expect(pages.get()).toBe(caught)
    })

    test("pressing holds the value: it doesn't settle until let go", async () => {
        const element = viewport()
        const pages = paginate(0, { count: 11 })
        stops.push(drag(element, { axis: "x", x: pages, distance: -width }))

        pages.goTo(3, { duration: 1, ease: "linear" })
        await sleep(400)
        pointer("pointerdown", element, 0)
        expect(pages.held).toBe(true)
        const caught = pages.get()
        await sleep(600)
        expect(pages.get()).toBe(caught)

        pointer("pointerup", element, 0)
        expect(pages.held).toBe(false)
        await sleep(3500)
        expect(pages.get()).toBeCloseTo(Math.round(caught), 1)
    })

    test("a drag takes over from wheel, and wheel waits for it", async () => {
        const element = viewport()
        const pages = paginate(2, { count: 11 })
        stops.push(drag(element, { axis: "x", x: pages, distance: -width }))
        stops.push(wheel(element, { x: pages, distance: -width, idle: 50 }))

        const scroll = () => {
            const e = new Event("wheel", { cancelable: true }) as any
            Object.assign(e, { deltaX: 30, deltaY: 0, deltaMode: 0 })
            element.dispatchEvent(e)
        }
        scroll()
        expect(pages.held).toBe(true)

        await dragFrom(element, 60, 3, true)
        // Wheel's release would start an animation here
        await sleep(100)
        expect(pages.isAnimating()).toBe(false)
        expect(pages.held).toBe(true)

        // Wheel leaves the dragged value alone
        const before = pages.get()
        scroll()
        expect(pages.get()).toBe(before)

        pointer("pointerup", element, 60)
        expect(pages.held).toBe(false)
    })

    test("a release with nothing to animate still targets where it rests", async () => {
        const element = viewport()
        const pages = paginate(2, { count: 5 })
        stops.push(drag(element, { axis: "x", x: pages, distance: -width }))

        // 600px towards the start is exactly page 0, released at rest
        await dragFrom(element, 600, 6)
        await sleep(100)
        expect(pages.get()).toBeCloseTo(0, 5)
        expect(pages.target).toBe(0)
        expect(pages.next()).toBe(1)
    })

    test("a wheel gesture's timer doesn't interrupt a later drag", async () => {
        const element = viewport()
        const pages = paginate(7, { count: 11 })
        stops.push(
            drag(element, {
                axis: "x",
                x: pages,
                distance: -width,
                transition: { timeConstant: 3000 },
            })
        )
        stops.push(wheel(element, { x: pages, distance: -width, idle: 150 }))

        scroll(element, 30)

        // A quick fling towards the start, released before the timer
        pointer("pointerdown", element, 0)
        for (let i = 1; i <= 3; i++) {
            pointer("pointermove", document.body, i * 200)
            await nextFrame()
        }
        pointer("pointerup", element, 600)
        await nextFrame()
        const throwing = pages.animation
        const target = pages.target
        expect(throwing).toBeTruthy()

        await sleep(200)
        expect(pages.animation).toBe(throwing)
        expect(pages.target).toBe(target)
    })

    test("stopping a scope removes wheel", () => {
        const element = viewport()
        const pages = paginate(0, { count: 11 })
        const scope = scopeMotion(() => {
            wheel(element, { x: pages, distance: -width })
        })
        scope.stop()

        const e = scroll(element, 30)
        expect(e.defaultPrevented).toBe(false)
        expect(pages.get()).toBe(0)
    })

    test("wheel leaves Ctrl+wheel to browser zoom", () => {
        const element = viewport()
        const pages = paginate(0, { count: 11 })
        stops.push(wheel(element, { y: pages, distance: -width }))

        const e = new Event("wheel", { cancelable: true }) as any
        Object.assign(e, {
            deltaX: 0,
            deltaY: 120,
            deltaMode: 0,
            ctrlKey: true,
        })
        element.dispatchEvent(e)
        expect(e.defaultPrevented).toBe(false)
        expect(pages.get()).toBe(0)
        expect(pages.target).toBe(0)
    })

    test("wheel leaves scrolling across its axis to the page", () => {
        const element = viewport()
        const pages = paginate(0, { count: 11 })
        stops.push(wheel(element, { x: pages, distance: -width }))

        const e = new Event("wheel", { cancelable: true }) as any
        Object.assign(e, { deltaX: 2, deltaY: 40, deltaMode: 0 })
        element.dispatchEvent(e)
        expect(e.defaultPrevented).toBe(false)
        expect(pages.get()).toBe(0)
    })
})
