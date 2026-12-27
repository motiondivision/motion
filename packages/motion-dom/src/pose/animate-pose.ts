import { animateSingleValue } from "../animation/animate/single-value"
import type {
    AnimationPlaybackControlsWithThen,
    ValueAnimationTransition,
} from "../animation/types"
import { GroupAnimationWithThen } from "../animation/GroupAnimationWithThen"
import { motionValue } from "../value"
import { facePoint } from "./surface"
import type { Pose } from "./math"
import type { Arrangement, PoseLayout, Slot } from "./pose"
import { prefersReducedMotion } from "./release"
import { combine, leave, type Exit, type ItemPresence } from "./presence"

export interface PoseAnimationOptions extends ValueAnimationTransition {
    /**
     * How items that are only on screen at one end of the transition
     * travel. `"visible"` fades them in or out where they're shown,
     * rather than flying them across the scene. `"all"` moves every
     * item. Defaults to `"visible"`.
     */
    travel?: "visible" | "all"
}

const channels = [
    "x",
    "y",
    "z",
    "rotateX",
    "rotateY",
    "rotateZ",
    "scale",
] as const
type Channel = (typeof channels)[number]

const read = (p: Pose | null | undefined, key: Channel | "opacity") =>
    (p && p[key]) ?? (key === "scale" || key === "opacity" ? (p ? 1 : 0) : 0)

/**
 * The shortest turn between two angles, so an item turns at most half
 * a turn on its way.
 */
const turn = (d: number) => d - 360 * Math.round(d / 360)

function isVisible(layout: PoseLayout, index: number, values: number[]) {
    const p = layout.shown(index, values)
    if (!p || read(p, "opacity") < 0.01) return false
    const c = facePoint(layout, index)(values)
    const { clientWidth: w, clientHeight: h } = layout.parent
    if (!c || !w) return !!c
    const el = layout.elements[index]
    const r = (Math.max(el.offsetWidth, el.offsetHeight) * read(p, "scale")) / 2
    return c.x + r > 0 && c.x - r < w && c.y + r > 0 && c.y - r < h
}

/**
 * The arrangement that holds items while they travel back to CSS. A
 * change that interrupts the travel still means CSS.
 */
const cssHold: Arrangement = { at: () => ({}) }

const clamp01 = (n: number) => Math.max(0, Math.min(1, n))

/**
 * Animate a layout to a new arrangement, from wherever its items are
 * shown now, including partway through a transition or a throw.
 *
 * ```javascript
 * animatePose(layout, helix, { duration: 0.6 })
 * ```
 *
 * The new arrangement is live from the first frame: its values and
 * dependencies keep moving it, and a drag can grab it. What fades out
 * over the transition is only each item's offset from where it was
 * shown, so there's nothing to write per pair of arrangements.
 *
 * @public
 */
/**
 * Controls for an animation that has already finished.
 */
const done = (): AnimationPlaybackControlsWithThen =>
    new GroupAnimationWithThen([])

export function animatePose(
    layout: PoseLayout,
    arrangement: Arrangement | null | (() => Arrangement | null),
    { travel = "visible", ...transition }: PoseAnimationOptions = {}
) {
    /**
     * A function changes the DOM (for instance, CSS classes that move
     * the slots) after the current layout is measured, as with
     * `animateLayout()`.
     */
    const isUpdate = typeof arrangement === "function"
    if (isUpdate) (layout as any).measure()
    const start = capturePose(layout, travel)
    return start(
        isUpdate ? (arrangement as () => Arrangement | null)() : arrangement,
        transition
    )!
}

/**
 * Note where a layout's items are shown now. The function this returns
 * animates them from there to `arrangement`, or to CSS when it's
 * `null`, once the DOM has changed. `animateLayout()` uses it to
 * animate posed items with the rest of a layout change.
 *
 * Items are followed by element, so `layout.items()` can change the
 * collection in between: items that stay move, new ones enter and
 * removed ones exit.
 */
