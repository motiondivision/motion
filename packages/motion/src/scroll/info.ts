import { cancelFrame, frame } from "../frame/index"
import { time } from "../frame/time"
import { addToScope, bindToScope } from "../scope/current"
import { clamp } from "../utils/clamp"
import { noop } from "../utils/noop"
import {
    defaultOffset,
    isPage,
    pageElement,
    parseIntersection,
    resolveEdge,
} from "./offsets"
import type {
    AxisScrollInfo,
    OnScrollInfo,
    ScrollEdge,
    ScrollInfo,
    ScrollInfoOptions,
} from "./types"

interface Subscription {
    callback_: OnScrollInfo
    info_: ScrollInfo
    target_?: Element | null
    offset_: ScrollEdge[][]
    /**
     * Target [offsetX, offsetY, lengthX, lengthY, subscribers] in the
     * container, shared by every subscription to the same target.
     */
    box_: number[]
    sync_?: boolean
}

interface Root {
    page_: boolean
    container_: any
    /** The element measured: the container, or the page's scroller. */
    element_?: any
    subs_: Set<Subscription>
    /** Each target once, with its shared box. */
    targets_: Map<Element, number[]>
    /** [position, scroll size, client size] on x, then on y. */
    metrics_: number[]
    time_: number
    trackers_: number
    poll_: VoidFunction
    stop_: VoidFunction
    /** Watches an element container and the targets for size changes. */
    observer_?: ResizeObserver
}

const axes = ["x", "y"] as const
const sides = ["Left", "Top"]
const lengths = ["Width", "Height"]

const roots = new Map<unknown, Root>()
const dirty = new Set<Root>()
const measured = new Set<Root>()

const schedule = (root: Root) => {
    dirty.add(root)
    frame.read(measure, false, true)
    frame.update(notify)
}

/**
 * Scroll direction on [x, y]: -1 where the browser counts scroll positions
 * down from 0 (right-to-left, bottom-to-top and reversed flex containers).
 * The viewport takes its writing mode and direction from <body>.
 */
const directions = (style: CSSStyleDeclaration, isFlex: boolean) => {
    const mode = style.writingMode || ""
    let inline = style.direction === "rtl" ? -1 : 1
    let block = mode.endsWith("rl") ? -1 : 1
    if (mode === "sideways-lr") inline = -inline
    if (isFlex && style.display.endsWith("flex")) {
        const reverse = style.flexDirection.endsWith("reverse") ? -1 : 1
        const wrap = style.flexWrap === "wrap-reverse" ? -1 : 1
        if (style.flexDirection.startsWith("column")) {
            block *= reverse
            inline *= wrap
        } else {
            inline *= reverse
            block *= wrap
        }
    }
    return mode[0] === "v" || mode[0] === "s"
        ? [block, inline]
        : [inline, block]
}

/**
 * Layout position of `target` in the container's content, untransformed:
 * the sum of offsets up the offsetParent chain. SVG elements have no
 * offsets, so they are measured from their nearest HTML ancestor.
 */
const layoutOffset = (target: any, root: Root, box: number[]) => {
    let x = 0
    let y = 0
    let element = target
    let width = target.offsetWidth || target.clientWidth
    let height = target.offsetHeight || target.clientHeight
    // <body> has no offsets of its own (always 0), so the walk stops there
    const body = document.body
    if (!("offsetTop" in target)) {
        const rect = target.getBoundingClientRect()
        while (element && !("offsetTop" in element)) {
            element = element.parentElement
        }
        const parent = element?.getBoundingClientRect() || rect
        x = rect.left - parent.left
        y = rect.top - parent.top
        width = rect.width
        height = rect.height
    }
    while (element && element !== root.element_ && element !== body) {
        x += element.offsetLeft
        y += element.offsetTop
        element = element.offsetParent
    }
    box[0] = x
    box[1] = y
    box[2] = width
    box[3] = height
}

const measure = () => {
    dirty.forEach((root) => {
        const element = (root.element_ = root.page_
            ? pageElement()
            : root.container_)
        const signs = directions(
            getComputedStyle((root.page_ && document.body) || element),
            !root.page_
        )
        const { metrics_: metrics } = root
        root.time_ = time.now()
        for (let i = 0; i < 2; i++) {
            // +0 so a reversed 0 isn't -0
            metrics[i * 3] = element["scroll" + sides[i]] * signs[i] + 0
            metrics[i * 3 + 1] = element["scroll" + lengths[i]]
            metrics[i * 3 + 2] = element["client" + lengths[i]]
        }
        root.targets_.forEach((box, target) => layoutOffset(target, root, box))
        measured.add(root)
    })
    dirty.clear()
}

