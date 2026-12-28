import type { PoseHit } from "../pointer/observe-hits"
import { clamp, invariant, SubscriptionManager } from "motion-utils"
import { isPoseLayout, liveLayouts } from "./live"
import { cancelFrame, frame } from "../frameloop"
import { addToScope } from "../scope/active"
import {
    resolveElements,
    type ElementOrSelector,
} from "../utils/resolve-elements"
import { collectMotionValues, type MotionValue } from "../value"
import type { Camera, Point2, Pose } from "./math"
import type { Surface } from "./surface"
import type { Pages } from "../value/paginate"
import type { Exit, ItemPresence } from "./presence"

/**
 * A description of where every item of a collection is. The only place
 * an arrangement's geometry is written.
 *
 * ```javascript
 * const shelf = {
 *     value: pages,
 *     at: (i, p) => ({ x: (i - p) * pitch.get() }),
 * }
 * ```
 *
 * @public
 */
export interface Arrangement<P = any> {
    /**
     * The value, or values, that gestures write to move the arrangement.
     * Other motion values read in `at()`, like a spacing, update the
     * arrangement when they change, but gestures never write to them.
     */
    value?: MotionValue<number> | MotionValue<number>[]

    /**
     * Where item `index` is when the value is `position`. It must be pure:
     * to follow the pointer, a drag calls it with positions it tries and
     * never commits. Read `position`, not `value.get()`.
     *
     * Return nothing to hide an item.
     */
    at(index: number, position: P): Pose | null | undefined

    /**
     * How the pointer moves through the arrangement. By default, the
     * grabbed item follows the pointer.
     */
    surface?: Surface
}

/**
 * A transition between arrangements: how to show item `index`, given
 * where the live arrangement puts it.
 */
export interface PoseTransition {
    mix(index: number, pose: Pose | null | undefined): Pose | null | undefined
    stop(): void
    /**
     * Values the transition reads itself, like its progress. Their
     * changes aren't changes of geometry.
     */
    owned?: MotionValue[]
}

/**
 * The centre and size of an item's CSS slot, in the parent's pixels.
 */
export interface Slot extends Point2 {
    width: number
    height: number
}

export interface PoseEvents {
    set: (next?: Arrangement, previous?: Arrangement, stopped?: boolean) => void
    geometry: () => void
    /**
     * `items()` changed the members or their order. Follow items by
     * element: their indexes change.
     */
    items: (next: HTMLElement[], previous: HTMLElement[]) => void
    /**
     * The items were written to the DOM, after any change.
     */
    render: () => void
}

/**
 * Options for `layout.items()`.
 *
 * @public
 */
export interface ItemsOptions extends ItemPresence {
    /**
     * The item to keep in view. With pages from `paginate(number, { count })`,
     * the page moves with this item. Defaults to the item on the current
     * page, or the one that takes its place when it leaves.
     */
    focus?: Element

    /**
     * The index of the first item. For a window onto a longer collection,
     * as when only items near the view are in the DOM.
     */
    first?: number
}

/**
 * Something observed against a pose's items, like a pointer stream for
 * `"hit"`. It brings its own detector, so a pose carries none.
 */
export interface PoseObservable {
    observe(
        name: "hit",
        layout: PoseLayout,
        callback: (hit: PoseHit) => void
    ): VoidFunction
}

/**
 * A collection placed by an arrangement, from `pose()`.
 *
 * @public
 */
export interface PoseLayout {
    readonly elements: HTMLElement[]
    readonly parent: HTMLElement

    /**
     * The index of `elements[0]`: `0` unless `items()` set a window.
     */
    readonly first: number
    readonly arrangement?: Arrangement

    /**
     * The writable values of the current arrangement.
     */
    readonly values: MotionValue<number>[]

    /**
     * Change the arrangement now. Use `animatePose()` to animate to it.
     */
    set(arrangement: Arrangement): void

    /**
     * Change the items, in order: add, remove, filter, sort or reorder.
     * Inside `animateLayout()`, items that stay move to their new places,
     * new items enter and removed items exit. Otherwise it's immediate.
     *
     * ```javascript
     * animateLayout(() => layout.items(cards.filter(isVisible)))
     * ```
     *
     * Items must be children of the parent, or detached (they're added
     * to it). The parent's children follow the new order. Removed items
     * leave the order, gestures and pages at once, and the DOM once
     * they've exited.
     */
    items(elements: ElementOrSelector, options?: ItemsOptions): void