export function capturePose(
    layout: PoseLayout,
    travel: PoseAnimationOptions["travel"] = "visible"
) {
    const before = layout.read()
    const arrangementBefore = layout.arrangement
    const fromCSS = !arrangementBefore

    /**
     * Where items were shown, and their slots then. Placed by CSS, an
     * item is shown at its slot.
     */
    const from = new Map<HTMLElement, Pose | null | undefined>()
    const slots = new Map<HTMLElement, Slot>()
    const seen = new Map<HTMLElement, boolean>()
    layout.elements.forEach((el, i) => {
        const p = fromCSS ? ({} as Pose) : layout.shown(i, before)
        from.set(el, p)
        slots.set(el, layout.slot(i))
        travel === "visible" &&
            !fromCSS &&
            seen.set(el, !!p && isVisible(layout, i, before))
    })

    /**
     * Items on their way out may come back.
     */
    const exits: Map<HTMLElement, Exit> = (layout as any).exits
    exits.forEach((exit, el) => {
        from.set(el, exit.pose)
        slots.set(el, exit.slot)
        seen.set(el, true)
    })

    const leaving = new Map<HTMLElement, Exit>()
    const record = {
        changed: false,
        presence: {} as ItemPresence,
        leave(el: HTMLElement, own?: string[]) {
            const slot = slots.get(el)
            const p = from.get(el)
            if (!slot || !p || el.parentElement !== layout.parent) return false
            leaving.set(el, leave(layout, el, slot, p, own))
            return true
        },
    }
    ;(layout as any).pending = record

    return (
        arrangement: Arrangement | null | undefined,
        transition: ValueAnimationTransition = {},
        returning?: Map<number, Pose>,
        onlyIfChanged = false
    ) => {
        if ((layout as any).pending === record) (layout as any).pending = undefined
        const { elements } = layout

        /**
         * Asked by a layout update: a layout whose arrangement, slots,
         * items and shared items didn't change keeps its own animation,
         * if any.
         */
        if (
            onlyIfChanged &&
            !record.changed &&
            arrangement === arrangementBefore &&
            !returning?.size
        ) {
            ;(layout as any).measure()
            const same = (a: Slot | undefined, b: Slot) =>
                !!a &&
                a.x === b.x &&
                a.y === b.y &&
                a.width === b.width &&
                a.height === b.height
            if (elements.every((el, i) => same(slots.get(el), layout.slot(i)))) {
                return
            }
        }

        /**
         * Their starting pose is already relative to the new slot.
         */
        const inNewSlot = new Set<HTMLElement>()

        /**
         * A new item with the `data-layout-id` of one that left takes
         * over from it, as when a framework renders a new element.
         */
        const id = (el: Element) => el.getAttribute("data-layout-id")
        elements.forEach((el) => {
            const key = !from.has(el) && id(el)
            if (!key) return
            leaving.forEach((exit, old) => {
                if (id(old) !== key) return
                from.set(el, exit.pose)
                slots.set(el, exit.slot)
                seen.set(el, !!seen.get(old))
                leaving.delete(old)
                exit.finish()
            })
        })

        /**
         * Items coming back from a shared element start where it was.
         */
        returning?.forEach((pose, i) => {
            const el = elements[i]
            if (!el) return
            from.set(el, pose)
            inNewSlot.add(el)
            seen.set(el, true)
        })

        const { enter, exit: exitPose } = record.presence

        /**
         * To CSS: hold each item where it was while it travels to its slot,
         * with an arrangement that places nothing, then hand back to CSS.
         */
        if (arrangement === cssHold) arrangement = null
        const toCSS = !arrangement
        layout.set(arrangement || cssHold)

        const progress = motionValue(0)
        if (prefersReducedMotion()) {
            leaving.forEach((exit) => exit.finish())
            toCSS && layout.remove()
            return done()
        }

        const after = layout.read()

        /**
         * Each item's start, offset from the new arrangement per channel,
         * and whether it's coming into or out of view.
         */
        const items = new Map<
            HTMLElement,
            {
                a: Pose | null | undefined
                to: Pose | null | undefined
                offsets: number[]
                fade: boolean
                out?: boolean
            }
        >()
        elements.forEach((el, i) => {
            const to = layout.at(i, after)
            const entering = !from.has(el)
            const a = entering ? to && combine(to, enter) : from.get(el)
            if (entering) inNewSlot.add(el)
            const was = slots.get(el)
            const slot = layout.slot(i)
            const offsets = channels.map((key) => {
                let d = read(a, key) - read(to || {}, key)
                if (!inNewSlot.has(el) && was) {
                    /**
                     * A slot that moved (CSS changed with the arrangement)
                     * moves the item by as much the other way.
                     */
                    if (key === "x" || key === "y") d += was[key] - slot[key]
                    /**
                     * A slot that changed size starts at its old width.
                     */
                    if (key === "scale" && slot.width && was.width) {
                        d += read(a, key) * (was.width / slot.width - 1)
                    }
                }
                return key.startsWith("rotate") ? turn(d) : d
            })
            const fade =
                travel === "visible" &&
                !fromCSS &&
                !entering &&
                seen.has(el) &&
                seen.get(el) !== isVisible(layout, i, after)
            items.set(el, { a, to, offsets, fade, out: seen.get(el) })
        })

        function mix(index: number, p: Pose | null | undefined) {
            const t = progress.get()
            const item = items.get(elements[index])
            if (t >= 1 || !item) return p
            const { a, offsets } = item
            const end = read(p, "opacity")

            /**
             * Arriving or leaving the view: travel like the rest, fading
             * in or out on the way, so a card leaves in the direction it's
             * going without crossing the whole view.
             */
            const fade = item.fade && (item.out ? 1 - t * t : clamp01(t / 0.7))

            if (!p && !a) return p
            /**
             * Offsets are from the new pose, or from no pose (its slot)
             * when there's none: start from the same baseline.
             */
            const base = p || item.to || {}
            const k = 1 - t
            const shown: Pose = {}
            channels.forEach((key, j) => {
                shown[key] = read(base, key) + offsets[j] * k
            })
            const start = read(a, "opacity")
            shown.opacity = start + (end - start) * t
            if (fade !== false) shown.opacity *= fade
            return shown
        }

        let controls: AnimationPlaybackControlsWithThen | undefined
        const transitionState = {
            mix,
            owned: [progress],
            stop: () => controls?.stop(),
        }

        let ended = false
        const finish = (complete: boolean) => {
            if (ended) return
            ended = true
            if (layout.transition === transitionState) {
                layout.transition = undefined
                complete && toCSS ? layout.remove() : (layout as any).render()
            }
        }

        layout.transition = transitionState
        controls = animateSingleValue(progress, 1, {
            duration: 0.6,
            ease: [0.25, 0.1, 0.25, 1],
            ...transition,
            onComplete: () => {
                finish(true)
                transition.onComplete?.()
            },
            onStop: () => {
                finish(false)
                transition.onStop?.()
            },
            onCancel: () => {
                finish(false)
                transition.onCancel?.()
            },
        } as ValueAnimationTransition)
        /**
         * Removed items exit on a clock of their own, so a later change
         * that stops this transition doesn't stop them.
         */
        let exiting: AnimationPlaybackControlsWithThen | undefined
        if (leaving.size) {
            const exitProgress = motionValue(0)
            const exits = [...leaving.values()].map(
                (exit) => [exit, exit.pose, combine(exit.pose, exitPose)] as const
            )
            const end = () => exits.forEach(([exit]) => exit.finish())
            exitProgress.on("change", (t) =>
                exits.forEach(([exit, a, b]) => {
                    const p: Pose = {}
                    for (const key of [...channels, "opacity"] as const) {
                        p[key] = read(a, key) + (read(b, key) - read(a, key)) * t
                    }
                    exit.set(p)
                })
            )
            exiting = animateSingleValue(exitProgress, 1, {
                duration: 0.6,
                ease: [0.25, 0.1, 0.25, 1],
                ...transition,
                onComplete: end,
                onStop: end,
                onCancel: end,
            } as ValueAnimationTransition)
            if (!exiting) end()
        }

        /**
         * Finished at once (no duration): there's nothing to control.
         */
        if (!controls) return exiting || done()
        /**
         * However it ends, a cancelled or stopped transition lets go.
         */
        for (const key of ["stop", "cancel"] as const) {
            const original = controls[key].bind(controls)
            controls[key] = () => {
                finish(false)
                original()
            }
        }
        ;(layout as any).render()

        return exiting
            ? new GroupAnimationWithThen([controls, exiting])
            : controls
    }
}
