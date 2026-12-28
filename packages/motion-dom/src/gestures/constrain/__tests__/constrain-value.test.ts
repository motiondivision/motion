import { animateSingleValue } from "../../../animation/animate/single-value"
import { frame } from "../../../frameloop"
import { visualElementStore } from "../../../render/store"
import { motionValue } from "../../../value"
import { drag } from "../../drag"
import { BaseDragControls } from "../../drag/VisualElementDragControls"
import { pinch } from "../../pinch"
import { constrain } from ".."
import { constraintsHooks } from "../store"

const nextFrame = () =>
    new Promise<void>((resolve) => frame.postRender(() => resolve()))

const sleep = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms))

const rect = (left: number, top: number, width: number, height: number) =>
    ({
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
        x: left,
        y: top,
        toJSON() {},
    } as DOMRect)

let stops: VoidFunction[] = []

afterEach(() => {
    stops.forEach((stop) => stop())
    stops = []
    document.body.innerHTML = ""
})

/**
 * Press `target`, move the pointer by `dx` and, unless `hold`, release.
 */
async function dragFrom(target: Element, dx: number, hold = false) {
    const event = (type: string, on: EventTarget, pageX: number) => {
        const e = new Event(type, { bubbles: true, cancelable: true })
        Object.assign(e, { isPrimary: true, button: 0, pageX, pageY: 0 })
        on.dispatchEvent(e)
    }
    event("pointerdown", target, 0)
    event("pointermove", document.body, 1)
    await nextFrame()
    event("pointermove", document.body, dx)
    await nextFrame()
    hold || event("pointerup", target, dx)
}

describe("constrain(number)", () => {
    test("returns a motion value starting inside its limits", () => {
        expect(constrain(50, { min: 0, max: 240 }).get()).toBe(50)
        expect(constrain(300, { min: 0, max: 240 }).get()).toBe(240)
        expect(constrain(-10, { min: 0 }).get()).toBe(0)
    })

    test("set() clamps without elastic", () => {
        const x = constrain(0, { min: 0, max: 240 })
        x.set(300)
        expect(x.get()).toBe(240)
        x.set(-50)
        expect(x.get()).toBe(0)
        x.set(120)
        expect(x.get()).toBe(120)
    })

    test("with elastic, set() stretches past a limit, then springs back", async () => {
        const x = constrain(0, { min: 0, max: 240, elastic: true })
        x.set(340)
        // 100 past the limit at 0.35
        expect(x.get()).toBeCloseTo(275, 5)
        expect(x.isAnimating()).toBe(true)

        await sleep(1000)
        expect(x.get()).toBeCloseTo(240, 0)
    })

    test("elastic can set the resistance", () => {
        const x = constrain(0, { max: 100, elastic: 0.5 })
        x.set(200)
        expect(x.get()).toBe(150)
    })

    test("an animation past a limit resists, then springs back", async () => {
        const x = constrain(0, { min: 0, max: 240, elastic: true })
        let peak = 0
        x.on("change", (v) => (peak = Math.max(peak, v)))

        await animateSingleValue(x, 400, { duration: 0.1, ease: "linear" })
        // Stretched, not at its target
        expect(peak).toBeCloseTo(240 + 160 * 0.35, 0)

        await sleep(1000)
        expect(x.get()).toBeCloseTo(240, 0)
    })

    test("an animation past a limit stops at it without elastic", async () => {
        const x = constrain(0, { min: 0, max: 240 })
        let peak = 0
        x.on("change", (v) => (peak = Math.max(peak, v)))

        await animateSingleValue(x, 400, { duration: 0.1, ease: "linear" })
        expect(peak).toBe(240)
        expect(x.get()).toBe(240)
    })

    test("a spring can overshoot inside the limits", async () => {
        const x = constrain(0, { min: -1000, max: 1000 })
        let peak = 0
        x.on("change", (v) => (peak = Math.max(peak, v)))

        await animateSingleValue(x, 100, {
            type: "spring",
            stiffness: 400,
            damping: 5,
        })
        expect(peak).toBeGreaterThan(100)
    })

    test("drag uses its limits", async () => {
        const thumb = document.createElement("div")
        document.body.appendChild(thumb)
        const x = constrain(0, { min: 0, max: 240 })
        stops.push(drag(thumb, { axis: "x", x, momentum: false }))

        await dragFrom(thumb, 500)
        expect(x.get()).toBe(240)
    })

    test("drag stretches past an elastic limit, and springs back on release", async () => {
        const thumb = document.createElement("div")
        document.body.appendChild(thumb)
        const x = constrain(0, { min: 0, max: 240, elastic: true })
        stops.push(drag(thumb, { axis: "x", x, momentum: false }))

        await dragFrom(thumb, 340, true)
        // Drag applies elastic once, not again as it writes to x
        expect(x.get()).toBeCloseTo(275, 5)

        const up = new Event("pointerup", { bubbles: true })
        Object.assign(up, { isPrimary: true, button: 0, pageX: 340 })
        thumb.dispatchEvent(up)

        // The release carries on from where drag left it, without
        // stretching it again (which would jump to 252)
        await nextFrame()
        await nextFrame()
        expect(x.get()).toBeGreaterThan(268)

        await sleep(1500)
        expect(x.get()).toBeCloseTo(240, 0)
    })

    test("drag's own constraints win", async () => {
        const thumb = document.createElement("div")
        document.body.appendChild(thumb)
        const x = constrain(0, { min: 0, max: 240 })
        stops.push(
            drag(thumb, {
                axis: "x",
                x,
                momentum: false,
                elastic: false,
                constraints: { left: 0, right: 100 },
            })
        )

        await dragFrom(thumb, 500)
        expect(x.get()).toBe(100)
    })

    test("a plain motion value isn't limited", () => {
        const x = motionValue(0)
        x.set(500)
        expect(x.get()).toBe(500)
        expect(x.limits).toBeUndefined()
    })
})