    /**
     * Return positioning to CSS. The layout can be `set()` again.
     */
    remove(): void

    /**
     * Return positioning to CSS and release everything the layout holds,
     * including gestures attached to it.
     */
    stop(): void

    /**
     * The latest values of `values`.
     */
    read(): number[]

    /**
     * Where the arrangement puts item `index` for candidate `values`.
     * Reads nothing else and writes nothing.
     */
    at(index: number, values: number[]): Pose | null | undefined

    /**
     * Where item `index` is shown, including a running transition.
     */
    shown(index: number, values?: number[]): Pose | null | undefined

    /**
     * Where item `index` was drawn by the latest render: what's on
     * screen. Reads no values, so geometry derived from it is computed
     * once per render, however often it's asked for. Without an
     * arrangement, items are where CSS places them: an empty pose.
     */
    painted(index: number): Pose | null | undefined

    /**
     * Changes whenever what `painted()`, `slot()` or `camera()` return
     * can change, so geometry derived from them can be cached.
     */
    readonly version: number

    /**
     * The centre of item `index`'s CSS slot, and the parent's camera, in
     * the parent's pixels. Measured when an arrangement is set and the
     * parent resizes.
     */
    slot(index: number): Slot
    camera(): Camera | undefined

    on<K extends keyof PoseEvents>(
        name: K,
        callback: PoseEvents[K]
    ): VoidFunction

    /**
     * Observe a source against the items, like entries of a pointer:
     *
     * ```javascript
     * layout.on("hit", pointer(stage), ({ index, cause }) => {})
     * ```
     */
    on(
        name: "hit",
        source: PoseObservable,
        callback: (hit: PoseHit) => void
    ): VoidFunction

    transition?: PoseTransition
}

/**
 * Pass `values` to `at()` as the arrangement expects them: one number,
 * or an array for an arrangement of several values.
 */
const position = (arrangement: Arrangement, values: number[]) =>
    Array.isArray(arrangement.value) ? values : values[0]

const toArray = (value?: MotionValue<number> | MotionValue<number>[]) =>
    value ? ([] as MotionValue<number>[]).concat(value) : []

/**
 * Place a collection of elements with an arrangement, and keep it
 * placed as the arrangement's values change.
 *
 * ```javascript
 * const pages = paginate(0, { count: cards.length })
 * const pitch = motionValue(180)
 *
 * const layout = pose(cards, {
 *     value: pages,
 *     at: (i, p) => ({ x: (i - p) * pitch.get() }),
 * })
 * ```
 *
 * Positions are relative to each item's CSS slot, so items usually
 * share one slot (for instance, absolutely positioned in the centre of
 * their parent). Without an arrangement, CSS places them.
 *
 * @public
 */
