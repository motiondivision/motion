import { isNumericalString, isZeroValueString } from "motion-utils"
import { frame } from "../../frameloop"
import { MotionValue } from "../../value"
import { batchTransformReads } from "../../render/dom/parse-transform"
import { complex } from "../../value/types/complex"
import { getAnimatableNone } from "../../value/types/utils/animatable-none"
import { AnyResolvedKeyframe } from "../types"
import { WithRender } from "./types"
import { fillWildcards } from "./utils/fill-wildcards"
import {
    boxDependentValues,
    removeNonTranslationalTransform,
} from "./utils/unit-conversion"

export type UnresolvedKeyframes<T extends AnyResolvedKeyframe> = Array<T | null>

export type ResolvedKeyframes<T extends AnyResolvedKeyframe> = Array<T>

const toResolve = new Set<KeyframeResolver>()
let isScheduled = false
let anyNeedsMeasurement = false
let isForced = false

function measureAllKeyframes() {
    if (anyNeedsMeasurement) {
        const resolversToMeasure: KeyframeResolver[] = []
        const elementsToMeasure = new Set<WithRender>()
        const elementsToUntransform = new Set<WithRender>()

        toResolve.forEach((resolver) => {
            if (!resolver.needsMeasurement_) return

            resolversToMeasure.push(resolver)
            elementsToMeasure.add(resolver.element!)

            if (boxDependentValues.has(resolver.name!)) {
                elementsToUntransform.add(resolver.element!)
            }
        })

        const transformsToRestore = new Map<
            WithRender,
            [string, AnyResolvedKeyframe][]
        >()

        /**
         * Write pass
         * Values measured from the bounding box need bounding box-changing
         * transforms removed first. Values read from computed style don't.
         */
        elementsToUntransform.forEach((element: WithRender) => {
            const removedTransforms = removeNonTranslationalTransform(
                element as any
            )

            if (!removedTransforms.length) return

            transformsToRestore.set(element, removedTransforms)

            element.render()
        })

        // Read
        resolversToMeasure.forEach((resolver) =>
            resolver.measureInitialState_()
        )

        // Write
        elementsToMeasure.forEach((element: WithRender) => {
            element.render()

            const restore = transformsToRestore.get(element)
            if (restore) {
                restore.forEach(([key, value]) => {
                    element.getValue(key)?.set(value)
                })
            }
        })

        // Read
        resolversToMeasure.forEach((resolver) => resolver.measureEndState_())

        // Write
        resolversToMeasure.forEach((resolver) => {
            if (resolver.suspendedScrollY_ !== undefined) {
                window.scrollTo(0, resolver.suspendedScrollY_)
            }
        })
    }

    anyNeedsMeasurement = false
    isScheduled = false

    toResolve.forEach((resolver) => resolver.complete(isForced))
    toResolve.clear()
}

function readAllKeyframes() {
    batchTransformReads(() =>
        toResolve.forEach((resolver) => {
            resolver.readKeyframes_()

            if (resolver.needsMeasurement_) {
                anyNeedsMeasurement = true
            }
        })
    )
}

export function flushKeyframeResolvers() {
    isForced = true
    readAllKeyframes()
    measureAllKeyframes()
    isForced = false
}

/**
 * Normalise a value read from the subject into an animation origin: a
 * number read as a string ("0", "200") becomes a number, and a value
 * that isn't animatable (e.g. "none") but whose target is becomes an
 * animatable zero in the shape of the target.
 */
function readOrigin(
    value: AnyResolvedKeyframe | null | undefined,
    name: string,
    target: AnyResolvedKeyframe | null
) {
    if (typeof value === "string") {
        if (isNumericalString(value) || isZeroValueString(value)) {
            return parseFloat(value)
        } else if (!complex.test(value) && complex.test(target)) {
            return getAnimatableNone(name, target as string)
        }
    }

    return value ?? undefined
}

export type OnKeyframesResolved<T extends AnyResolvedKeyframe> = (
    resolvedKeyframes: ResolvedKeyframes<T>,
    finalKeyframe: T,
    forced: boolean
) => void

/**
 * Give a value its origin without telling its subscribers, so nothing
 * is written. The node that renders it still learns of it, as it
 * writes a shared style like `transform` from every key's latest value.
 */
