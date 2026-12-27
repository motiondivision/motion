import { time } from "../frameloop/sync-time"
import { draggedElements } from "../gestures/drag/dragged"
import { addToScope } from "../scope/active"
import {
    resolveElements,
    type ElementOrSelector,
} from "../utils/resolve-elements"
import type { MotionValue } from "../value"
import { holdValue } from "../value/hold"
import { localPoint } from "../geometry/plane"
import type { Point2 } from "./math"
import type { Arrangement, PoseLayout } from "./pose"
import { releaseValue, type ReleaseOptions } from "./release"
import type { Bounds } from "./solve"
import { items, type Grip } from "./surface"

/**
 * @public
 */
export interface DragPoseOptions extends ReleaseOptions {
    /**
     * The element that listens for the press, if not the layout's
     * parent. It receives pointer events on behalf of the layout. It
     * doesn't change how the pointer moves the arrangement: that's the
     * arrangement's `surface`.
     */
    listenOn?: ElementOrSelector
}

/**
 * Hard limits for the solver. Elastic limits are left open so the drag
 * can pull past them, and `constrain()` resists the pull.
 */
const boundsOf = (values: MotionValue<number>[]): Bounds =>
    values.map((v) => {
        const l = v.limits
        return l && !l.elastic
            ? [l.min ?? -Infinity, l.max ?? Infinity]
            : undefined
    })

/**
 * Velocity of each value, per second, from the last 100ms of samples,
 * as drag measures the pointer. A pause before release is a release
 * without velocity.
 */
function velocityTracker() {
    let samples: { t: number; v: number[] }[] = []
    return {
        reset: () => (samples = []),
        add(v: number[]) {
            const t = time.now()
            samples.push({ t, v })
            while (samples.length > 2 && t - samples[0].t > 100) samples.shift()
        },
        get(): number[] {
            const last = samples[samples.length - 1]
            const first = samples[0]
            if (!last || last === first || time.now() - last.t > 60) {
                return last ? last.v.map(() => 0) : []
            }
            const dt = (last.t - first.t) / 1000
            return last.v.map((v, i) => (dt ? (v - first.v[i]) / dt : 0))
        },
    }
}

/**
 * Drag an arrangement. Called by `drag(layout)`.
 *
 * The press holds the arrangement's values, so other inputs (the wheel,
 * `next()`) can't move them, and stops their animations. Each pointer
 * move asks the surface for the values that put the arrangement under
 * the pointer and writes them once. The release throws them, and their
 * own rules decide where they come to rest.
 *
 * Changing the arrangement during a drag carries the same press on:
 * the pointer stays captured and the grip continues from where it is,
 * with a fresh velocity.
 */