export function pose(initial?: Arrangement): PoseLayout
export function pose(
    elements: ElementOrSelector,
    initial?: Arrangement
): PoseLayout
export function pose(
    elements?: ElementOrSelector | Arrangement,
    initial?: Arrangement
): PoseLayout {
    /**
     * `pose()` or `pose(arrangement)`: no items yet, `items()` adds them.
     */
    if (
        typeof elements === "object" &&
        elements &&
        typeof (elements as Arrangement).at === "function" &&
        !("length" in (elements as object))
    ) {
        initial = elements as Arrangement
        elements = undefined
    }
    const items = resolveElements(elements as ElementOrSelector) as HTMLElement[]
    /**
     * An empty layout takes the parent of the items `items()` first adds.
     */
    let parent = items[0]?.parentElement as HTMLElement
    /**
     * Listeners can remove themselves (a gesture's cleanup on stop), so
     * each notification runs over a copy.
     */
    const setListeners = new Set<PoseEvents["set"]>()
    const set = {
        add: (fn: PoseEvents["set"]) => {
            setListeners.add(fn)
            return () => setListeners.delete(fn)
        },
        notify: (...args: Parameters<PoseEvents["set"]>) =>
            [...setListeners].forEach((fn) => fn(...args)),
        clear: () => setListeners.clear(),
    }
    const geometry = new SubscriptionManager<PoseEvents["geometry"]>()
    const membership = new SubscriptionManager<PoseEvents["items"]>()
    const rendered = new SubscriptionManager<PoseEvents["render"]>()
    const originals = new Map<HTMLElement, string[]>()
    const props = ["transform", "opacity", "zIndex", "pointerEvents"] as const

    let arrangement: Arrangement | undefined
    let values: MotionValue<number>[] = []
    let slots: Slot[] = []
    let camera: Camera | undefined
    let measured = false
    let resize: ResizeObserver | undefined
    let stopped = false
    let first = 0
    /**
     * Poses as drawn by the latest render, by index.
     */
    let drawn: (Pose | null | undefined)[] = []
    let version = 0
    /**
     * The latest arrangement, also once CSS places the items, so pages
     * keep counting the items while they're in a CSS layout.
     */
    let latest: Arrangement | undefined

    /**
     * Items that have left and are still shown on their way out.
     */
    const exits = new Map<HTMLElement, Exit>()

    /**
     * The motion values render read last time, with their subscriptions.
     */
    const subscriptions = new Map<MotionValue, VoidFunction>()

    const read = () => values.map((v) => v.get())

    const at = (index: number, v: number[]) =>
        arrangement
            ? arrangement.at(index + first, position(arrangement, v))
            : null

    const shown = (index: number, v = read()) => {
        const p = at(index, v)
        return layout.transition ? layout.transition.mix(index, p) : p
    }

    function measure() {
        measured = true
        version++
        slots = items.map((el) => ({
            x: el.offsetLeft + el.offsetWidth / 2,
            y: el.offsetTop + el.offsetHeight / 2,
            width: el.offsetWidth,
            height: el.offsetHeight,
        }))
        camera = undefined
        if (typeof getComputedStyle === "undefined" || !parent) return
        const style = getComputedStyle(parent)
        const d = parseFloat(style.perspective)
        if (d) {
            const [x, y] = (style.perspectiveOrigin || "")
                .split(" ")
                .map(parseFloat)
            camera = {
                d,
                x: isNaN(x) ? parent.clientWidth / 2 : x,
                y: isNaN(y) ? parent.clientHeight / 2 : y,
            }
        }
    }

    function write(el: HTMLElement, p: Pose | null | undefined) {
        const { style } = el
        /**
         * Hidden: not seen, and not in the way of the pointer either.
         */
        const authored = originals.get(el)?.[3] || ""
        if (!p) {
            style.opacity = "0"
            style.pointerEvents = "none"
            return
        }
        if (style.pointerEvents !== authored) style.pointerEvents = authored
        const { x = 0, y = 0, z, rotateX, rotateY, rotateZ, scale = 1 } = p
        const scaled = scale === 1 ? "" : ` scale(${scale})`
        const transform =
            z || rotateX || rotateY || rotateZ
                ? `translate3d(${x}px, ${y}px, ${z || 0}px) rotateY(${
                      rotateY || 0
                  }deg) rotateX(${rotateX || 0}deg) rotateZ(${
                      rotateZ || 0
                  }deg)` + scaled
                : `translate(${x}px, ${y}px)` + scaled
        if (style.transform !== transform) style.transform = transform
        style.opacity = p.opacity === undefined ? "" : String(p.opacity)
        style.zIndex = z === undefined ? "" : String(Math.round(z))
    }

    /**
     * Render, collecting every motion value read on the way. A change to
     * any of them renders again on the next frame. A change to one that
     * isn't a writable value (a spacing, a curve) also tells gestures the
     * geometry changed, so a held drag can keep its grip.
     */
    function render() {
        if (!arrangement || stopped) return
        const collected: MotionValue[] = []
        const previous = collectMotionValues.current
        collectMotionValues.current = collected
        try {
            const v = read()
            drawn.length = items.length
            for (let i = 0; i < items.length; i++) {
                write(items[i], (drawn[i] = shown(i, v)))
            }
            version++
        } finally {
            collectMotionValues.current = previous
        }
        rendered.notify()

        for (const value of collected) {
            if (subscriptions.has(value)) continue
            subscriptions.set(
                value,
                value.on("change", () => {
                    frame.render(render)
                    if (
                        !values.includes(value as MotionValue<number>) &&
                        !layout.transition?.owned?.includes(value)
                    ) {
                        geometry.notify()
                    }
                })
            )
        }
        for (const [value, unsubscribe] of subscriptions) {
            if (collected.includes(value)) continue
            subscriptions.delete(value)
            /**
             * A value this layout no longer reads may still be coming to
             * rest (a released page). Losing its last subscriber would
             * stop that, so keep watching until it has.
             */
            const done = () => {
                unsubscribe()
                offs.forEach((off) => off())
            }
            const offs = [
                value.on("animationComplete", done),
                value.on("change", () => {}),
            ]
            unsubscribe()
            const check = () =>
                value.animation || (value as any).holder
                    ? frame.postRender(check)
                    : done()
            frame.postRender(check)
        }
    }

    const note = (el: HTMLElement) =>
        originals.has(el) ||
        originals.set(
            el,
            props.map((key) => el.style[key])
        )

    const restore = (el: HTMLElement, style = originals.get(el)) => {
        style && props.forEach((key, i) => (el.style[key] = style[i]))
        originals.delete(el)
    }

    function release() {
        cancelFrame(render)
        subscriptions.forEach((unsubscribe) => unsubscribe())
        subscriptions.clear()
        originals.forEach((_, el) => restore(el))
    }

    const layout: PoseLayout = {
        elements: items,
        get parent() {
            return parent
        },
        get first() {
            return first
        },
        get arrangement() {
            return arrangement
        },
        get values() {
            return values
        },
        get version() {
            return version
        },
        read,
        at,
        shown,
        painted: (i) =>
            arrangement ? (i in drawn ? drawn[i] : shown(i)) : {},
        slot: (i) => {
            if (!measured) measure()
            return slots[i] || { x: 0, y: 0, width: 0, height: 0 }
        },
        camera: () => {
            if (!measured) measure()
            return camera
        },
        set(next) {
            if (stopped) return
            const previous = arrangement
            layout.transition?.stop()
            arrangement = next
            if (next.value) latest = next
            values = toArray(next.value)
            items.forEach(note)
            measure()
            render()
            set.notify(next, previous)
        },
        items(input, { focus, first: nextFirst = 0, ...presence } = {}) {
            if (stopped) return
            const next = resolveElements(input) as HTMLElement[]
            const members = new Set(next)
            invariant(
                members.size === next.length,
                "layout.items(): an element is listed twice."
            )
            /**
             * The same items in the same order: nothing to do. Frameworks
             * hand over equal lists on every render.
             */
            if (
                nextFirst === first &&
                next.length === items.length &&
                next.every((el, i) => el === items[i])
            ) {
                return
            }
            if (!parent) {
                parent = next.find((el) => el.parentElement)
                    ?.parentElement as HTMLElement
                invariant(
                    !!parent || !next.length,
                    "layout.items(): an empty pose() takes its parent from the items, so at least one must be in the DOM."
                )
                if (parent) observe()
            }
            next.forEach((el) =>
                invariant(
                    !el.parentElement || el.parentElement === parent,
                    "layout.items(): items must be children of the layout's parent, or detached."
                )
            )
            const before = items.slice()
            const removed = before.filter((el) => !members.has(el))
            const pending = (layout as any).pending as
                | {
                      changed: boolean
                      presence: ItemPresence
                      leave(el: HTMLElement, own?: string[]): boolean
                  }
                | undefined

            /**
             * Pages that count the items keep the same item in view, or
             * the one that takes its place.
             */
            const counting = arrangement?.value ? arrangement : latest
            const pages =
                counting && !Array.isArray(counting.value)
                    ? (counting.value as Pages | undefined)
                    : undefined
            /**
             * An empty layout can't have a count of zero pages yet:
             * `paginate(0, { count: 1 })` counts its items too.
             */
            const counted =
                pages?.recount &&
                (pages.count === before.length ||
                    (!before.length && pages.count === 1)) &&
                !first &&
                !nextFirst
            /**
             * How far the item in view, or the one a page change is
             * heading for, moves in the order.
             */
            let shift = 0
            if (counted && next.length && before.length) {
                const latest = pages.held ? pages.get() : pages.target
                const shown = clamp(0, before.length - 1, Math.round(latest))
                let index = next.indexOf(
                    (focus as HTMLElement) || before[shown]
                )
                if (index < 0) index = Math.min(shown, next.length - 1)
                shift = index - shown
            }

            const doc = parent.ownerDocument
            const active = doc.activeElement
            const lost = removed.find((el) => el.contains(active))

            /**
             * Items coming back while they exit stop exiting.
             */
            next.forEach((el) => exits.get(el)?.restore())

            /**
             * The parent's children follow the new order, so CSS layout
             * and focus order agree with it. Only items out of place move.
             */
            let cursor: ChildNode | null =
                [...parent.children].find(
                    (el) =>
                        members.has(el as HTMLElement) ||
                        before.includes(el as HTMLElement)
                ) || null
            for (const el of next) {
                if (el === cursor) cursor = el.nextSibling
                else parent.insertBefore(el, cursor)
            }
            if (
                active instanceof HTMLElement &&
                active !== doc.activeElement &&
                active.isConnected
            ) {
                active.focus({ preventScroll: true })
            }

            items.splice(0, items.length, ...next)
            drawn = []
            first = nextFirst
            if (arrangement) next.forEach(note)

            if (pending) {
                pending.changed = true
                pending.presence = presence
            }
            for (const el of removed) {
                const own = originals.get(el)
                originals.delete(el)
                if (pending?.leave(el, own)) continue
                restore(el, own)
                el.parentElement === parent && el.remove()
            }

            if (counted) {
                /**
                 * Move the page with its item, and carry on any page
                 * change from there, at the speed it was going.
                 */
                const moving = pages.isAnimating() && !pages.held
                const velocity = pages.getVelocity()
                const target = pages.target + shift
                const latest = pages.get()
                if (shift || moving) pages.stop()
                pages.recount!(next.length)
                if (shift) pages.jump(latest + shift)
                if (moving) {
                    /**
                     * Through the pages' own goTo(), which already carries
                     * the animation engine, so pose() doesn't.
                     */
                    pages.goTo(pages.stops.indexOf(pages.resolve(target)), {
                        type: "spring",
                        visualDuration: 0.4,
                        bounce: 0,
                        velocity,
                    })
                }
            }

            if (lost) {
                const target = (focus ||
                    next[Math.min(before.indexOf(lost), next.length - 1)]) as
                    | HTMLElement
                    | undefined
                target?.focus({ preventScroll: true })
            }

            measure()
            render()
            membership.notify(next, before)
            geometry.notify()
        },
        remove() {
            if (!arrangement) return
            const previous = arrangement
            layout.transition?.stop()
            arrangement = undefined
            values = []
            drawn = []
            version++
            release()
            set.notify(undefined, previous)
        },
        stop() {
            if (stopped) return
            const previous = arrangement
            layout.remove()
            exits.forEach((exit) => exit.finish())
            stopped = true
            liveLayouts.delete(layout)
            set.notify(undefined, previous, true)
            resize?.disconnect()
            set.clear()
            geometry.clear()
            membership.clear()
            rendered.clear()
        },
        on: (name: string, callback: any, observed?: any) =>
            observed
                ? callback.observe(name, layout, observed)
                : (name === "set"
                      ? set
                      : name === "items"
                        ? membership
                        : name === "render"
                          ? rendered
                          : geometry
                  ).add(callback),
    }

    function observe() {
        if (typeof ResizeObserver === "undefined" || !parent) return
        resize = new ResizeObserver(() => {
            measure()
            if (!arrangement) return
            frame.render(render)
            geometry.notify()
        })
        resize.observe(parent)
    }
    observe()

    /**
     * Transitions call this to render a frame between arrangements.
     */
    ;(layout as any).render = render
    ;(layout as any).measure = measure
    ;(layout as any).write = write
    ;(layout as any).exits = exits

    liveLayouts.add(layout)
    addToScope(layout.stop)
    if (initial) layout.set(initial)
    else if (parent) measure()

    return layout
}

export { isPoseLayout }
