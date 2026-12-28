import { SubscriptionManager } from "motion-utils"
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
     * The items were written to the DOM, after any change.
     */
    render: () => void
}

/**
 * Something observed against a pose's items, like a pointer stream for
 * `"hit"`. It brings its own detector, so a pose carries none.
 */
export interface PoseObservable {
    observe(
        name: string,
        layout: PoseLayout,
        callback: (...args: any[]) => void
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
        name: string,
        source: PoseObservable,
        callback: (...args: any[]) => void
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
export function pose(
    elements: ElementOrSelector,
    initial?: Arrangement
): PoseLayout {
    const items = resolveElements(elements) as HTMLElement[]
    const parent = items[0]?.parentElement as HTMLElement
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

    /**
     * The motion values render read last time, with their subscriptions.
     */
    const subscriptions = new Map<MotionValue, VoidFunction>()

    const read = () => values.map((v) => v.get())

    const at = (index: number, v: number[]) =>
        arrangement ? arrangement.at(index, position(arrangement, v)) : null

    const shown = (index: number, v = read()) => {
        const p = at(index, v)
        return layout.transition ? layout.transition.mix(index, p) : p
    }

    function measure() {
        measured = true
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
            for (let i = 0; i < items.length; i++) write(items[i], shown(i, v))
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

    function release() {
        cancelFrame(render)
        subscriptions.forEach((unsubscribe) => unsubscribe())
        subscriptions.clear()
        for (const [el, style] of originals) {
            props.forEach((key, i) => (el.style[key] = style[i]))
        }
        originals.clear()
    }

    const layout: PoseLayout = {
        elements: items,
        parent,
        get arrangement() {
            return arrangement
        },
        get values() {
            return values
        },
        read,
        at,
        shown,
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
            values = toArray(next.value)
            if (!originals.size) {
                for (const el of items) {
                    originals.set(
                        el,
                        props.map((key) => el.style[key])
                    )
                }
            }
            measure()
            render()
            set.notify(next, previous)
        },
        remove() {
            if (!arrangement) return
            const previous = arrangement
            layout.transition?.stop()
            arrangement = undefined
            values = []
            release()
            set.notify(undefined, previous)
        },
        stop() {
            if (stopped) return
            const previous = arrangement
            layout.remove()
            stopped = true
            liveLayouts.delete(layout)
            set.notify(undefined, previous, true)
            resize?.disconnect()
            set.clear()
            geometry.clear()
            rendered.clear()
        },
        on: (name: string, callback: any, observed?: any) =>
            observed
                ? callback.observe(name, layout, observed)
                : (name === "set"
                      ? set
                      : name === "render"
                        ? rendered
                        : geometry
                  ).add(callback),
    }

    if (typeof ResizeObserver !== "undefined" && parent) {
        resize = new ResizeObserver(() => {
            measure()
            if (!arrangement) return
            frame.render(render)
            geometry.notify()
        })
        resize.observe(parent)
    }

    /**
     * Transitions call this to render a frame between arrangements.
     */
    ;(layout as any).render = render
    ;(layout as any).measure = measure

    liveLayouts.add(layout)
    addToScope(layout.stop)
    if (initial) layout.set(initial)
    else if (parent) measure()

    return layout
}

export { isPoseLayout }