function setup() {
    const viewer = document.createElement("div")
    const photo = document.createElement("div")
    viewer.appendChild(photo)
    document.body.appendChild(viewer)
    viewer.getBoundingClientRect = () => rect(0, 0, 300, 300)
    Object.defineProperty(photo, "offsetWidth", { value: 100 })
    Object.defineProperty(photo, "offsetHeight", { value: 100 })
    photo.getBoundingClientRect = () => {
        const x =
            (visualElementStore.get(photo)?.getValue("x")?.get() as number) || 0
        return rect(100 + x, 100, 100, 100)
    }
    return { viewer, photo }
}

const xOf = (element: Element) =>
    visualElementStore.get(element)?.getValue("x")?.get() as number

describe("bounds.resolve()", () => {
    test("returns the nearest point inside the limits at a scale", () => {
        const { viewer, photo } = setup()
        const bounds = constrain(photo, viewer)

        // At 1x, x can go from -100 to 100
        expect(bounds.resolve({ x: 150, y: -20 })).toEqual({ x: 100, y: -20 })

        // At 2x the photo is 200 wide, so x can only go from -50 to 50
        expect(bounds.resolve({ x: 100, y: 50 }, { scale: 2 })).toEqual({
            x: 50,
            y: 50,
        })
    })

    test("follows align", () => {
        const { viewer, photo } = setup()
        const bounds = constrain(photo, viewer, { align: 0.5 })
        expect(bounds.resolve({ x: 80, y: 30 })).toEqual({ x: 0, y: 0 })
    })
})

describe("explicit constraints", () => {
    test("drag and pinch share one constrain(viewer), with surface and resolve()", async () => {
        const { viewer, photo } = setup()
        const bounds = constrain(viewer)
        stops.push(
            drag(photo, {
                constraints: bounds,
                surface: viewer,
                momentum: false,
                elastic: false,
            }),
            pinch(photo, { constraints: bounds, surface: viewer })
        )

        // Bound to the photo by the gestures, so it measures it
        expect(bounds.resolve({ x: 150, y: 0 })).toEqual({ x: 100, y: 0 })
        expect(bounds.resolve({ x: 100, y: 0 }, { scale: 2 }).x).toBe(50)

        await dragFrom(viewer, 500)
        expect(xOf(photo)).toBe(100)
    })
})

