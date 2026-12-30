"use client"

import {
    AnimationPlaybackControls,
    bindAccelerate,
    cancelMicrotask,
    microtask,
    motionValue,
    supportsScrollTimeline,
    supportsViewTimeline,
} from "motion-dom"
import { invariant } from "motion-utils"
import { RefObject, useEffect, useRef } from "react"
import { scroll } from "../render/dom/scroll"
import { ScrollInfo, ScrollInfoOptions } from "../render/dom/scroll/types"
import { offsetToViewTimelineRange } from "../render/dom/scroll/utils/offset-to-range"
import { useConstant } from "../utils/use-constant"
import { useIsomorphicLayoutEffect } from "../utils/use-isomorphic-effect"

export interface UseScrollOptions
    extends Omit<ScrollInfoOptions, "container" | "target"> {
    container?: RefObject<HTMLElement | null>
    target?: RefObject<HTMLElement | null>
}

const createScrollMotionValues = () => ({
    scrollX: motionValue(0),
    scrollY: motionValue(0),
    scrollXProgress: motionValue(0),
    scrollYProgress: motionValue(0),
    /**
     * The maximum scroll offset of each axis, so the distance from the end
     * of the container is `scrollYLength.get() - scrollY.get()`.
     */
    scrollXLength: motionValue(0),
    scrollYLength: motionValue(0),
})

const isRefPending = (ref?: RefObject<HTMLElement | null>) =>
    !!ref && !ref.current

const attach = (
    onScroll: Parameters<typeof scroll>[0],
    { container, target, ...options }: UseScrollOptions
) =>
    scroll(onScroll, {
        ...options,
        container: container?.current || undefined,
        target: target?.current || undefined,
    })

function makeAccelerateConfig(axis: "x" | "y", options: UseScrollOptions) {
    const { container, target } = options

    return {
        bind: bindAccelerate,
        // Refs attach child-first; defer so target.current is populated
        // before scroll() reads it.
        factory: (animation: AnimationPlaybackControls) => {
            let cleanup: VoidFunction | undefined
            const start = () => {
                // A provided ref may be hydrated by an effect declared after
                // useScroll (or in a parent). Don't attach to the window
                // scroll in the meantime — that result gets cached and would
                // permanently mistrack. Wait until the ref resolves.
                if (isRefPending(container) || isRefPending(target)) {
                    microtask.read(start)
                    return
                }
                cleanup = attach(animation, { ...options, axis })
            }
            microtask.read(start)
            return () => {
                cancelMicrotask(start)
                cleanup?.()
            }
        },
        times: [0, 1],
        keyframes: [0, 1],
        ease: (v: number) => v,
        duration: 1,
    }
}

function canAccelerateScroll(
    target?: RefObject<HTMLElement | null>,
    offset?: ScrollInfoOptions["offset"]
) {
    if (typeof window === "undefined") return false
    return target
        ? supportsViewTimeline() && !!offsetToViewTimelineRange(offset)
        : supportsScrollTimeline() && !offset
}

export function useScroll(options: UseScrollOptions = {}) {
    const { container, target, offset } = options
    const values = useConstant(createScrollMotionValues)

    if (canAccelerateScroll(target, offset)) {
        values.scrollXProgress.accelerate = makeAccelerateConfig("x", options)
        values.scrollYProgress.accelerate = makeAccelerateConfig("y", options)
    }

    const needsStart = useRef(false)
    const deps = [container, target, JSON.stringify(offset)]

    const start = () =>
        attach((_progress: number, { x, y }: ScrollInfo) => {
            values.scrollX.set(x.current)
            values.scrollXProgress.set(x.progress)
            values.scrollXLength.set(x.scrollLength)
            values.scrollY.set(y.current)
            values.scrollYProgress.set(y.progress)
            values.scrollYLength.set(y.scrollLength)
        }, options)

    useIsomorphicLayoutEffect(() => {
        needsStart.current = isRefPending(container) || isRefPending(target)
        if (!needsStart.current) return start()
    }, deps)

    useEffect(() => {
        if (!needsStart.current) return

        // Defer to a microtask so any sibling/parent effect that hydrates the
        // ref has a chance to run first.
        let cleanup: VoidFunction | undefined
        const tryStart = () => {
            const containerPending = isRefPending(container)
            const targetPending = isRefPending(target)
            process.env.NODE_ENV !== "production" &&
                invariant(
                    !containerPending,
                    "Container ref is defined but not hydrated",
                    "use-scroll-ref"
                )
            process.env.NODE_ENV !== "production" &&
                invariant(
                    !targetPending,
                    "Target ref is defined but not hydrated",
                    "use-scroll-ref"
                )
            if (!containerPending && !targetPending) cleanup = start()
        }
        microtask.read(tryStart)

        return () => {
            cancelMicrotask(tryStart)
            cleanup?.()
        }
    }, deps)

    return values
}
