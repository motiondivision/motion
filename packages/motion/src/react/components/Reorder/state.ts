import { frameData } from "../../../frame/index"
import type { Box, VisualElement } from "../../../render/VisualElement"
import { visualElementStore } from "../../../render/store"
import type { MotionValue } from "../../../value/index"
import type { DragControls } from "../../gestures/drag-controls"
import {
    centreOf,
    fillSlots,
    isEmpty,
    isInside,
    measure,
    measureVisual,
    moveShown,
    Point,
} from "./utils"

export type Axis = "x" | "y" | "xy"

export interface ItemState {
    value: any
    g: GroupState
    el?: HTMLElement | null
    x: MotionValue<number>
    y: MotionValue<number>
    props: any
    /** The drag controls given to the item's drag. */
    controls: DragControls
    mounted?: boolean
    /** A drag carried on from the item's previous group: its start is not a new drag. */
    adopted_?: boolean
}

export interface GroupState {
    /** The mounted items. */
    items: Set<ItemState>
    values: any[]
    onReorder: (order: any[], moved: any) => void
    axis: Axis
    el?: HTMLElement | null
    board?: BoardState
    /** The value of the item in the tab order, and the one last applied. */
    stop?: any
    applied?: any
    /** An order sent to `onReorder` from `from` that hasn't rendered yet. */
    pending?: any[]
    from?: any[]
    /** Each value's first index in `values`, and the array it is for. */
    index_?: Map<any, number>
    indexed_?: any[]
    /**
     * The tab stop worked out for [values, stop]: [values, stop, the tab
     * stop, its index in values (-1: it is `stop`)].
     */
    stop_?: [any[], any, any, number]
    /** The values the tab stops were last all applied for. */
    appliedFor_?: any[]
    /** The group is unmounting: its items don't move the tab stop. */
    gone_?: boolean
}

export interface BoardState {
    groups: Set<GroupState>
    canMove?: (value: any, from: any[], to: any[]) => boolean
}

/**
 * An item that moves to another group is a new item there: the move is
 * pending until it mounts, when it takes over the drag or the grab.
 */
interface Transfer {
    value: any
    to: GroupState
    /** The moved item's latest values, as it unmounted. */
    latest: Record<string, any>
    key?: boolean
    /** A keyboard move that also drops the item (Escape). */
    drop?: boolean
}

interface Drag {
    item?: ItemState
    /** The latest pointer position (client) and its offset from the item's centre. */
    p: Point
    grip: Point
    id: number
    moved?: boolean
    off: VoidFunction
}

interface Grab {
    item?: ItemState
    from: GroupState
    snapshot: any[]
}

let press: { item: ItemState; grip: Point } | undefined
let drag: Drag | undefined
let grab: Grab | undefined
let transfer: Transfer | undefined

const ve = (item?: ItemState): VisualElement | undefined =>
    ((item?.el && visualElementStore.get(item.el)) as VisualElement) ||
    undefined

const setWhileDrag = (item: ItemState | undefined, isActive: boolean) =>
    ve(item)?.animationState_?.setActive("whileDrag", isActive)

const subtract = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y })

const clientPoint = (event: any): Point => ({
    x: event.clientX,
    y: event.clientY,
})

const visualCentre = (item: ItemState) => centreOf(measureVisual(item.el!))

const on = (
    type: string,
    listener: (event: any) => void,
    options: any = true,
    remove?: boolean
) => (remove ? removeEventListener : addEventListener)(type, listener, options)

/**
 * Each value's first index in `values`, built once per `values` array.
 */
const indexOf = (g: GroupState) => {
    if (g.indexed_ !== g.values) {
        const index = (g.index_ = new Map())
        g.indexed_ = g.values
        g.values.forEach((v, i) => index.has(v) || index.set(v, i))
    }
    return g.index_!
}

/**
 * The items that are mounted and in `values`, in `values` order.
 */
export const shownItems = (g: GroupState) => {
    const index = indexOf(g)
    return [...g.items]
        .filter((item) => index.has(item.value))
        .sort((a, b) => index.get(a.value)! - index.get(b.value)!)
}

const valuesOf = (items: ItemState[]) => items.map((item) => item.value)

const boxesOf = (items: ItemState[]) => measure(items.map((item) => item.el))

/**
 * The layout direction from where the items are: a row, a column (also
 * for unmeasured items) or both (a grid, wrapped rows).
 */
