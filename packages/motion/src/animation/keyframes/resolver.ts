import { frame } from "../../frame/index"
import { getDefaultUnit } from "../../render/build/units"
import { transformProps } from "../../render/transform-props"
import { invariant } from "../../utils/errors"
import { isHTMLElement } from "../../utils/is-html-element"
import { getAnimatableNone } from "../../value-types/animatable-none"
import { complex } from "../../value-types/complex"
import {
    auto,
    findDimensionValueType,
    isNumericalString,
} from "../../value-types/find"
import { number } from "../../value-types/numbers"
import { px } from "../../value-types/units"
import type { MotionValue } from "../../value/index"

/**
 * A request to turn keyframes with wildcards (`null`), CSS variables or
 * mixed units into keyframes an animation can play. `element` is the
 * visual element the value belongs to, if any.
 */
export interface KeyframeRequest {
    keyframes_: any[]
    name_: string
    value_: MotionValue
    element_?: any
    /** Called with the resolved keyframes and, if they were converted, the
     * original final keyframe to show at the end. */
    done_: (keyframes: any[], finalKeyframe?: any) => void
    /** A CSS variable target (not a transform), shown as given at the end. */
    final_?: any
}

/**
 * Values that can animate between units (and to/from "auto") by measuring
 * the element.
 */
const positionalKeys = /* @__PURE__ */ new Set([
    "x",
    "y",
    "width",
    "height",
    "top",
    "left",
    "right",
    "bottom",
])

const isCSSVariable = (v: unknown): v is string =>
    typeof v === "string" && v.trim().startsWith("var(--")

const cssVariableRegex = /^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/

/**
 * The computed value of `var(--name, fallback)`, following fallbacks.
 */
const resolveCSSVariable = (
    v: string,
    element: Element,
    depth = 1
): string | number => {
    if (process.env.NODE_ENV !== "production") {
        invariant(
            depth <= 4,
            `Max CSS variable fallback depth detected in property "${v}". This may indicate a circular fallback dependency.`,
            "max-css-var-depth"
        )
    }
    const [, name, fallback] = cssVariableRegex.exec(v.trim()) || []
    if (!name) return v
    const resolved = getComputedStyle(element).getPropertyValue(name).trim()
    return resolved
        ? resolved
        : isCSSVariable(fallback)
        ? resolveCSSVariable(fallback, element, depth + 1)
        : fallback ?? v
}

/**
 * The unit a positional keyframe is in: numbers are px; calc() and "auto"
 * have none (only the browser converts them).
 */
const unitOf = (v: any) => {
    const type = findDimensionValueType(v)
    return type === number || type === px
        ? "px"
        : type && type !== auto
        ? v.replace(/^-?[\d.]+/, "")
        : undefined
}

const isZero = (v: any) => v === 0 || /^0[a-z%]*$/i.test(v)

/**
 * A positional value in px: write it to the element, read the computed
 * style, then restore what was there.
 */
const measure = (element: HTMLElement, name: string, v: any): number => {
    if (unitOf(v) === "px") return parseFloat(v)
    const isTranslate = name === "x" || name === "y"
    const property: any = isTranslate ? "transform" : name
    const style: any = element.style
    const prev = style[property]
    style[property] = isTranslate ? `translate${name.toUpperCase()}(${v})` : v
    const computed: string = (getComputedStyle(element) as any)[property]
    style[property] = prev
    if (!isTranslate) return parseFloat(computed)
    const [, is3d, values] = /^matrix(3d)?\((.+)\)$/.exec(computed) || []
    return values
        ? parseFloat(
              values.split(",")[(is3d ? 12 : 4) + (name === "y" ? 1 : 0)]
          )
        : 0
}

/**
 * Whether positional keyframes are in different units (or in ones only the
 * browser can convert, such as calc() or "auto"). 0 and "none" fit any
 * unit, and wildcards (null) take the unit of the keyframe before them.
 */
const hasMixedUnits = (k: any[]) => {
    let unit: string | undefined
    for (let i = 0; i < k.length; i++) {
        const v = k[i]
        // Numbers are px; zero and "none" fit any unit.
        if (v == null || v === 0 || v === "none" || isZero(v)) continue
        const u = typeof v === "number" ? "px" : unitOf(v)
        if (!u || (unit && u !== unit)) return true
        unit = u
    }
}

