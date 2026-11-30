import { frame } from "../../../frameloop"
import type { MotionValue } from "../../../value"

/**
 * The independent transform (x, scale, rotate etc) animations running on
 * each element, composed into one hardware-accelerated `transform`.
 *
 * Kept apart from the group itself so renderers and projection can tell a
 * group about outside changes without importing the animation code.
 */
export interface TransformGroupHooks {
    /**
     * A transform value may have been set by something other than one of
     * the group's animations.
     */
    check(): void

    /**
     * Hand every animation in the group back to the main thread, with
     * up-to-date values, e.g. before layout is measured. Returns true if
     * this wrote the element's transform. If it can return, it moves back
     * to the compositor when it next builds.
     */
    demote(canReturn?: boolean): true | void

    /**
     * Rebuild or retime the WAAPI animation.
     */
    schedule(needsBuild: boolean): void
}

export const transformGroups = new WeakMap<object, TransformGroupHooks>()

/**
 * Set to markRepaint when the first group is made, so a renderer can count
 * repaints without importing the frame loop.
 */
export const repaintHook: { mark?: typeof markRepaint } = {}

/**
 * The elements with a WAAPI animation from their group, and so a
 * compositor layer, and how many. Layout animations share their layer
 * budget with these.
 */
const accelerated = new Set<object>()
export let compositorLayers = 0
export const setCompositorLayer = (element: object, isLayer: boolean) => {
    isLayer ? accelerated.add(element) : accelerated.delete(element)
    compositorLayers = accelerated.size
}

/**
 * An element repainted every frame by a style animating on the main thread
 * is rastered again every frame. With a compositor layer for its
 * transforms, each element is rastered on its own; without, they're
 * rastered together. Up to this many, the layers cost about the same and
 * keep transforms smooth while the main thread is busy. From here they
 * cost more, so transforms move to the main thread until the elements stop
 * repainting.
 *
 * That's every transform, not only those of the elements that repaint. A
 * layer that moves over an element makes the browser give that element a
 * layer too, so one that repaints is rastered on its own again.
 */
export const repaintLimit = 6

/**
 * While too many elements repaint, up to this many elements that don't
 * repaint keep their transforms on the compositor, and the rest move to
 * the main thread. A few layers moving over the elements that repaint
 * cost little; it's a layer for every element that does.
 */
export const heldLayerCap = 50

/**
 * Elements that repainted in the last frame, and so far in this one, each
 * with the value that repainted it, if that's known.
 */
type Repaints = Map<object, MotionValue | undefined>
let repainted: Repaints = new Map()
let repainting: Repaints = new Map()

const isOver = (elements: Repaints) => elements.size >= repaintLimit

const isHeavy = () => isOver(repainting) || isOver(repainted)

/**
 * Whether an element is one of too many repainting elements.
 */
export const isRepainting = (element: object) =>
    (isOver(repainting) && repainting.has(element)) ||
    (isOver(repainted) && repainted.has(element))

/**
 * The elements with transforms held on the main thread while too many
 * elements repaint.
 */
const held = new Set<object>()

/**
 * Whether an element's transforms should stay on the main thread because
 * too many elements repaint. It's told when they stop.
 */
export const holdTransforms = (element: object) => {
    if (!isHeavy()) return false
    if (
        !isRepainting(element) &&
        (accelerated.has(element) || accelerated.size < heldLayerCap)
    ) {
        return false
    }
    held.add(element)
    return true
}

const nextFrame = () => {
    repainted = repainting
    repainting = new Map()

    /**
     * A value that's still animating repaints its element again, if not
     * on this frame: a colour near its target is a new value only every
     * few frames. So its element still counts, rather than transforms
     * moving to the compositor and back between changes.
     */
    repainted.forEach(
        (value, element) =>
            value?.animation?.state === "running" &&
            repainting.set(element, value)
    )

    /**
     * Transforms held on the main thread move back to the compositor when
     * the elements no longer repaint, or are no longer too many.
     */
    if (held.size && !isHeavy()) {
        held.forEach((element) => transformGroups.get(element)?.schedule(true))
        held.clear()
    }

    repainted.size && frame.postRender(nextFrame)
}

/**
 * Note that an element repaints this frame, for a value if it's given.
 */
export const markRepaint = (element: object, value?: MotionValue) => {
    if (repainting.has(element)) {
        value && repainting.set(element, value)
        return
    }

    repainting.size || frame.postRender(nextFrame)
    repainting.set(element, value)

    if (repainting.size === repaintLimit) {
        let kept = 0
        accelerated.forEach((layer) => {
            if (!isRepainting(layer) && kept < heldLayerCap) {
                kept++
                return
            }
            held.add(layer)
            transformGroups.get(layer)!.demote(true)
        })
    }
}