describe("bounds.for(element)", () => {
    test("queries before any gesture need the element", () => {
        const { viewer, photo } = setup()
        const bounds = constrain(viewer)
        expect(() => bounds.resolve({ x: 150 })).toThrow(/bounds.for/)
        expect(bounds.for(photo).resolve({ x: 150 })).toEqual({ x: 100, y: 0 })
    })

    test("shared bounds are queried per element", () => {
        const { viewer, photo } = setup()
        const other = document.createElement("div")
        viewer.appendChild(other)
        Object.defineProperty(other, "offsetWidth", { value: 100 })
        Object.defineProperty(other, "offsetHeight", { value: 100 })
        other.getBoundingClientRect = () => rect(0, 100, 100, 100)

        const bounds = constrain(viewer)
        stops.push(
            drag(photo, { constraints: bounds }),
            drag(other, { constraints: bounds })
        )

        expect(() => bounds.at()).toThrow(/more than one element/)
        expect(bounds.for(photo).at().right).toBe(100)
        expect(bounds.for(other).at().right).toBe(200)

        // The gesture and the query use the same copy
        expect(bounds.for(photo)).toBe(bounds.for(photo))
    })

    test("measure() returns measurements that give the same limits", () => {
        const { viewer, photo } = setup()
        const bounds = constrain(photo, viewer)
        const measurements = bounds.measure()!
        expect(measurements).toEqual({
            element: { left: 100, top: 100, width: 100, height: 100 },
            frame: { left: 0, top: 0, width: 300, height: 300 },
        })
        expect(constrain(measurements).at({ scale: 2 })).toEqual(
            bounds.at({ scale: 2 })
        )
    })
})

describe("surface", () => {
    test("drag starts from the surface and keeps the element's constraints", async () => {
        const { viewer, photo } = setup()
        constrain(photo, viewer)
        stops.push(drag(photo, { surface: viewer, momentum: false }))

        await dragFrom(viewer, 40)
        expect(xOf(photo)).toBe(40)

        await dragFrom(viewer, 500)
        // Past the limit with the default elastic, then back on release
        await sleep(1500)
        expect(xOf(photo)).toBeCloseTo(100, 0)
    })

    test("a press on the element itself still drags it", async () => {
        const { viewer, photo } = setup()
        stops.push(drag(photo, { surface: viewer, momentum: false }))

        await dragFrom(photo, 40)
        expect(xOf(photo)).toBe(40)
    })

    test("drag sets up the surface for dragging, and restores it", () => {
        const { viewer, photo } = setup()
        const stop = drag(photo, { surface: viewer, axis: "x" })
        expect(viewer.getAttribute("draggable")).toBe("false")
        stop()
        expect(viewer.hasAttribute("draggable")).toBe(false)
    })

    test("pinch listens on the surface", async () => {
        const { viewer, photo } = setup()
        let started = 0
        stops.push(
            pinch(photo, () => void started++, {
                surface: viewer,
                rotate: false,
            })
        )
        expect(viewer.style.touchAction).toBe("none")

        const touch = (id: number, x: number) => {
            const e = new Event("pointerdown", { bubbles: true })
            Object.assign(e, {
                pointerId: id,
                isPrimary: id === 1,
                button: 0,
                pointerType: "touch",
                clientX: x,
                clientY: 20,
                pageX: x,
                pageY: 20,
            })
            viewer.dispatchEvent(e)
        }
        // Both touches land on the viewer, outside the photo
        touch(1, 10)
        touch(2, 60)
        await nextFrame()
        expect(started).toBe(1)
    })
})