const updateSubscription = (sub: Subscription, root: Root) => {
    const { info_: info, target_: target, box_: box } = sub
    const { metrics_: metrics } = root
    const elapsed = root.time_ - info.time

    for (let i = 0; i < 2; i++) {
        const axis = info[axes[i]]
        const current = metrics[i * 3]
        const scrollSize = metrics[i * 3 + 1]
        const containerLength = metrics[i * 3 + 2]
        const targetOffset = target ? box[i] : 0
        const targetLength = target ? box[i + 2] : scrollSize
        const offsets = axis.offset

        // Frames far apart don't make a velocity
        axis.velocity =
            elapsed > 50 || !elapsed
                ? 0
                : ((current - axis.current) * 1000) / elapsed
        axis.current = current
        axis.scrollLength = scrollSize - containerLength
        axis.targetOffset = targetOffset
        axis.targetLength = targetLength
        axis.containerLength = containerLength

        sub.offset_.forEach(([targetEdge, containerEdge], j) => {
            offsets[j] =
                targetOffset +
                resolveEdge(targetEdge, targetLength) -
                resolveEdge(containerEdge, containerLength)
        })

        /**
         * Piecewise linear across the offsets, onto evenly spaced progress
         * stops. A zero-length segment steps forward at its point.
         */
        const segments = offsets.length - 1
        let j = 0
        while (j < segments - 1 && current >= offsets[j + 1]) j++
        const from = offsets[j]
        const range = offsets[j + 1] - from
        axis.progress = axis.scrollLength
            ? (j +
                  (range
                      ? clamp(0, 1, (current - from) / range)
                      : +(current >= from))) /
              segments
            : 0
    }

    info.time = root.time_
    sub.callback_(info)
}

const notify = () => {
    measured.forEach((root) =>
        root.subs_.forEach((sub) => updateSubscription(sub, root))
    )
    measured.clear()
}

const createAxis = (): AxisScrollInfo => ({
    current: 0,
    offset: [],
    progress: 0,
    scrollLength: 0,
    velocity: 0,
    targetOffset: 0,
    targetLength: 0,
    containerLength: 0,
})

/**
 * Calls `onScroll(info)` with the scroll position, offsets and progress of
 * a container (default: the page) on both axes: once soon after it is
 * called, then in every frame where the container scrolled or resized.
 * Containers are measured once per frame, in the read step.
 */
export const scrollInfo = (
    onScroll: OnScrollInfo,
    {
        container,
        source,
        target,
        offset = defaultOffset,
        trackContentSize,
        sync_,
    }: ScrollInfoOptions = {}
): VoidFunction => {
    if (typeof document === "undefined") return noop

    container ||= source
    const page = isPage(container)
    const key = page ? window : container!
    let root = roots.get(key)!

    if (!root) {
        const onChange = () => schedule(root)
        /**
         * Resizes are rare: measure at once, so timelines that depend on
         * sizes are right before the next frame. Other callbacks wait for
         * the frame, so they run at most once per frame.
         */
        const onResize = () => {
            dirty.add(root)
            measure()
            root.subs_.forEach(
                (sub) => sub.sync_ && updateSubscription(sub, root)
            )
            schedule(root)
        }
        key.addEventListener("scroll", onChange, { passive: true })
        addEventListener("resize", onResize)
        const observer =
            typeof ResizeObserver !== "undefined"
                ? new ResizeObserver(onResize)
                : undefined
        page || observer?.observe(container as Element)

        roots.set(
            key,
            (root = {
                page_: page,
                container_: container,
                subs_: new Set(),
                targets_: new Map(),
                metrics_: [],
                time_: 0,
                trackers_: 0,
                observer_: observer,
                poll_: () => {
                    const { element_: element, metrics_: metrics } = root
                    if (
                        element &&
                        (element.scrollWidth !== metrics[1] ||
                            element.scrollHeight !== metrics[4])
                    ) {
                        schedule(root)
                    }
                },
                stop_: () => {
                    key.removeEventListener("scroll", onChange)
                    removeEventListener("resize", onResize)
                    observer?.disconnect()
                    cancelFrame(root.poll_)
                    roots.delete(key)
                    dirty.delete(root)
                },
            })
        )
    }

    const { targets_: targets, observer_: observer } = root
    let box = target && targets.get(target)
    if (target && !(box && box[4]++)) {
        targets.set(target, (box = [0, 0, 0, 0, 1]))
        observer?.observe(target)
    }
    const sub: Subscription = {
        callback_: bindToScope(onScroll),
        info_: { time: 0, x: createAxis(), y: createAxis() },
        target_: target,
        offset_: offset.map(parseIntersection),
        box_: box || [],
        sync_,
    }
    root.subs_.add(sub)

    // Content size has no event: poll it while someone asks for it
    trackContentSize && (root.trackers_++ || frame.read(root.poll_, true))
    schedule(root)

    return addToScope(() => {
        root.subs_.delete(sub)
        if (target && !--box![4]) {
            targets.delete(target)
            observer?.unobserve(target)
        }
        trackContentSize && (--root.trackers_ || cancelFrame(root.poll_))
        root.subs_.size || root.stop_()
    })
}