export const detectAxis = (g: GroupState): Axis => {
    const boxes = boxesOf(shownItems(g))
    const [first] = boxes
    const lines = (axis: "x" | "y") =>
        boxes.every(({ [axis]: { min, max } }) => {
            const centre = (min + max) / 2
            return centre >= first[axis].min && centre <= first[axis].max
        })
    if (!first) return "y"
    const isColumn = lines("x")
    return isColumn ? "y" : lines("y") ? "x" : "xy"
}

/**
 * Roving tab order: one item of the group, the last focused or else the
 * first shown, is in the tab order. Items outside `values` keep theirs.
 */
const stopOf = (g: GroupState) => {
    const { values, stop } = g
    const cached = g.stop_
    if (cached && cached[0] === values && cached[1] === stop) return cached[2]
    const index = indexOf(g)
    let first = Infinity
    g.items.forEach((item) => {
        const i = index.get(item.value)
        i !== undefined &&
            (first = item.value === stop ? -1 : Math.min(first, i))
    })
    // A shown stop gives -1, which stays the minimum
    return (g.stop_ = [
        values,
        stop,
        first < 0 ? stop : values[first],
        first,
    ])[2]
}

export const tabIndexOf = (g: GroupState, item: ItemState, stop = stopOf(g)) =>
    item.props.tabIndex ??
    (indexOf(g).has(item.value) && item.value !== stop ? -1 : 0)

/**
 * Puts the items in or out of the tab order. With the values they were
 * last all applied for, only `only` and the items of the old and the new
 * tab stop change.
 */
export const applyStops = (g: GroupState, only?: ItemState) => {
    const stop = stopOf(g)
    const prev = g.applied
    const all = g.appliedFor_ !== g.values
    g.applied = stop
    g.appliedFor_ = g.values
    ;(only && !all && stop === prev ? [only] : g.items).forEach((item) => {
        const { el, value } = item
        if (all || item === only || value === stop || value === prev) {
            const tabIndex = tabIndexOf(g, item, stop)
            el && el.tabIndex !== tabIndex && (el.tabIndex = tabIndex)
        }
    })
}

/**
 * An item mounts: it may come before the tab stop worked out so far.
 */
export const joinGroup = (g: GroupState, item: ItemState) => {
    g.items.add(item)
    const cached = g.stop_
    const i = indexOf(g).get(item.value)
    if (cached && i !== undefined && cached[3] >= 0) {
        const isStop = item.value === g.stop
        if (isStop || i < cached[3]) {
            cached[2] = item.value
            cached[3] = isStop ? -1 : i
        }
    }
    applyStops(g, item)
}

/**
 * An item unmounts: only the tab stop's own item moves the tab stop.
 */
export const leaveGroup = (g: GroupState, item: ItemState) => {
    g.items.delete(item)
    if (item.value === g.stop_?.[2]) {
        g.stop_ = undefined
        g.gone_ || applyStops(g)
    }
}

export const focusItem = (item: ItemState) => {
    const { g } = item
    if (indexOf(g).has(item.value)) {
        g.stop = item.value
        applyStops(g)
    }
}

const focus = (item?: ItemState) => item?.el?.focus({ preventScroll: true })

/**
 * Copies the values `whileDrag` sets from the item's previous element, so
 * it carries on as it was rather than starting over.
 */
const takeOver = (item: ItemState, latest: Record<string, any>) => {
    const target = item.props.whileDrag
    const visualElement = ve(item)
    if (visualElement && target && typeof target === "object") {
        for (const key in target) {
            const v = latest[key]
            v !== undefined && visualElement.getValue(key, v)!.set(v)
        }
    }
}

const createPointerEvent = (type: string, d: Drag) => {
    const event = new PointerEvent(type, { isPrimary: true, button: 0 } as any)
    const value = (v: number) => ({ value: v })
    Object.defineProperties(event, {
        pointerId: value(d.id),
        clientX: value(d.p.x),
        clientY: value(d.p.y),
        pageX: value(d.p.x + scrollX),
        pageY: value(d.p.y + scrollY),
    })
    return event
}

/**
 * Called when an item mounts: it takes over a pending move to its group.
 */