function setOrigin<T extends AnyResolvedKeyframe>(
    motionValue: MotionValue<T>,
    origin: T,
    element?: WithRender & { latestValues?: { [key: string]: any } },
    name?: string
) {
    motionValue.setCurrent(origin)
    if (name && element?.latestValues) element.latestValues[name] = origin
}

export class KeyframeResolver<T extends AnyResolvedKeyframe = any> {
    name?: string
    element?: WithRender
    finalKeyframe_?: T
    suspendedScrollY_?: number

    protected unresolvedKeyframes_: UnresolvedKeyframes<AnyResolvedKeyframe>

    protected motionValue_?: MotionValue<T>
    private onComplete_: OnKeyframesResolved<T>

    state: "pending" | "scheduled" | "complete" = "pending"

    /**
     * Track whether this resolver is async. If it is, it'll be added to the
     * resolver queue and flushed in the next frame. Resolvers that aren't going
     * to trigger read/write thrashing don't need to be async.
     */
    protected isAsync_: boolean

    /**
     * Track whether this resolver needs to perform a measurement
     * to resolve its keyframes.
     */
    needsMeasurement_ = false

    constructor(
        unresolvedKeyframes: UnresolvedKeyframes<AnyResolvedKeyframe>,
        onComplete: OnKeyframesResolved<T>,
        name?: string,
        motionValue?: MotionValue<T>,
        element?: WithRender,
        isAsync = false
    ) {
        this.unresolvedKeyframes_ = [...unresolvedKeyframes]
        this.onComplete_ = onComplete
        this.name = name
        this.motionValue_ = motionValue
        this.element = element
        this.isAsync_ = isAsync
    }

    scheduleResolve_() {
        this.state = "scheduled"

        if (this.isAsync_) {
            toResolve.add(this)

            if (!isScheduled) {
                isScheduled = true
                frame.read(readAllKeyframes)
                frame.resolveKeyframes(measureAllKeyframes)
            }
        } else {
            this.readKeyframes_()
            this.complete()
        }
    }

    readKeyframes_() {
        const {
            unresolvedKeyframes_: unresolvedKeyframes,
            name,
            element,
            motionValue_: motionValue,
        } = this

        // If initial keyframe is null we need to read it from the DOM
        if (unresolvedKeyframes[0] === null) {
            const currentValue = motionValue?.get()

            // TODO: This doesn't work if the final keyframe is a wildcard
            const finalKeyframe =
                unresolvedKeyframes[unresolvedKeyframes.length - 1]

            if (currentValue !== undefined) {
                unresolvedKeyframes[0] = currentValue
            } else if (element && name) {
                const valueAsRead = readOrigin(
                    element.readValue(name, finalKeyframe),
                    name,
                    finalKeyframe
                )

                if (valueAsRead !== undefined) {
                    unresolvedKeyframes[0] = valueAsRead
                }
            }

            if (unresolvedKeyframes[0] === undefined) {
                unresolvedKeyframes[0] = finalKeyframe
            }

            /**
             * A value made ahead of this read starts where the subject
             * already is, so it isn't written back to it. Writing a style
             * changes the style attribute, which on a page with rules
             * that match on it makes the browser restyle the element and
             * everything inside it.
             *
             * A value that never leaves its origin is written now, as no
             * later change would write it, and what was read isn't always
             * what the subject shows (originX reads as 0 with no
             * transform-origin set).
             */
            if (motionValue && currentValue === undefined) {
                const origin = unresolvedKeyframes[0] as T
                unresolvedKeyframes.some(
                    (keyframe) => keyframe !== null && keyframe !== origin
                )
                    ? setOrigin(motionValue, origin, element, name)
                    : motionValue.set(origin)
            }
        }

        fillWildcards(unresolvedKeyframes)
    }

    measureInitialState_() {}
    measureEndState_() {}

    complete(isForcedComplete = false) {
        this.state = "complete"

        this.onComplete_(
            this.unresolvedKeyframes_ as ResolvedKeyframes<T>,
            this.finalKeyframe_ as T,
            isForcedComplete
        )

        toResolve.delete(this)
    }

    cancel() {
        if (this.state === "scheduled") {
            toResolve.delete(this)
            this.state = "pending"
        }
    }

    resume() {
        if (this.state === "pending") this.scheduleResolve_()
    }
}
