import { frame, frameData } from "../../../frameloop"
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
    check_(): void

    /**
     * Hand every animation in the group back to the main thread, with
     * up-to-date values, e.g. before layout is measured. Returns true if
     * this wrote the element's transform. If it can return, it moves back
     * to the compositor when it next builds.
     */
    demote_(canReturn?: boolean): true | void

    /**
     * Rebuild or retime the WAAPI animation.
     */
    schedule_(needsBuild: boolean): void

    /**
     * Whether it's on a native scroll timeline. Only the compositor moves
     * it with the scroll, so it's never held on the main thread.
     */
    isScrolling_?: boolean
}

export const transformGroups = new WeakMap<object, TransformGroupHooks>()

/**
 * Set to markRepaint when the first transform could be held, so a
 * renderer can count repaints without importing the frame loop.
 */
export const repaintHook: { mark?: typeof markRepaint } = {}

/**
 * What runs a transform on the compositor: an element's group, or the
 * animation of a `transform` set directly. It can move to the main thread
 * and back.
 */
export type Layer = Pick<
    TransformGroupHooks,
    "demote_" | "schedule_" | "isScrolling_"
>

/**
 * Those running on the compositor now, and how many. Layout animations
 * share their layer budget with these.
 */
const accelerated = new Set<Layer>()
export let compositorLayers = 0
export const setCompositorLayer = (layer: Layer, isLayer: boolean) => {
    isLayer ? accelerated.add(layer) : accelerated.delete(layer)
    compositorLayers = accelerated.size
}

/**
 * An element repainted every frame by a style animating on the main thread
 * is rastered again every frame. With a compositor layer for its
 * transforms, each element is rastered on its own; without, they're
 * rastered together. From this many, a layout animation gives one that
 * repaints no layer of its own.
 */
export const repaintLimit = 6

/**
 * Elements that repainted in the last frame, and so far in this one, each
 * with the value that repainted it, if that's known.
 */
type Repaints = Map<object, MotionValue | undefined>
let repainted: Repaints = new Map()
let repainting: Repaints = new Map()

const isMany = (elements: Repaints) => elements.size >= repaintLimit

const isHeavy = () => isMany(repainting) || isMany(repainted)

/**
 * Whether an element is one of too many repainting elements.
 */
export const isRepainting = (element: object) =>
    (isMany(repainting) && repainting.has(element)) ||
    (isMany(repainted) && repainted.has(element))

/**
 * The transforms held on the main thread while too many elements repaint.
 */
const held = new Set<Layer>()

/**
 * Held transforms are only smoother than the compositor's while the main
 * thread gets to render them. So while too many elements repaint, the
 * time between frames is compared with the shortest it has been, which is
 * about a frame of the display, and the time the main thread was busy
 * between frames is split in three: Motion's frame, the browser rendering
 * it (a message posted from a frame is read once it has rendered), and
 * the rest, which is other scripts. A timer that keeps being set finds
 * the total, from how late it runs.
 *
 * If frames are long and other scripts are part of why, transforms are
 * smoother on the compositor. If only rendering is slow, they stay: the
 * main thread still renders elements that repaint together faster than
 * the compositor does apart.
 */
let interval = 1000 / 60
let average = interval
let others = 0
let work = 0
let lastTime = 0
let frameEnd = 0
let workTime = 0
let busyTime = 0
let probeTime = 0
let port: MessagePort | undefined

/**
 * Requested after a frame, so it's the last callback of the next: any
 * that run after Motion's are other scripts, not rendering.
 */
const endFrame = () => (frameEnd = performance.now())

const probeDelay = 4
const probe = () => {
    const now = performance.now()

    /**
     * Frames stop in a hidden tab, and timers run late there whatever
     * the main thread does.
     */
    if (!lastTime || now - frameEnd > 500) return (probeTime = 0)
    busyTime += Math.max(now - probeTime - probeDelay - 1, 0)
    probeTime = now
    setTimeout(probe, probeDelay)
}