export const mountItem = (item: ItemState) => {
    const t = transfer
    if (!t || t.value !== item.value) return
    transfer = undefined
    if (t.to !== item.g) return

    if (t.key) {
        focus(item)
        if (!t.drop && grab) {
            grab.item = item
            takeOver(item, t.latest)
            setWhileDrag(item, true)
        }
        return
    }

    const d = drag
    if (!d) return
    const previous = d.item
    previous?.mounted && previous.controls.cancel()
    d.item = item
    item.adopted_ = true

    // Under the pointer, as it was dragged in the previous group
    const centre = centreOf(boxesOf([item])[0])
    item.x.set(d.p.x - d.grip.x - centre.x)
    item.y.set(d.p.y - d.grip.y - centre.y)
    takeOver(item, t.latest)

    item.controls.start(createPointerEvent("pointerdown", d), {
        distanceThreshold: 0,
    })
    // A move where the pointer is starts the drag at once
    dispatchEvent(createPointerEvent("pointermove", d))
}

/**
 * Called as an item unmounts.
 */
export const unmountItem = (item: ItemState) => {
    const t = transfer
    if (t && t.value === item.value) {
        t.latest = { ...ve(item)?.latestValues }
    }
}

/**
 * Called a microtask after an item unmounted, unless it mounted again
 * (strict mode).
 */
export const removeItem = (item: ItemState) => {
    const isMoving = transfer?.value === item.value
    if (drag?.item === item) {
        isMoving ? (drag.item = undefined) : endDrag()
    }
    grab?.item === item && !isMoving && (grab = undefined)
}

/**
 * Keeps a grabbed item focused when React moves its element, which blurs
 * it.
 */
export const refocus = (item: ItemState) => {
    const active = document.activeElement
    grab?.item === item &&
        item.el !== active &&
        (!active || active === document.body) &&
        focus(item)
}

/* Pointer drags */

/**
 * Element (or ref) drag constraints, measured as each drag starts: the
 * item's layout box must stay within the element's box. Measured then,
 * rather than kept up to date, items that aren't dragged never move when
 * the constraints resize.
 */
export const measureConstraints = (item: ItemState, constraints: any) => {
    const element = "current" in constraints ? constraints.current : constraints
    if (!element) return false
    const outer = measureVisual(element)
    const inner = boxesOf([item])[0]
    const box: Record<string, number> = {}
    ;(["x", "y"] as const).forEach((axis) => {
        const [start, end] =
            axis === "x" ? ["left", "right"] : ["top", "bottom"]
        const a = outer[axis].min - inner[axis].min
        const b = outer[axis].max - inner[axis].max
        box[start] = Math.min(a, b)
        box[end] = Math.max(a, b)
    })
    return item.props.onMeasureDragConstraints?.(box) || box
}

export const pressItem = (item: ItemState, event: any) => {
    press = { item, grip: subtract(clientPoint(event), visualCentre(item)) }
}

export const startDrag = (item: ItemState, event: PointerEvent) => {
    const p = clientPoint(event)
    const grip =
        press?.item === item ? press.grip : subtract(p, visualCentre(item))
    press = undefined
    item.g.pending = undefined
    endDrag()

    const onMove = (e: PointerEvent) => {
        // A move that presses another button isn't a move of this drag
        if (e.pointerId === d.id && !(e.button > 0)) d.p = clientPoint(e)
    }
    /**
     * Ends as the pointer lifts (`onDragEnd` comes a frame later), before
     * the click it may make.
     */
    const onUp = (e: PointerEvent) => e.pointerId === d.id && endDrag()
    const listeners: [string, any][] = [
        ["pointermove", onMove],
        ["pointerup", onUp],
        ["pointercancel", onUp],
    ]
    const d: Drag = (drag = {
        item,
        p,
        grip,
        id: event.pointerId,
        off: () => listeners.forEach(([type, l]) => on(type, l, true, true)),
    })
    listeners.forEach(([type, l]) => on(type, l))
}

const stopClick = (event: Event) => {
    event.stopPropagation()
    event.preventDefault()
}

export const endDrag = (item?: ItemState) => {
    const d = drag
    if (!d || (item && d.item !== item)) return
    drag = undefined
    d.off()
    transfer && !transfer.key && (transfer = undefined)
    /**
     * The release of a drag that reordered isn't a click, whichever
     * element it lands on.
     */
    if (d.moved) {
        on("click", stopClick, { capture: true, once: true })
        setTimeout(() => on("click", stopClick, true, true))
    }
}