const needsMeasuring = ({ keyframes_, name_, element_ }: KeyframeRequest) =>
    positionalKeys.has(name_) &&
    isHTMLElement(element_?.current) &&
    hasMixedUnits(keyframes_)

/**
 * Whether the request has to read from the DOM to finish.
 */
const needsDOM = (request: KeyframeRequest) =>
    request.element_ &&
    (request.keyframes_[0] == null ||
        request.keyframes_.some(isCSSVariable) ||
        needsMeasuring(request))

/**
 * Reads: the current value for a missing first keyframe, and CSS variables.
 */
const read = (request: KeyframeRequest) => {
    const { keyframes_: k, name_, element_ } = request
    if (k[0] == null && element_) k[0] = element_.readValue(name_)
    const instance = element_?.current
    const last = k[k.length - 1]
    // Transforms keep numbers, which drag and layout read.
    if (isCSSVariable(last) && !transformProps.has(name_)) request.final_ = last
    for (let i = 0; i < k.length; i++) {
        if (isCSSVariable(k[i]) && instance) {
            k[i] = resolveCSSVariable(k[i], instance)
        }
    }
}

/**
 * Fills wildcards, parses numbers, gives "none" the zero form of the other
 * keyframes, puts unitless numbers into the keyframes' unit, and converts
 * mixed positional units to px by measuring.
 */
const finish = (request: KeyframeRequest) => {
    const { keyframes_: k, name_, element_ } = request
    const target = k[k.length - 1]
    let template: any

    for (let i = 0; i < k.length; i++) {
        let v = k[i]
        if (v == null) v = i ? k[i - 1] : v
        if (element_ && typeof v === "string" && isNumericalString(v))
            v = parseFloat(v)
        k[i] = v
        // 0 (an unset style reads as 0) takes the form of the others too.
        if (template === undefined && v !== "none" && v != null && v !== 0) {
            if (typeof v === "number" || complex.test(v)) template = v
        }
    }
    if (template === undefined && k.includes(0)) template = 0

    let finalKeyframe = request.final_

    if (!element_) {
        // Values without an element play their keyframes as given.
    } else if (needsMeasuring(request)) {
        finalKeyframe = target
        for (let i = 0; i < k.length; i++) {
            k[i] = measure(element_.current, name_, k[i])
        }
    } else {
        // Numbers (and 0) join the unit of the other keyframes: "0%" for "100%"
        const type = findDimensionValueType(
            k.find((v) => typeof v === "string" && findDimensionValueType(v))
        )
        /**
         * px keyframes of a value that is px by default animate as numbers
         * when another keyframe is a number: `width: 200` from "8px".
         */
        const toNumbers =
            type === px &&
            getDefaultUnit(name_) === "px" &&
            k.some((v) => typeof v === "number") &&
            k.every((v) => typeof v === "number" || px.test(v))
        for (let i = 0; i < k.length; i++) {
            const v = k[i]
            if (toNumbers) {
                k[i] = parseFloat(v)
            } else if (
                v == null ||
                v === "" ||
                v === "none" ||
                v === "transparent" ||
                (v === 0 && typeof template === "string")
            ) {
                if (template !== undefined) {
                    k[i] = getAnimatableNone(name_, template)
                }
            } else if (typeof v === "number" && type?.transform) {
                k[i] = type.transform(v)
            }
        }
    }

    request.done_(k, finalKeyframe)
}

let queue: KeyframeRequest[] = []

const processQueue = () => {
    const requests = queue
    queue = []
    // Every read first, then the measurements, then every animation starts.
    requests.forEach(read)
    requests.forEach(finish)
}

/**
 * Resolves the request's keyframes, at once if nothing has to be read from
 * the DOM (returns false), otherwise in the next frame's resolveKeyframes
 * step together with every other request (returns true).
 */
export const requestKeyframes = (request: KeyframeRequest): boolean => {
    if (request.keyframes_[0] == null) {
        request.keyframes_[0] = request.value_.get()
    }
    if (needsDOM(request)) {
        queue.push(request) === 1 && frame.resolveKeyframes(processQueue)
        return true
    }
    read(request)
    finish(request)
    return false
}

/**
 * Synchronously resolves every pending request, so every animation already
 * requested has started.
 */
export const flushKeyframeResolvers = () => {
    if (queue.length) {
        frame.resolveKeyframes.cancel(processQueue)
        processQueue()
    }
}
