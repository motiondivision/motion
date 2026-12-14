import { type RefObject, useEffect } from "react"
import type { Easing } from "../../animation/types"
import { WaapiAnimation } from "../../animation/waapi/native"
import {
    supportsScrollTimeline,
    supportsViewTimeline,
} from "../../animation/waapi/supports"
import { cancelFrame, frame } from "../../frame/index"
import { scroll } from "../../scroll/index"
import { scrollInfo } from "../../scroll/info"
import {
    defaultOffset,
    edgeFraction,
    parseIntersection,
} from "../../scroll/offsets"
import type { ScrollOffset } from "../../scroll/types"
import { warning, warnOnce } from "../../utils/errors"
import { noop } from "../../utils/noop"
import { motionValue, type MotionValue } from "../../value/index"
import { useConstant } from "../utils/use-constant"
import { useIsomorphicLayoutEffect } from "../utils/use-isomorphic-effect"
import { acceleratedValues, onOwner } from "./utils/on-owner"

export interface UseScrollOptions {
    /** The scrolling element, default the page. */
    container?: RefObject<Element | null>
    /** Track this element's position in the container. */
    target?: RefObject<Element | null>
    /** The axis an accelerated animation follows. Default `"y"`. */
    axis?: "x" | "y"
    /** Default `["start start", "end end"]`. */
    offset?: ScrollOffset
    /** Re-measure when the content resizes, without a scroll. */
    trackContentSize?: boolean
    /** Start in a layout effect (default) rather than an effect. */
    layoutEffect?: boolean
}

/**
 * How a motion value can play on a native scroll timeline: as a WAAPI
 * animation through these keyframes over the timeline.
 */
export interface ValueAccelerate {
    keyframes: any[]
    times: number[]
    ease: Easing | Easing[]
    /** Starts the animation of `name` on `element`; returns its stop. */
    start_: (
        element: Element,
        name: string,
        accelerate: ValueAccelerate
    ) => VoidFunction | void
    /** Lets `value` start its animation when a visual element binds it. */
    attach_: (value: MotionValue) => void
    /** Mapped from a progress value: can't be mapped again. */
    isMapped_?: boolean
}

const patched = /* @__PURE__ */ new WeakSet()

/**
 * Makes a visual element play accelerated values (opacity, filter...) on
 * their scroll timeline instead of writing them every frame. The switch
 * happens after the commit, once refs to the target are attached.
 */
const accelerateBindings = (visualElement: any) => {
    if (patched.has(visualElement)) return
    patched.add(visualElement)
    const { bind } = visualElement
    visualElement.bind = function (
        element: Element,
        node: unknown,
        key: string,
        value: MotionValue
    ) {
        let stop: VoidFunction | void = bind.call(
            this,
            element,
            node,
            key,
            value
        )
        const accelerate: ValueAccelerate | undefined = (value as any)
            .accelerate
        accelerate &&
            acceleratedValues.has(key) &&
            queueMicrotask(() => {
                const detach =
                    stop && accelerate.start_(element, key, accelerate)
                if (detach) {
                    stop!()
                    stop = detach
                }
            })
        return () => {
            stop && stop()
            stop = undefined
        }
    }
}

const attach = (value: MotionValue) => onOwner(value, accelerateBindings)

/**
 * Whether a native view timeline range expresses `offset` exactly.
 */
const hasViewRange = (offset: ScrollOffset = defaultOffset) =>
    offset.length === 2 &&
    offset.every((intersection) => {
        const [target, container] =
            parseIntersection(intersection).map(edgeFraction)
        return (
            target >= 0 && target <= 1 && (container === 0 || container === 1)
        )
    })

const axes = ["x", "y"] as const

/**
 * Motion values of the scroll position (`scrollX`/`scrollY`), the progress
 * through `offset` (`scrollXProgress`/`scrollYProgress`, 0 to 1) and the
 * maximum scroll position (`scrollXLength`/`scrollYLength`) of the page or
 * `container`, updated once per frame as it scrolls. Progress values bound
 * to opacity, filter, clipPath or transform (directly or mapped by
 * `useTransform`) play on a native scroll timeline where supported.
 */