const threshold = 50
const maxSpeed = 1.5

const canScroll = (element: any, axis: "x" | "y") => {
    const [size, client, overflow] =
        axis === "x"
            ? ["scrollWidth", "clientWidth", "overflowX"]
            : ["scrollHeight", "clientHeight", "overflowY"]
    return (
        element[size] > element[client] &&
        /auto|scroll/.test((getComputedStyle(element) as any)[overflow])
    )
}

/**
 * The element around all the board's groups.
 */
const boardElement = (board: BoardState) => {
    const elements = [...board.groups].map((g) => g.el!).filter(Boolean)
    let element: Element | null = elements[0]
    while (element && !elements.every((e) => element!.contains(e))) {
        element = element.parentElement
    }
    return element
}

/**
 * Scrolls the nearest container (or the page) while the pointer is near
 * its edge: faster closer to it, in px per ms, whatever the frame rate.
 * Along a group's axis, that's the container around the group. Across it,
 * in a board, the container around all its groups.
 */
const autoScroll = (d: Drag, g: GroupState) => {
    const { board } = g
    ;(["x", "y"] as const).forEach((axis) => {
        const isOwn = g.axis.includes(axis)
        if (!isOwn && !board) return
        let element: any = isOwn ? g.el : boardElement(board!)
        const root = document.documentElement
        while (
            element &&
            element !== root &&
            element !== document.body &&
            !canScroll(element, axis)
        ) {
            element = element.parentElement
        }
        const isWindow =
            !element || element === root || element === document.body
        const isX = axis === "x"
        const { min, max } = isWindow
            ? { min: 0, max: isX ? innerWidth : innerHeight }
            : measureVisual(element)[axis]
        const p = d.p[axis]
        const speed = (distance: number) =>
            maxSpeed * (1 - Math.max(distance, 0) / threshold) ** 2
        const v =
            max - p < threshold
                ? speed(max - p)
                : p - min < threshold
                ? -speed(p - min)
                : 0
        if (!v) return
        const amount = v * frameData.delta
        const [scroll, range] = isWindow
            ? isX
                ? [scrollX, root.scrollWidth - innerWidth]
                : [scrollY, root.scrollHeight - innerHeight]
            : isX
            ? [element.scrollLeft, element.scrollWidth - element.clientWidth]
            : [element.scrollTop, element.scrollHeight - element.clientHeight]
        if (amount > 0 ? scroll < range : scroll > 0) {
            isWindow
                ? scrollBy(isX ? amount : 0, isX ? 0 : amount)
                : (element[isX ? "scrollLeft" : "scrollTop"] = scroll + amount)
        }
    })
}

/**
 * The board's group under `p`, topmost first: not one inside the dragged
 * item, and not one around or inside its group (lists of lists).
 */
const groupAt = (board: BoardState, item: ItemState, p: Point) => {
    const source = item.g.el!
    const isAllowed = (g: GroupState) =>
        g === item.g ||
        (!!g.el && !g.el.contains(source) && !source.contains(g.el))
    const groups = new Map<Element, GroupState>()
    board.groups.forEach((g) => g.el && groups.set(g.el, g))

    if (!document.elementsFromPoint) {
        return [...groups.values()].find(
            (g) => isAllowed(g) && isInside(measure([g.el])[0], p)
        )
    }

    for (const hit of document.elementsFromPoint(p.x, p.y)) {
        if (item.el?.contains(hit)) continue
        for (let n: Element | null = hit; n; n = n.parentElement) {
            const g = groups.get(n)
            if (g) {
                if (isAllowed(g)) return g
                break
            }
        }
    }
}

/**
 * The index of the box whose centre is nearest `p`.
 */
const nearest = (boxes: Box[], p: Point) => {
    let found = -1
    let best = Infinity
    boxes.forEach((box, i) => {
        const { x, y } = centreOf(box)
        const distance = Math.hypot(x - p.x, y - p.y)
        distance < best && ((best = distance), (found = i))
    })
    return found
}

/**
 * `to`'s values with `value` inserted where `p` falls among its shown items.
 */