export function dragPose(
    layout: PoseLayout,
    options: DragPoseOptions = {}
): VoidFunction {
    const listener = options.listenOn
        ? (resolveElements(options.listenOn)[0] as HTMLElement)
        : layout.parent
    if (!listener) return () => {}

    const owner = {}
    const velocity = velocityTracker()
    let session:
        | {
              id: number
              grip: Grip
              values: MotionValue<number>[]
              index: number
              point: Point2
              arrangement: Arrangement
              local: ReturnType<typeof localPoint>
          }
        | undefined

    /**
     * Touch drags instead of panning, and presses don't select text
     * (WebKit needs the prefixed property).
     */
    const { style } = listener
    const styles = ["touch-action", "user-select", "-webkit-user-select"]
    const previous = styles.map((key) => style.getPropertyValue(key))
    styles.forEach((key) => style.setProperty(key, "none"))

    const holds = () => session!.values.every((v) => v.holder === owner)

    function grab(
        arrangement: Arrangement,
        index: number,
        continuing: boolean
    ) {
        const surface = arrangement.surface || items
        return surface.grab(layout, session!.point, {
            index,
            continuing,
            bounds: boundsOf(layout.values),
        })
    }

    function move(point?: Point2) {
        if (!session) return
        if (!holds()) return end(false)
        if (point) session.point = point
        const current = session
        const next = current.grip.move(current.point)
        if (!next) return
        /**
         * A change handler can end the session (stop the layout) mid-way.
         */
        for (let i = 0; i < current.values.length; i++) {
            if (session !== current) return
            const value = current.values[i]
            if (next[i] !== undefined && next[i] !== value.get()) {
                value.set(next[i])
            }
        }
        session === current && velocity.add(current.values.map((v) => v.get()))
    }

    function let_go(
        values: MotionValue<number>[],
        v: number[],
        surface = session?.arrangement.surface
    ) {
        if (surface?.release?.(layout, v)) {
            values.forEach((value) => holdValue(value, owner, false))
            return
        }
        values.forEach((value, i) => {
            holdValue(value, owner, false)
            releaseValue(value, v[i] || 0, options)
        })
    }

    function end(throwIt = true) {
        if (!session) return
        const { id, values, local } = session
        const v = velocity.get()
        const held = values.filter((value) => value.holder === owner)
        let_go(held, throwIt ? v : [])
        session.values.forEach((value) => holdValue(value, owner, false))
        session = undefined
        local.stop()
        window.removeEventListener("pointermove", onMove)
        window.removeEventListener("pointerup", onUp)
        window.removeEventListener("pointercancel", onUp)
        listener.removeEventListener("lostpointercapture", onUp)
        if (listener.hasPointerCapture?.(id)) listener.releasePointerCapture(id)
    }

    const pointOf = (event: PointerEvent) =>
        session!.local({ x: event.clientX, y: event.clientY })

    /**
     * The pointer is captured only once it moves, so a press without
     * movement still clicks what it was on (a button in a card).
     */
    let pressedAt: { x: number; y: number } | undefined
    const onMove = (event: PointerEvent) => {
        if (!session || event.pointerId !== session.id) return
        if (
            pressedAt &&
            Math.hypot(
                event.clientX - pressedAt.x,
                event.clientY - pressedAt.y
            ) > 3
        ) {
            pressedAt = undefined
            listener.setPointerCapture?.(event.pointerId)
        }
        move(pointOf(event))
    }
    const onUp = (event: PointerEvent) => {
        if (session && event.pointerId === session.id) end()
    }

    /**
     * The listener, or a descendant that doesn't take pointer input of
     * its own (an SVG drawn behind the items).
     */
    const isGap = (target: Element) =>
        target === listener ||
        target === layout.parent ||
        (target instanceof SVGElement && !target.closest("a"))

    function onDown(event: PointerEvent) {
        const { arrangement } = layout
        if (session || !arrangement || event.button > 0) return
        if (event.isPrimary === false) return

        const values = layout.values
        if (!values.length) return

        /**
         * A press on an item, or on the listener itself (a gap). Other
         * elements inside, like controls, keep their own presses.
         */
        let index = -1
        for (
            let node = event.target as Node | null;
            node && node !== listener;
            node = node.parentNode
        ) {
            index = layout.elements.indexOf(node as HTMLElement)
            if (index >= 0) break
            /**
             * An element inside with its own drag owns the press.
             */
            if (draggedElements.has(node as Element)) return
        }
        if (index < 0 && !isGap(event.target as Element)) return

        /**
         * Hold, then stop, so a moving arrangement is caught where it is
         * and a constrained value doesn't settle in between.
         */
        values.forEach((v) => {
            holdValue(v, owner, true)
            v.stop()
        })

        const local = localPoint(layout.parent)
        session = {
            id: event.pointerId,
            values,
            index,
            arrangement,
            local,
            point: local({ x: event.clientX, y: event.clientY }),
            grip: undefined as any,
        }

        const grip = grab(arrangement, index, false)
        if (!grip) {
            /**
             * Not a press on the arrangement. Let anything it stopped
             * come to rest.
             */
            session = undefined
            local.stop()
            values.forEach((v) => {
                holdValue(v, owner, false)
                releaseValue(v, 0, options)
            })
            return
        }
        session.grip = grip
        velocity.reset()
        velocity.add(layout.read())

        pressedAt = { x: event.clientX, y: event.clientY }
        window.addEventListener("pointermove", onMove)
        window.addEventListener("pointerup", onUp)
        window.addEventListener("pointercancel", onUp)
        listener.addEventListener("lostpointercapture", onUp)
        event.preventDefault()
    }

    /**
     * A new arrangement during a drag. Keep the press and continue the
     * grip from where the pointer is. Values the new arrangement doesn't
     * use come to rest without a throw. Velocity starts again: it was in
     * other units.
     */
    function onSet(next?: Arrangement, _?: Arrangement, stopped?: boolean) {
        if (stopped) return cleanup()
        if (!session) return
        if (!next) return end(false)

        const values = layout.values
        const dropped = session.values.filter((v) => !values.includes(v))
        /**
         * The old surface releases the layout's current values, not these.
         */
        let_go(dropped, [], items)
        values.forEach((v) => {
            v.stop()
            holdValue(v, owner, true)
        })
        session.values = values
        session.arrangement = next
        const grip = grab(next, session.index, true)
        if (!grip) return end(false)
        session.grip = grip
        velocity.reset()
        velocity.add(layout.read())
    }

    listener.addEventListener("pointerdown", onDown)
    const offSet = layout.on("set", onSet)

    /**
     * A spacing, a curve or a radius changed under a held pointer. Solve
     * again, so the grabbed point stays under it.
     */
    const offGeometry = layout.on("geometry", () => move())

    function cleanup() {
        end(false)
        listener.removeEventListener("pointerdown", onDown)
        offSet()
        offGeometry()
        styles.forEach((key, i) => style.setProperty(key, previous[i]))
    }

    return addToScope(cleanup)
}
