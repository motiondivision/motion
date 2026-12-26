import { motionValue, MotionValue, time } from "motion-dom"
import { progressTimelines } from "../../../animation/drive"
import { attachToAnimation } from "./attach-animation"
import { createScrollInfo, updateScrollInfo } from "./info"
import { createOnScrollHandler } from "./on-scroll-handler"
import { scrollInfo } from "./track"
import { ScrollInfo, ScrollOptions } from "./types"

export interface ScrollValues {
    scrollX: MotionValue<number>
    scrollY: MotionValue<number>
    scrollXProgress: MotionValue<number>
    scrollYProgress: MotionValue<number>
}

/**
 * Scroll position and progress as motion values. They measure only while
 * something subscribes to one of them, so a value that's never used, or
 * a progress `drive` links to a native timeline, costs nothing.
 */
export function scrollValues({
    source,
    container = source || (document.scrollingElement as Element),
    target,
    offset,
}: ScrollOptions = {}): ScrollValues {
    const options = { container, target, offset }

    const values: ScrollValues = {
        scrollX: motionValue(0),
        scrollY: motionValue(0),
        scrollXProgress: motionValue(0),
        scrollYProgress: motionValue(0),
    }

    const set = ({ x, y }: ScrollInfo) => {
        values.scrollX.set(x.current)
        values.scrollY.set(y.current)
        values.scrollXProgress.set(x.progress)
        values.scrollYProgress.set(y.progress)
    }

    /**
     * Measure now, for a value read while nothing keeps it up to date.
     */
    const measure = () => {
        const containerInfo = createScrollInfo()
        const info = createScrollInfo()
        updateScrollInfo(container, containerInfo, time.now())
        createOnScrollHandler(container, set, info, options).measure(
            containerInfo
        )
        set(target || offset ? info : containerInfo)
    }

    let stop: VoidFunction | undefined
    let subscribers = 0

    for (const key in values) {
        const value = values[key as keyof ScrollValues]
        const {
            get,
            addChangeSubscriber,
            removeChangeSubscriber,
            clearListeners,
        } = value
        const callbacks = new Set<Function>()

        const release = (count: number) => {
            if (count && !(subscribers -= count)) {
                stop!()
                stop = undefined
            }
        }

        value.get = () => {
            stop || measure()
            return get.call(value)
        }

        value.addChangeSubscriber = (callback) => {
            if (!callbacks.has(callback)) {
                callbacks.add(callback)
                if (!subscribers++) {
                    measure()
                    stop = scrollInfo(set, options)
                }
            }
            addChangeSubscriber.call(value, callback)
        }

        value.removeChangeSubscriber = (callback) => {
            removeChangeSubscriber.call(value, callback)
            release(Number(callbacks.delete(callback)))
        }

        /**
         * destroy() clears listeners without removing each one.
         */
        value.clearListeners = () => {
            clearListeners.call(value)
            release(callbacks.size)
            callbacks.clear()
        }
    }

    progressTimelines.set(values.scrollXProgress, (animation) =>
        attachToAnimation(animation, { ...options, axis: "x" })
    )
    progressTimelines.set(values.scrollYProgress, (animation) =>
        attachToAnimation(animation, { ...options, axis: "y" })
    )

    return values
}
