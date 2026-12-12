import { MotionGlobalConfig } from "../../config"
import { supportsLinearEasing } from "../../easing/native"
import { spring } from "../../generators/spring"
import { transformProps } from "../../render/transform-props"
import { isHTMLElement } from "../../utils/is-html-element"
import { isNumericalString } from "../../value-types/find"
import type { ValueAnimationOptions } from "../types"
import { WaapiAnimation } from "../waapi/native"
import { readStyle } from "../waapi/style"
import { getCompositor, Track } from "./compositor/index"

/**
 * Styles WAAPI runs on the compositor (or at least off the frame loop).
 */
const acceleratedStyles = /* @__PURE__ */ new Set([
    "opacity",
    "clipPath",
    "filter",
    "transform",
    "backgroundColor",
])

/**
 * One value on WAAPI. Stopped, its motion value takes the value on
 * screen, so the next animation starts from there.
 */
class AcceleratedAnimation extends WaapiAnimation {
    constructor(options: any) {
        super(options)
        const { startTime } = options
        startTime != null &&
            options.autoplay !== false &&
            this.each_((a) => (a.startTime = startTime))
    }

    stop() {
        if (!this.isStopped_ && !this.isDone_) {
            const { element, name, motionValue } = this.items_[0].options_
            const v = readStyle(element, name)
            super.stop()
            motionValue?.set(isNumericalString(v) ? parseFloat(v) : v)
        }
    }
}

const isFunction = (v: unknown) => typeof v === "function"

/**
 * Starts a value of an HTML element on WAAPI when it can run there:
 * independent transforms through the element's compositor, styles in
 * `acceleratedStyles` as their own WAAPI animation. Returns undefined
 * to run the value on the frame loop.
 */
export const startAccelerated = (options: ValueAnimationOptions) => {
    const { motionValue, element, name, keyframes, type, ease } = options
    const owner = motionValue?.owner || element
    const instance = owner?.current
    if (
        !isHTMLElement(instance) ||
        !instance.animate ||
        MotionGlobalConfig.useManualTiming ||
        keyframes.length < 2 ||
        options.duration === 0
    ) {
        return
    }
    const isSync =
        options.sync_ ||
        owner.getProps?.().onUpdate ||
        type === "inertia" ||
        type === "decay"

    if (transformProps.has(name!)) {
        const comp = getCompositor(instance)
        return comp && new Track(options, comp, isSync || options.path)
    }

    if (
        isSync ||
        options.repeatDelay ||
        !acceleratedStyles.has(name!) ||
        ((type === "spring" ||
            isFunction(type) ||
            isFunction(ease) ||
            (Array.isArray(ease) && ease.some(isFunction))) &&
            !supportsLinearEasing())
    ) {
        return
    }
    return new AcceleratedAnimation({
        ...options,
        element: instance,
        type: type === "spring" ? spring : type,
    })
}