const insertAt = (to: GroupState, p: Point, value: any) => {
    const shown = shownItems(to)
    const boxes = boxesOf(shown)
    const axis = to.axis === "x" ? "x" : "y"
    let i =
        to.axis === "xy"
            ? nearest(boxes, p)
            : boxes.filter((box) => centreOf(box)[axis] < p[axis]).length
    i < 0 && (i = shown.length)
    const order = to.values.filter((v) => v !== value)
    const last = shown[shown.length - 1]
    order.splice(
        shown[i]
            ? order.indexOf(shown[i].value)
            : last
            ? order.indexOf(last.value) + 1
            : order.length,
        0,
        value
    )
    return order
}

const moveTo = (
    item: ItemState,
    to: GroupState,
    order: any[],
    t: Partial<Transfer> = {}
) => {
    const { g, value } = item
    transfer = { value, to, latest: {}, ...t }
    g.onReorder(
        g.values.filter((v) => v !== value),
        value
    )
    to.onReorder(order, value)
}

const reorder = (item: ItemState, order: any[]) => {
    const { g } = item
    g.pending = order
    g.from = g.values
    g.onReorder(order, item.value)
}

/**
 * Called every frame of a pointer drag: scrolls, then moves the item past
 * the neighbour it moves towards once its leading edge passed that
 * neighbour's centre (in a grid, into
 * the slot whose centre is nearest), or into the board's group under it.
 */
export const dragItem = (item: ItemState, velocity: Point) => {
    const d = drag
    if (!d || d.item !== item) return
    const { g } = item
    autoScroll(d, g)
    if (transfer || g.pending) return

    // Where the item is: by the pointer, which it follows
    const p = subtract(d.p, d.grip)
    const { board } = g
    const to = board && groupAt(board, item, p)
    if (to && to !== g) {
        if (board!.canMove?.(item.value, g.values, to.values) !== false) {
            d.moved = true
            moveTo(item, to, insertAt(to, p, item.value))
        }
        return
    }

    const shown = shownItems(g)
    const i = shown.indexOf(item)
    if (i < 0) return
    let j = -1
    if (g.axis === "xy") {
        j = nearest(boxesOf(shown), p)
        j === i && (j = -1)
    } else {
        const axis = g.axis
        // Only the item and its neighbours are measured
        const boxes: Box[] = []
        const near = [i - 1, i, i + 1].filter((k) => shown[k])
        boxesOf(near.map((k) => shown[k])).forEach(
            (box, k) => (boxes[near[k]] = box)
        )
        const { min, max } = boxes[i][axis]
        const half = (max - min) / 2
        const centre = (min + max) / 2
        for (const k of [i + 1, i - 1]) {
            const box = boxes[k]
            if (!box) continue
            const next = (box[axis].min + box[axis].max) / 2
            const isAfter = next > centre
            // Only the neighbour it's moving towards, by its leading edge
            if (
                velocity[axis] &&
                isAfter === velocity[axis] > 0 &&
                (isAfter ? p[axis] + half > next : p[axis] - half < next)
            ) {
                j = k
                break
            }
        }
    }
    if (j >= 0) {
        d.moved = true
        reorder(item, moveShown(g.values, valuesOf(shown), i, j))
    }
}

/* Keyboard */

const directions: Record<string, Point> = {
    ArrowRight: { x: 1, y: 0 },
    ArrowLeft: { x: -1, y: 0 },
    ArrowDown: { x: 0, y: 1 },
    ArrowUp: { x: 0, y: -1 },
}

/**
 * The index among `shown` that `key` goes to from `i`: one place along
 * the axis, the nearest item in the row above or below in a grid, either
 * end. `undefined` if the key doesn't go along the group's axis.
 */
const targetOf = (
    g: GroupState,
    shown: ItemState[],
    i: number,
    key: string
): number | undefined => {
    if (key === "Home") return 0
    if (key === "End") return shown.length - 1
    const dir = directions[key]
    if (!dir) return
    const { axis } = g
    if (dir.x) {
        if (axis === "y") return
        const isRTL = g.el && getComputedStyle(g.el).direction === "rtl"
        return i + (isRTL ? -dir.x : dir.x)
    }
    if (axis === "x") return
    if (axis === "y") return i + dir.y

    // The nearest row that way, then the nearest column in it
    const boxes = boxesOf(shown)
    const box = boxes[i]
    if (isEmpty(box)) return i + dir.y
    const centre = centreOf(box)
    let found = -1
    let bestY = 0
    let bestX = 0
    boxes.forEach((other, k) => {
        const c = centreOf(other)
        const dy = (c.y - centre.y) * dir.y
        const dx = Math.abs(c.x - centre.x)
        if (k === i || dy * 2 < box.y.max - box.y.min) return
        if (found < 0 || dy < bestY - 1 || (dy < bestY + 1 && dx < bestX)) {
            found = k
            bestY = dy
            bestX = dx
        }
    })
    return found
}

