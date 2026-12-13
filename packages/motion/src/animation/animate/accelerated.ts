import { MotionGlobalConfig } from "../../config"
import { cancelFrame, frame } from "../../frame/index"
import { supportsLinearEasing } from "../../easing/native"
import { spring } from "../../generators/spring"
import { transformProps } from "../../render/transform-props"
import { isHTMLElement, isSVGElement } from "../../utils/is-html-element"
import { isColorString } from "../../value-types/color"
import { isNumericalString } from "../../value-types/find"
import { JSAnimation } from "../JSAnimation"
import type { ValueAnimationOptions } from "../types"
import { WaapiAnimation } from "../waapi/native"
import { readStyle, setStyle } from "../waapi/style"
import { getCompositor, Track } from "./compositor/index"

/**
 * Styles WAAPI runs on the compositor (or at least off the frame loop).
 * `backgroundColor` only runs there when it has a colour the JS mixer
 * can't read (`oklch()`, `color-mix()`): WAAPI blends colours in sRGB,
 * Motion in linear RGB, so an interrupted WAAPI colour would jump.
 */
const acceleratedStyles = /* @__PURE__ */ new Set([
    "opacity",
    "clipPath",
    "filter",
    "transform",
])

/**
 * One value on WAAPI. Stopped, its motion value takes the value on
 * screen, so the next animation starts from there (unless it showed
 * nothing yet).
 */
class AcceleratedAnimation extends WaapiAnimation {
    constructor(options: any) {
        super(options)
        const { startTime } = options
        startTime != null &&
            options.autoplay !== false &&
            this.each_((a) => (a.startTime = startTime))
    }

    /**
     * The element got an onUpdate: a main-thread copy of the animation
     * follows the WAAPI one, so the motion value changes every frame.
     */
    toMainThread_() {
        if (this.shadow_) return
        const { options_ } = this.items_[0]
        const shadow = (this.shadow_ = new JSAnimation({
            ...options_,
            autoplay: false,
            onComplete: undefined,
        }))
        const follow = () => {
            const waapi = this.first_
            this.isDone_ || this.isStopped_ || waapi.playState === "idle"
                ? cancelFrame(follow)
                : shadow.sample(Number(waapi.currentTime) || 0)
        }
        frame.update(follow, true)
    }

    /**
     * The value as the compositor shows it now.
     */
    liveValue() {
        const { element, name } = this.items_[0].options_
        const v = readStyle(element, name)
        return isNumericalString(v) ? parseFloat(v) : v
    }

    stop() {
        if (!this.isStopped_ && !this.isDone_) {
            const { options_ } = this.items_[0]
            const { element, name, motionValue } = options_
            const t = this.time * 1000
            /**
             * The value on screen comes from the same generator at the
             * animation's time, and the value 10ms before gives it the
             * velocity it had, for an animation that takes over. Reading
             * it from the element would make the browser compute styles
             * again for every value stopped after a write.
             */
            const sampler = new JSAnimation({
                ...options_,
                /**
                 * On a timeline, it may play as a linear tween (see
                 * attachTimeline).
                 */
                ...(this.isAttached_ &&
                    (options_.allowFlatten ??
                        !(options_.type || options_.ease)) && {
                        type: "keyframes",
                        ease: "linear",
                    }),
                autoplay: false,
                onUpdate: undefined,
                onComplete: undefined,
            })
            const prev = sampler.sample(Math.max(0, t - 10)).value
            const v = sampler.sample(t).value
            this.isStopped_ = true
            this.cancel()
            setStyle(element, name, v)
            if (t) {
                typeof v === "number" && typeof prev === "number"
                    ? motionValue?.setWithVelocity(prev, v, 10)
                    : motionValue?.set(v)
            }
        }
    }
}

const isFunction = (v: unknown) => typeof v === "function"

/**
 * Starts a value of an HTML or SVG element on WAAPI when it can run there:
 * independent transforms through an HTML element's compositor, styles in
 * `acceleratedStyles` as their own WAAPI animation. Returns undefined
 * to run the value on the frame loop.
 */
export const startAccelerated = (options: ValueAnimationOptions) => {
    const { motionValue, element, name, keyframes, type, mixer } = options
    const owner = motionValue?.owner || element
    const instance = owner?.current
    const isSVG = isSVGElement(instance)
    if (
        !(isHTMLElement(instance) || isSVG) ||
        !instance.animate ||
        MotionGlobalConfig.useManualTiming ||
        keyframes.length < 2 ||
        options.duration === 0
    ) {
        return
    }
    const props = owner.getProps?.() || {}
    let isSync =
        options.sync_ ||
        props.onUpdate ||
        type === "inertia" ||
        type === "decay" ||
        options.repeatType === "mirror" ||
        // A motion value from props may be read or written elsewhere,
        // and one the element doesn't render isn't its to accelerate.
        owner.propValues_?.[name!] === motionValue ||
        (motionValue && owner.values && owner.values.get(name) !== motionValue)

    /**
     * A mixer only runs on the main thread. It's asked about each pair of
     * non-numeric keyframes, and those it declines go to the browser.
     */
    for (let i = 1; mixer && i < keyframes.length; i++) {
        if (
            typeof keyframes[i] !== "number" &&
            mixer(keyframes[i - 1], keyframes[i])
        ) {
            isSync = true
        }
    }

    // A transform template needs every transform on the main thread.
    if (
        props.transformTemplate &&
        (name === "transform" || transformProps.has(name!))
    ) {
        return
    }

    if (transformProps.has(name!)) {
        if (isSVG) return
        const comp = getCompositor(instance)
        return comp && new Track(options, comp, isSync || options.path)
    }

    if (
        isSync ||
        options.repeatDelay ||
        !(
            acceleratedStyles.has(name!) ||
            (name === "backgroundColor" && !keyframes.every(isColorString))
        )
    ) {
        return
    }
    /**
     * Without linear() support, a spring runs as an ease-out tween (and
     * easing functions as ease-out).
     */
    const isSpring = type === "spring" || isFunction(type)
    return new AcceleratedAnimation({
        ...options,
        element: instance,
        ...(isSpring && !supportsLinearEasing()
            ? { type: "keyframes", ease: "easeOut", duration: 300 }
            : { type: type === "spring" ? spring : type }),
    })
}