describe("review fixes", () => {
    test("a second finger on the surface turns a drag into a pinch", async () => {
        const { viewer, photo } = setup()
        stops.push(
            drag(photo, { surface: viewer }),
            pinch(photo, { surface: viewer, rotate: false })
        )
        const errors: unknown[] = []
        const onError = (e: ErrorEvent) => errors.push(e.error)
        window.addEventListener("error", onError)
        const start = jest.spyOn(BaseDragControls.prototype, "start")

        const touch = (
            type: string,
            id: number,
            x: number,
            on: EventTarget
        ) => {
            const e = new Event(type, { bubbles: true, cancelable: true })
            Object.assign(e, {
                pointerId: id,
                isPrimary: id === 1,
                button: 0,
                pointerType: "touch",
                clientX: x,
                clientY: 150,
                pageX: x,
                pageY: 150,
            })
            on.dispatchEvent(e)
        }
        touch("pointerdown", 1, 100, viewer)
        touch("pointermove", 1, 110, window)
        await nextFrame()
        touch("pointerdown", 2, 200, viewer)
        await nextFrame()
        touch("pointermove", 1, 90, window)
        touch("pointermove", 2, 230, window)
        await nextFrame()
        touch("pointerup", 1, 90, window)
        touch("pointerup", 2, 230, window)
        await nextFrame()

        window.removeEventListener("error", onError)
        expect(errors).toEqual([])

        // The second finger doesn't start another drag over the first
        expect(start).toHaveBeenCalledTimes(1)
        start.mockRestore()
    })

    test("a flick released inside hard limits never passes them", async () => {
        const thumb = document.createElement("div")
        document.body.appendChild(thumb)
        const x = constrain(0, { min: 0, max: 100 })
        let peak = 0
        x.on("change", (v) => (peak = Math.max(peak, v)))
        stops.push(drag(thumb, { axis: "x", x }))

        const event = (type: string, on: EventTarget, pageX: number) => {
            const e = new Event(type, { bubbles: true, cancelable: true })
            Object.assign(e, { isPrimary: true, button: 0, pageX, pageY: 0 })
            on.dispatchEvent(e)
        }
        event("pointerdown", thumb, 0)
        event("pointermove", document.body, 10)
        await nextFrame()
        event("pointermove", document.body, 40)
        await sleep(10)
        event("pointermove", document.body, 80)
        event("pointerup", thumb, 80)

        await sleep(1500)
        expect(peak).toBeLessThanOrEqual(100)
        expect(x.get()).toBe(100)
    })

    test("a write cancels the spring back from an earlier one", async () => {
        const x = constrain(0, { max: 100, elastic: true })
        x.set(200)
        x.set(20)
        await sleep(1000)
        expect(x.get()).toBe(20)
    })

    test("shared constraints forget an element once its gestures stop", async () => {
        const { viewer, photo } = setup()
        const other = document.createElement("div")
        viewer.appendChild(other)
        Object.defineProperty(other, "offsetWidth", { value: 100 })
        Object.defineProperty(other, "offsetHeight", { value: 100 })
        other.getBoundingClientRect = () => rect(0, 100, 100, 100)

        const bounds = constrain(viewer)
        const stopPhoto = drag(photo, { constraints: bounds })
        const stopPinch = pinch(photo, { constraints: bounds })
        stopPhoto()
        // Pinch still uses them
        expect(bounds.at().right).toBe(100)
        stopPinch()
        photo.remove()

        stops.push(drag(other, { constraints: bounds }))
        expect(bounds.at().right).toBe(200)
    })

    test("catching an elastic value past its limit holds it", async () => {
        const thumb = document.createElement("div")
        document.body.appendChild(thumb)
        const x = constrain(0, { min: 0, max: 100, elastic: true })
        stops.push(drag(thumb, { axis: "x", x }))
        const event = (type: string, on: EventTarget, pageX: number) => {
            const e = new Event(type, { bubbles: true, cancelable: true })
            Object.assign(e, { isPrimary: true, button: 0, pageX, pageY: 0 })
            on.dispatchEvent(e)
        }

        // Flick past the limit and release
        event("pointerdown", thumb, 0)
        event("pointermove", document.body, 10)
        await nextFrame()
        event("pointermove", document.body, 150)
        await sleep(10)
        event("pointermove", document.body, 250)
        event("pointerup", thumb, 250)
        await sleep(60)
        expect(x.get()).toBeGreaterThan(102)

        // Press again and hold the pointer still
        event("pointerdown", thumb, 300)
        const caught = x.get()
        await sleep(300)
        expect(x.get()).toBeCloseTo(caught, 0)

        // A write while it's held isn't pulled back to the limit
        x.set(50)
        await sleep(500)
        expect(x.get()).toBe(50)
        event("pointerup", thumb, 300)
    })

    test("a drag that carries on after its listeners are removed keeps no copy", () => {
        const viewer = document.createElement("div")
        const photo = document.createElement("div")
        viewer.appendChild(photo)
        document.body.appendChild(viewer)
        const bounds = constrain(viewer)
        const props: any = { dragConstraints: bounds }
        const host: any = {
            readProps: () => props,
            visualElement: { current: photo },
            getAxisMotionValue: () => ({ get: () => 0 }),
        }
        constraintsHooks.sync!(host)

        // Unmounted mid-drag, as React can, then the pointer moves
        constraintsHooks.remove!(host)
        expect(constraintsHooks.get!(host)).toBeUndefined()
        expect(() => bounds.at()).toThrow()

        // Mounted again, it shares them again
        constraintsHooks.sync!(host)
        expect(constraintsHooks.get!(host)).toBeDefined()
    })
})