/**
 * With up to this many elements repainting, a compositor keeps transforms
 * at the display's rate, and no script can block it. So only more than
 * this holds transforms on the main thread. A phone's compositor draws
 * fewer than a computer's, and past `max` not at the display's rate at
 * all.
 *
 * That's every transform, not only those of the elements that repaint. A
 * layer that moves over an element makes the browser give that element a
 * layer too, so one that repaints is rastered on its own again.
 */
export const layerLimits = { computer: 2000, touch: 100, max: 500 }

let touch: MediaQueryList | undefined
const isTouch = () =>
    typeof matchMedia !== "undefined" &&
    (touch ||= matchMedia("(pointer:coarse)")).matches

const isOver = (limit: number) =>
    Math.max(repainting.size, repainted.size) > limit

const isOverLimit = () =>
    isOver(isTouch() ? layerLimits.touch : layerLimits.computer)

/**
 * The more of them a phone's compositor has to draw, the longer other
 * scripts have to block the main thread before it's the faster of the
 * two: past `max` more than a frame, and past twice that it never is.
 */
const isBlocked = (by: number) =>
    average > interval * by &&
    others >
        (isOver(layerLimits.max) && isTouch()
            ? isOver(layerLimits.max * 2)
                ? Infinity
                : interval
            : Math.max(interval, work) / 4)

/**
 * Whether transforms are on the compositor because the main thread is
 * blocked, and how many frames it has to be free for before they return
 * to it. That doubles each time they do, so work that comes and goes
 * can't move them back and forth every second.
 */
let isAway = false
let wait = 0
let calm = 0
let calmFrames = 30

const release = (layer: Layer) => layer.schedule_(true)

const move = (away: boolean) => {
    isAway = away
    wait = 12
    calm = 0
    if (away) {
        held.forEach(release)
        held.clear()
    } else {
        accelerated.forEach(holdLayer)
    }
}

const judge = () => {
    const { timestamp } = frameData

    /**
     * A frame long after the last is the first since the tab was hidden.
     */
    if (lastTime && timestamp - lastTime < 500) {
        average += (Math.min(timestamp - lastTime, 100) - average) * 0.1
        others += (Math.max(busyTime - workTime, 0) - others) * 0.1
        work += (workTime - work) * 0.1
        interval = Math.max(4, Math.min(interval, average))
    }
    lastTime = timestamp
    busyTime = 0

    /**
     * Until the message is read, the frame's work is only Motion's.
     */
    workTime = (frameEnd = performance.now()) - timestamp
    if (
        !port &&
        typeof MessageChannel !== "undefined" &&
        typeof requestAnimationFrame !== "undefined"
    ) {
        const channel = new MessageChannel()
        port = channel.port2
        channel.port1.onmessage = () => {
            workTime += performance.now() - frameEnd
            requestAnimationFrame(endFrame)
        }
    }
    if (!probeTime) {
        probeTime = frameEnd
        setTimeout(probe, probeDelay)
    }
    port?.postMessage(0)

    if (wait && --wait) return

    if (!isAway) {
        isBlocked(1.25) ? move(true) : accelerated.forEach(holdLayer)
    } else if (isBlocked(1.1)) {
        calm = 0
    } else if (++calm >= calmFrames) {
        calmFrames *= 2
        move(false)
    }
}

/**
 * Whether a transform should stay on the main thread because too many
 * elements repaint. It's told when they stop.
 */
export const holdTransforms = (layer: Layer) =>
    !!(repaintHook.mark = markRepaint) &&
    isHeavy() &&
    !isAway &&
    isOverLimit() &&
    !!held.add(layer)

const holdLayer = (layer: Layer) =>
    layer.isScrolling_ || (holdTransforms(layer) && layer.demote_(true))

/**
 * A transform that ended while it was held has nothing to return to the
 * compositor. Forgotten, it doesn't keep its element for as long as the
 * others repaint.
 */
export const forgetLayer = (layer: Layer) => held.delete(layer)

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
     * the elements no longer repaint, or are no longer too many. Nothing
     * is measured until they are again.
     */
    if (isHeavy() && isOverLimit()) {
        judge()
    } else {
        move(true)
        isAway = false
        wait = lastTime = others = work = 0
        average = interval = 1000 / 60
        calmFrames = 30
    }

    repainted.size ? frame.postRender(nextFrame) : (lastTime = 0)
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
}
