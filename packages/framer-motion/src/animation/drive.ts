import {
    AnimationPlaybackControls,
    MotionValue,
    supportTimelines,
} from "motion-dom"

/**
 * A progress value that knows how to link an animation to the source it
 * measures, like a native `ScrollTimeline`, so `drive` can run the
 * animation off the main thread.
 */
export const progressTimelines = new WeakMap<
    MotionValue<number>,
    (animation: AnimationPlaybackControls) => VoidFunction
>()

/**
 * Drive an animation's time with a progress value from 0 to 1, mapped to
 * the animation's full length, including delays and staggers.
 *
 * ```js
 * const { scrollYProgress } = scroll()
 * drive(animate(element, { opacity: [0, 1] }), scrollYProgress)
 * ```
 *
 * Progress from `scroll()` or `useScroll()` links WAAPI animations to a
 * native scroll timeline where the browser supports it. Any other
 * progress value drives the animation from the main thread.
 *
 * Returns a function that stops driving the animation.
 */
export function drive(
    animation: AnimationPlaybackControls,
    progress: MotionValue<number>
): VoidFunction {
    const { accelerate } = progress

    /**
     * A progress remapped by useTransform carries its mapping in its
     * accelerate config, not in the factory, so it's driven from JS.
     */
    const link =
        progressTimelines.get(progress) ||
        (accelerate && !accelerate.isTransformed && accelerate.factory)

    if (link) return link(animation)

    supportTimelines()

    return animation.attachTimeline({
        observe: (observed) => {
            observed.pause()
            const update = (p: number) => {
                observed.time = observed.iterationDuration * p
            }
            update(progress.get())
            return progress.on("change", update)
        },
    })
}
