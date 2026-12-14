import { supportsFlags } from "../animation/waapi/supports"
import type { AnimationPlaybackControls } from "../animation/types"
import { addToScope } from "../scope/current"
import { noop } from "../utils/noop"
import { scrollInfo } from "./info"
import {
    defaultOffset,
    edgeFraction,
    isPage,
    pageElement,
    parseIntersection,
} from "./offsets"
import type {
    OnScroll,
    ScrollInfo,
    ScrollInfoOptions,
    ScrollOptions,
} from "./types"

/**
 * A view timeline range edge: where `targetEdge` (a fraction) of the
 * subject crosses the start (0) or end (1) of the scrollport.
 */
const rangeName = ([targetEdge, containerEdge]: number[]) =>
    (containerEdge ? "entry" : "exit") + "-crossing " + targetEdge * 100 + "%"

/**
 * The offset as two [target, container] fractions, if a native view
 * timeline range expresses it exactly: whole-box container edges and
 * target edges within the target.
 */
const viewRange = (offset: any[] = defaultOffset) => {
    const range = offset.map((intersection) =>
        parseIntersection(intersection).map(edgeFraction)
    )
    return (
        range.length === 2 &&
        range.every(([t, c]) => t >= 0 && t <= 1 && (c === 0 || c === 1)) &&
        range
    )
}

/**
 * The target's nearest scroll container, the one a ViewTimeline tracks:
 * `undefined` for the page. (Of the overflow values, only hidden, auto,
 * scroll and overlay have h, d, t or r.)
 */
const scrollParent = (target: Element) => {
    let element = target.parentElement
    const { body } = document
    while (
        !isPage(element) &&
        element !== body &&
        !/[hdtr]/.test(getComputedStyle(element!).overflow)
    ) {
        element = element!.parentElement
    }
    return isPage(element) || element === body ? undefined : element
}

/**
 * Native timelines by source (or subject) and axis: one for every
 * animation that follows the same scroll, which the browser then updates
 * once per frame.
 */
const nativeTimelines = /* @__PURE__ */ new WeakMap<Element, any>()

const nativeTimeline = (
    type: string,
    key: Element,
    axis: string,
    options: object
) => {
    let cache = nativeTimelines.get(key)
    nativeTimelines.set(key, (cache ||= {}))
    return (cache[type + axis] ||= new (globalThis as any)[type]({
        ...options,
        axis,
    }))
}

const attachAnimation = (
    animation: AnimationPlaybackControls,
    axis: "x" | "y",
    options: ScrollInfoOptions
) => {
    const { target, offset } = options
    const container: any = options.container || options.source
    const page = isPage(container)
    const timelines = globalThis as any
    const range = target && viewRange(offset)
    let timeline: unknown
    let stopRange: VoidFunction = noop
    let onAttach: ((waapi: any) => void) | undefined

    if (
        !target &&
        !offset &&
        (supportsFlags.scrollTimeline ?? !!timelines.ScrollTimeline)
    ) {
        const source = page ? pageElement() : container
        timeline = nativeTimeline("ScrollTimeline", source, axis, { source })
    } else if (
        range &&
        (supportsFlags.viewTimeline ?? !!timelines.ViewTimeline) &&
        // It tracks the nearest scroll container, which must be `container`
        scrollParent(target) === (page ? undefined : container)
    ) {
        timeline = nativeTimeline("ViewTimeline", target, axis, {
            subject: target,
        })

        /**
         * Which edge comes first depends on whether the target is longer
         * than the container. When that flips, the range swaps ends and
         * the animation runs in reverse.
         */
        const animations: any[] = []
        let reversed = false

        const setRange = (waapi: any, replay?: boolean) => {
            const [start, end] = reversed ? [range[1], range[0]] : range
            waapi.rangeStart = rangeName(start)
            waapi.rangeEnd = rangeName(end)
            waapi.effect.updateTiming({
                direction: reversed ? "reverse" : "normal",
            })
            // Realign with the new range, even before the first frame
            replay && waapi.play()
        }

        const check = (info: ScrollInfo) => {
            const { targetLength, containerLength } = info[axis]
            const [start, end] = range.map(
                ([t, c]) => t * targetLength - c * containerLength
            )
            const isReversed = start > end
            if (isReversed !== reversed) {
                reversed = isReversed
                animations.forEach((waapi) => setRange(waapi, true))
            }
        }

        onAttach = (waapi) => {
            animations.push(waapi)
            animations.length > 1 ||
                (stopRange = scrollInfo(check, { ...options, sync_: true }))
            setRange(waapi)
        }
    }

    /**
     * Values the browser can't drive from the timeline follow the scroll
     * from JS.
     */
    const observe = (child: AnimationPlaybackControls) => {
        child.pause()
        return scrollInfo((info) => {
            child.time =
                (child.iterationDuration ?? child.duration) *
                info[axis].progress
        }, options)
    }

    const stop = animation.attachTimeline
        ? animation.attachTimeline({ timeline, onAttach, observe })
        : observe(animation)

    return addToScope(() => {
        stop()
        stopRange()
    })
}

/**
 * Calls `onScroll(progress, info)` as the container (default: the page)
 * scrolls, or links an animation's playback to the scroll: its time
 * follows progress. Animations run on a native ScrollTimeline or
 * ViewTimeline where one expresses the offset exactly.
 */
export const scroll = (
    onScroll: OnScroll,
    { axis = "y", ...options }: ScrollOptions = {}
): VoidFunction =>
    typeof onScroll === "function"
        ? scrollInfo((info) => onScroll(info[axis].progress, info), options)
        : attachAnimation(onScroll, axis, options)