export const useScroll = ({
    container,
    target,
    layoutEffect = true,
    ...options
}: UseScrollOptions = {}) => {
    const { offset, trackContentSize } = options
    const values = useConstant(() => {
        const result: Record<string, MotionValue<number>> = {}
        const canAccelerate = target
            ? hasViewRange(offset) && supportsViewTimeline()
            : !offset && supportsScrollTimeline()
        for (const axis of axes) {
            const name = "scroll" + axis.toUpperCase()
            const progress = motionValue(0)
            result[name] = motionValue(0)
            result[name + "Progress"] = progress
            result[name + "Length"] = motionValue(0)
            if (canAccelerate) {
                ;(progress as any).accelerate = {
                    keyframes: [0, 1],
                    times: [0, 1],
                    ease: noop,
                    attach_: attach,
                    start_: (element, name, { keyframes, times, ease }) => {
                        const subject = target?.current
                        if (target && !subject) return
                        const animation = new WaapiAnimation({
                            element,
                            name,
                            keyframes,
                            times,
                            ease,
                            duration: 1000,
                        })
                        const stop = scroll(animation, {
                            container: container?.current,
                            target: subject,
                            offset,
                            axis,
                        })
                        return () => {
                            stop()
                            animation.cancel()
                        }
                    },
                } satisfies ValueAccelerate
                attach(progress)
            }
        }
        return result as {
            scrollX: MotionValue<number>
            scrollY: MotionValue<number>
            scrollXProgress: MotionValue<number>
            scrollYProgress: MotionValue<number>
            scrollXLength: MotionValue<number>
            scrollYLength: MotionValue<number>
        }
    })

    ;(layoutEffect ? useIsomorphicLayoutEffect : useEffect)(() => {
        const {
            scrollX,
            scrollY,
            scrollXProgress,
            scrollYProgress,
            scrollXLength,
            scrollYLength,
        } = values
        let stop: VoidFunction | undefined
        let attempts = 0
        /**
         * Refs attached later (by an effect, a child...) are looked for
         * again every frame.
         */
        const start = () => {
            const containerElement = container?.current
            const targetElement = target?.current
            if (
                (container && !containerElement) ||
                (target && !targetElement)
            ) {
                if (process.env.NODE_ENV !== "production" && attempts === 1) {
                    for (const [ref, element, name] of [
                        [container, containerElement, "Container"],
                        [target, targetElement, "Target"],
                    ] as const) {
                        warning(
                            !ref || !!element,
                            name + " ref is defined but not hydrated",
                            "use-scroll-ref"
                        )
                    }
                }
                attempts++
                frame.read(start)
                return
            }
            if (
                process.env.NODE_ENV !== "production" &&
                targetElement &&
                containerElement &&
                containerElement !== targetElement &&
                // The document scrolls fine with a static position
                !/^(HTML|BODY)$/.test(containerElement.tagName)
            ) {
                warnOnce(
                    getComputedStyle(containerElement).position !== "static",
                    "Please ensure that the container has a non-static position, like 'relative', 'fixed', or 'absolute' to ensure scroll offset is calculated correctly."
                )
            }
            stop = scrollInfo(
                ({ x, y }) => {
                    scrollX.set(x.current)
                    scrollY.set(y.current)
                    scrollXProgress.set(x.progress)
                    scrollYProgress.set(y.progress)
                    scrollXLength.set(x.scrollLength)
                    scrollYLength.set(y.scrollLength)
                },
                {
                    container: containerElement,
                    target: targetElement,
                    offset,
                    trackContentSize,
                }
            )
        }
        start()
        return () => {
            cancelFrame(start)
            stop?.()
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [container, target, JSON.stringify(offset), trackContentSize])

    return values
}