const stopGrab = () => {
    const item = grab?.item
    grab = undefined
    setWhileDrag(item, false)
}

const startGrab = (item: ItemState) => {
    stopGrab()
    const { g } = item
    g.pending = undefined
    grab = { item, from: g, snapshot: g.values.slice() }
    setWhileDrag(item, true)
}

/**
 * Moves a grabbed item into the nearest board group that way that takes
 * it, in line with where it is now.
 */
const moveToGroup = (item: ItemState, dir: Point) => {
    const { g, value } = item
    const { board } = g
    if (!board) return false
    const groups = [...board.groups].filter(
        (other) =>
            other !== g &&
            other.el &&
            !other.el.contains(g.el!) &&
            !g.el!.contains(other.el)
    )
    const [from, own] = measure([g.el, item.el])
    const p = centreOf(own)
    const fromCentre = centreOf(from)
    const candidates = measure(groups.map((other) => other.el))
        .map((box, i) => {
            const axis = dir.x ? "x" : "y"
            const cross = dir.x ? "y" : "x"
            const gap =
                dir[axis] > 0
                    ? box[axis].min - from[axis].max
                    : from[axis].min - box[axis].max
            return {
                g: groups[i],
                box,
                gap,
                offset: Math.abs(centreOf(box)[cross] - fromCentre[cross]),
            }
        })
        .filter(({ box, gap }) => !isEmpty(box) && gap >= 0)
        .sort((a, b) => a.gap - b.gap || a.offset - b.offset)

    for (const { g: to } of candidates) {
        if (board.canMove?.(value, g.values, to.values) !== false) {
            moveTo(item, to, insertAt(to, p, value), { key: true })
            return true
        }
    }
    return false
}

/**
 * Escape: puts the shown items back in the order they had at the grab,
 * into the slots they hold now, and an item moved to another group back
 * where it was.
 */
const cancelGrab = (item: ItemState) => {
    const { from, snapshot } = grab!
    const { g, value } = item
    stopGrab()
    const restore = (values: any[]) => {
        const shown = valuesOf(shownItems(from))
        const members = snapshot.filter(
            (v) => values.includes(v) && (v === value || shown.includes(v))
        )
        return fillSlots(values, members, members)
    }
    if (g === from) {
        const order = restore(g.values)
        order.some((v, i) => v !== g.values[i]) && g.onReorder(order, value)
    } else {
        const order = from.values.slice()
        order.splice(Math.min(snapshot.indexOf(value), order.length), 0, value)
        moveTo(item, from, restore(order), { key: true, drop: true })
    }
}

/**
 * Handles a key pressed on an item. Returns whether it used it.
 */
export const keyDown = (item: ItemState, key: string): boolean | void => {
    // A move to another group renders first
    if (transfer) return
    const isGrabbed = grab?.item === item
    if (key === " ") {
        isGrabbed ? stopGrab() : startGrab(item)
        return true
    }
    if (key === "Escape") return isGrabbed && (cancelGrab(item), true)

    const { g } = item
    const shown = shownItems(g)
    const i = shown.indexOf(item)
    if (i < 0) return
    const j = targetOf(g, shown, i, key)
    const isAlong = j !== undefined

    if (!isGrabbed) {
        const target = isAlong && shown[j]
        target && focus(target)
        return isAlong
    }

    if (isAlong && shown[j]) {
        j !== i &&
            g.onReorder(moveShown(g.values, valuesOf(shown), i, j), item.value)
        return true
    }
    const dir = directions[key]
    return (dir && moveToGroup(item, dir)) || isAlong
}

/**
 * Called when an item loses focus: a grab ends when focus doesn't come
 * back (React moving the element blurs it, and the item refocuses).
 */
export const blurItem = (item: ItemState) =>
    grab?.item === item &&
    queueMicrotask(
        () =>
            grab?.item === item &&
            document.activeElement !== item.el &&
            stopGrab()
    )
