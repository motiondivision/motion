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
 */
export function capturePose(
    layout: PoseLayout,
    travel: PoseAnimationOptions["travel"] = "visible"
) {
    const { elements } = layout
    const before = layout.read()

    /**
     * Where items were shown, and their slots then. Placed by CSS, an
     * item is shown at its slot.
     */
    const slots = elements.map((_, i) => layout.slot(i))
    const arrangementBefore = layout.arrangement
    const fromCSS = !arrangementBefore
    const from = elements.map((_, i) =>
        fromCSS ? ({} as Pose) : layout.shown(i, before)
    )
    const seenBefore =
        travel === "visible" &&
        !fromCSS &&
        elements.map((_, i) => !!from[i] && isVisible(layout, i, before))

    return (
        arrangement: Arrangement | null | undefined,
        transition: ValueAnimationTransition = {},
        returning?: Map<number, Pose>,
        onlyIfChanged = false
    ) => {
        /**
         * Asked by a layout update: a layout whose arrangement, slots and
         * shared items didn't change keeps its own animation, if any.
         */
        if (
            onlyIfChanged &&
            arrangement === arrangementBefore &&
            !returning?.size
        ) {
            ;(layout as any).measure()
            const same = (a: Slot, b: Slot) =>
                a.x === b.x &&
                a.y === b.y &&
                a.width === b.width &&
                a.height === b.height
            if (elements.every((_, i) => same(slots[i], layout.slot(i)))) {
                return
            }
        }
        /**
         * Items coming back from a shared element start where it was.
         */
        returning?.forEach((pose, i) => {
            from[i] = pose
            if (seenBefore) seenBefore[i] = true
        })
        /**
         * Their starting pose is already relative to the new slot.
         */
        const inNewSlot = (i: number) => !!returning?.has(i)
        /**
         * To CSS: hold each item where it was while it travels to its slot,
         * with an arrangement that places nothing, then hand back to CSS.
         */
        const toCSS = !arrangement
        layout.set(arrangement || { at: () => ({}) })

        const progress = motionValue(0)
        if (prefersReducedMotion()) {
            toCSS && layout.remove()
            return done()
        }

        const after = layout.read()
        const to = elements.map((_, i) => layout.at(i, after))
        const seenAfter =
            travel === "visible" &&
            elements.map((_, i) => isVisible(layout, i, after))

        /**
         * Each item's offset from the new arrangement, per channel.
         */
        const offsets = from.map((a, i) =>
            channels.map((key) => {
                let d = read(a, key) - read(to[i] || {}, key)
                /**
                 * A slot that moved (CSS changed with the arrangement) moves
                 * the item by as much the other way.
                 */
                const slot = layout.slot(i)
                if (inNewSlot(i)) return key.startsWith("rotate") ? turn(d) : d
                if (key === "x" || key === "y") d += slots[i][key] - slot[key]
                /**
                 * A slot that changed size starts at its old width.
                 */
                if (key === "scale" && slot.width && slots[i].width) {
                    d += read(a, key) * (slots[i].width / slot.width - 1)
                }
                return key.startsWith("rotate") ? turn(d) : d
            })
        )

        function mix(index: number, p: Pose | null | undefined) {
            const t = progress.get()
            if (t >= 1) return p
            const a = from[index]
            const end = read(p, "opacity")

            /**
             * Arriving or leaving the view: travel like the rest, fading
             * in or out on the way, so a card leaves in the direction it's
             * going without crossing the whole view.
             */
            const fade =
                seenBefore &&
                seenAfter &&
                seenBefore[index] !== seenAfter[index] &&
                (seenBefore[index] ? 1 - t * t : clamp01(t / 0.7))

            if (!p && !a) return p
            /**
             * Offsets are from the new pose, or from no pose (its slot)
             * when there's none: start from the same baseline.
             */
            const base = p || to[index] || {}
            const k = 1 - t
            const shown: Pose = {}
            channels.forEach((key, j) => {
                shown[key] = read(base, key) + offsets[index][j] * k
            })
            const start = read(a, "opacity")
            shown.opacity = start + (end - start) * t
            if (fade !== false) shown.opacity *= fade as number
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
         * Finished at once (no duration): there's nothing to control.
         */
        if (!controls) return done()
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

        return controls
    }
}
